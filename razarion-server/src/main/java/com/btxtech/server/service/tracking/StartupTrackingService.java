package com.btxtech.server.service.tracking;

import com.btxtech.server.service.engine.PlanetRouteService;
import com.btxtech.shared.dto.StartupTaskJson;
import com.btxtech.shared.dto.StartupTerminatedJson;
import com.btxtech.shared.dto.TabHiddenJson;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

@Service
public class StartupTrackingService {
    public static final String STARTUP_TASK_COLLECTION = "startup_task";
    public static final String STARTUP_TERMINATED_COLLECTION = "startup_terminated";
    public static final String TAB_HIDDEN_COLLECTION = "tab_hidden";
    /**
     * A session whose last task is younger than this is not called aborted yet - it is probably
     * still booting. Generous on purpose: the slowest successful startups take about four
     * minutes, dominated by the model download.
     */
    private static final long ABORT_GRACE_MILLIS = 5 * 60 * 1000L;
    /**
     * The second heaviest collection in the database at 3268 documents and 2.8 MB a day - twelve
     * rows per boot, each repeating the whole campaign attribution of the session it belongs to -
     * and the one read purely as "what is the boot doing lately".
     * <p>
     * Fourteen days rather than the thirty the backend's time picker offers, for the reason given
     * at {@code PageRequestService.RETENTION}: this one and that one are the two heavy collections,
     * and thirty days everywhere settles at 502 MB of a 512 MB cluster.
     */
    private static final Duration TASK_RETENTION = Duration.ofDays(14);
    /**
     * Twice as long for the two small ones. A terminated startup is the record of a player who
     * never arrived and a hidden tab the record of one who looked away; at 493 and 202 documents a
     * day a longer window costs almost nothing, and it lets a release be compared against the
     * season before it rather than only the month.
     */
    private static final Duration OUTCOME_RETENTION = Duration.ofDays(60);
    private final Logger logger = LoggerFactory.getLogger(StartupTrackingService.class);
    private final MongoTemplate mongoTemplate;
    private final PlanetRouteService planetRouteService;

    public StartupTrackingService(MongoTemplate mongoTemplate, PlanetRouteService planetRouteService) {
        this.mongoTemplate = mongoTemplate;
        this.planetRouteService = planetRouteService;
    }

    /**
     * Every read of these collections is a time range, and none of them had an index for it: the
     * backend loaded a range by scanning all of them end to end, and they grow without a TTL.
     */
    @PostConstruct
    public void ensureIndexes() {
        TrackingIndexes.ensureServerTimeIndex(mongoTemplate, logger, TASK_RETENTION,
                STARTUP_TASK_COLLECTION);
        TrackingIndexes.ensureServerTimeIndex(mongoTemplate, logger, OUTCOME_RETENTION,
                STARTUP_TERMINATED_COLLECTION, TAB_HIDDEN_COLLECTION);
    }

    public void onStartupTask(StartupTaskJson startupTaskJson) {
        startupTaskJson.setServerTime(new Date());
        startupTaskJson.setPlanetId(planetRouteService.planetIdOfPath(startupTaskJson.getPlanetPath()));
        startupTaskJson.setPlanetPath(null);
        mongoTemplate.save(startupTaskJson, STARTUP_TASK_COLLECTION);
    }

    public void onStartupTerminated(StartupTerminatedJson startupTerminatedJson) {
        startupTerminatedJson.setServerTime(new Date());
        startupTerminatedJson.setPlanetId(planetRouteService.planetIdOfPath(startupTerminatedJson.getPlanetPath()));
        startupTerminatedJson.setPlanetPath(null);
        mongoTemplate.save(startupTerminatedJson, STARTUP_TERMINATED_COLLECTION);
    }

    /**
     * The game started and then went to the background. Kept apart from the startup records on
     * purpose - see {@link TabHiddenJson}.
     */
    public void onTabHidden(TabHiddenJson tabHiddenJson) {
        tabHiddenJson.setServerTime(new Date());
        mongoTemplate.save(tabHiddenJson, TAB_HIDDEN_COLLECTION);
    }

    public List<StartupTaskJson> loadStartupTaskJsons(Date fromDate, Date toDate) {
        Query query = buildTimeRangeQuery(fromDate, toDate);
        return mongoTemplate.find(query, StartupTaskJson.class, STARTUP_TASK_COLLECTION);
    }

    /**
     * The same rows without the attribution fields, for a caller that gets those from
     * {@link #loadAttemptAttribution} instead.
     * <p>
     * A startup writes about seven of these rows per attempt - one per boot phase - and each one
     * carried its own full copy of the referrer and the click id. Measured over 24 hours: 3,447
     * documents, 3.07 MB, of which the referrer was 36 % and the fbclid 18 %. The same two strings,
     * seven times each, for 521 attempts. The history needs them once per attempt, so they are
     * grouped once and left out here.
     */
    public List<StartupTaskJson> loadStartupTaskRows(Date fromDate, Date toDate) {
        Query query = buildTimeRangeQuery(fromDate, toDate);
        for (String field : List.of("gameSessionUuid", "httpSessionId", "userId",
                "serverTime", "taskEnum", "duration", "error", "planetId")) {
            query.fields().include(field);
        }
        return mongoTemplate.find(query, StartupTaskJson.class, STARTUP_TASK_COLLECTION);
    }

    /**
     * What the startup rows of one attempt say about where that visitor came from, one record per
     * gameSessionUuid - the counterpart of
     * {@link PageRequestService#loadSessionAttribution} for the startup side.
     * <p>
     * Lists rather than single values for the same reason as there: whether a referrer counts is
     * Java, and the pipeline does the cheap half. landingReferers and firstGameTime stay empty -
     * neither has a meaning for a startup row.
     */
    public Map<String, SessionAttribution> loadAttemptAttribution(Date fromDate, Date toDate) {
        return TrackingAttribution.perKey(mongoTemplate, STARTUP_TASK_COLLECTION,
                buildTimeRangeQuery(fromDate, toDate).getQueryObject(),
                "gameSessionUuid", "referrer");
    }

    public List<StartupTerminatedJson> loadStartupTerminatedJson(Date fromDate, Date toDate) {
        Query query = buildTimeRangeQuery(fromDate, toDate);
        return mongoTemplate.find(query, StartupTerminatedJson.class, STARTUP_TERMINATED_COLLECTION);
    }

    public List<TabHiddenJson> loadTabHiddenJsons(Date fromDate, Date toDate) {
        Query query = buildTimeRangeQuery(fromDate, toDate);
        return mongoTemplate.find(query, TabHiddenJson.class, TAB_HIDDEN_COLLECTION);
    }

    /**
     * Turns the stored records into the list the startup view shows: every startup that ran to
     * its own end, plus one entry per startup that never did.
     * <p>
     * An abandoned startup leaves no {@link StartupTerminatedJson} of its own - the client is
     * simply gone. Such sessions used to vanish from the startup list entirely, which made it
     * look almost failure-free while the funnel showed a third of the players never reaching the
     * game. Two sources fill the gap:
     * <ul>
     * <li>the page's own beacon, which reports leaving mid startup. It also fires when a tab
     * merely goes to the background, so an abort is dropped again as soon as the same session
     * reports a real end.</li>
     * <li>reconstruction from the startup tasks, for everything the beacon cannot catch - browser
     * killed, network gone, tab discarded. This also works on data recorded before the beacon
     * existed.</li>
     * </ul>
     * Sessions whose last task is younger than {@link #ABORT_GRACE_MILLIS} are left alone: those
     * are most likely still booting right now.
     * <p>
     * A start that was sent on to the server of another planet ({@link StartupTerminatedJson#isRedirected})
     * is no startup and not in the list.
     */
    public List<StartupTerminatedJson> resolveTerminated(List<StartupTaskJson> startupTaskJsons,
                                                         List<StartupTerminatedJson> startupTerminatedJsons) {
        Set<String> redirectedUuids = redirectedUuids(startupTerminatedJsons);
        Set<String> endedUuids = startupTerminatedJsons.stream()
                .filter(startupTerminatedJson -> !startupTerminatedJson.isAborted())
                .map(StartupTerminatedJson::getGameSessionUuid)
                .collect(Collectors.toSet());

        List<StartupTerminatedJson> resolved = startupTerminatedJsons.stream()
                .filter(startupTerminatedJson -> !redirectedUuids.contains(startupTerminatedJson.getGameSessionUuid()))
                // An abort that names no session belongs to nobody: it can neither be dropped when
                // that session finished after all nor be told apart from the same startup
                // reconstructed below, which is where the duplicated aborted rows came from. The
                // session is reconstructed from its tasks anyway, so nothing is lost by ignoring it.
                .filter(startupTerminatedJson -> !startupTerminatedJson.isAborted()
                        || hasSession(startupTerminatedJson))
                // A session that came back and finished is not an abort, whatever the beacon said.
                .filter(startupTerminatedJson -> !startupTerminatedJson.isAborted()
                        || !endedUuids.contains(startupTerminatedJson.getGameSessionUuid()))
                .collect(Collectors.toCollection(ArrayList::new));

        Set<String> knownUuids = resolved.stream()
                .map(StartupTerminatedJson::getGameSessionUuid)
                .collect(Collectors.toSet());
        long youngest = System.currentTimeMillis() - ABORT_GRACE_MILLIS;

        Map<String, StartupTaskJson> lastTaskPerSession = new LinkedHashMap<>();
        for (StartupTaskJson startupTaskJson : startupTaskJsons) {
            String uuid = startupTaskJson.getGameSessionUuid();
            if (uuid == null || knownUuids.contains(uuid) || redirectedUuids.contains(uuid)) {
                continue;
            }
            StartupTaskJson known = lastTaskPerSession.get(uuid);
            if (known == null || isAfter(startupTaskJson.getServerTime(), known.getServerTime())) {
                lastTaskPerSession.put(uuid, startupTaskJson);
            }
        }

        lastTaskPerSession.values().stream()
                .filter(lastTask -> lastTask.getServerTime() == null || lastTask.getServerTime().getTime() < youngest)
                .map(lastTask -> new StartupTerminatedJson()
                        .successful(false)
                        .aborted(true)
                        .lastTaskEnum(lastTask.getTaskEnum())
                        // No duration: nobody ever reported an end, so any number would be made up.
                        .totalTime(null)
                        .gameSessionUuid(lastTask.getGameSessionUuid())
                        .serverTime(lastTask.getServerTime())
                        // Carried over so the platform filter sees these like any other row.
                        .rdtCid(lastTask.getRdtCid())
                        .twclid(lastTask.getTwclid())
                        .fbclid(lastTask.getFbclid())
                        .utmCampaign(lastTask.getUtmCampaign())
                        .utmSource(lastTask.getUtmSource())
                        .referrer(lastTask.getReferrer())
                        // Likewise for who it was: an abandoned startup is the row where that
                        // matters most, and it has no record of its own to carry it.
                        .userId(lastTask.getUserId())
                        .httpSessionId(lastTask.getHttpSessionId())
                        .planetId(lastTask.getPlanetId()))
                .forEach(resolved::add);

        // The reconstructed aborts are appended at the end, so the list has to be put back into
        // chronological order - the view shows it as is, in the table and on the curve.
        resolved.sort(Comparator.comparing(StartupTerminatedJson::getServerTime,
                Comparator.nullsLast(Comparator.naturalOrder())));

        return resolved;
    }

    /** The starts that ended in a reload towards the server of another planet. */
    static Set<String> redirectedUuids(List<StartupTerminatedJson> startupTerminatedJsons) {
        return startupTerminatedJsons.stream()
                .filter(StartupTerminatedJson::isRedirected)
                .map(StartupTerminatedJson::getGameSessionUuid)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
    }

    private boolean hasSession(StartupTerminatedJson startupTerminatedJson) {
        String uuid = startupTerminatedJson.getGameSessionUuid();
        return uuid != null && !uuid.isEmpty();
    }

    private boolean isAfter(Date candidate, Date known) {
        if (candidate == null) {
            return false;
        }
        return known == null || candidate.after(known);
    }

    private Query buildTimeRangeQuery(Date fromDate, Date toDate) {
        Query query = new Query();
        if (fromDate != null && toDate != null) {
            query.addCriteria(Criteria.where("serverTime").gte(fromDate).lte(toDate));
        } else if (fromDate != null) {
            query.addCriteria(Criteria.where("serverTime").gte(fromDate));
        } else if (toDate != null) {
            query.addCriteria(Criteria.where("serverTime").lte(toDate));
        }
        return query;
    }
}
