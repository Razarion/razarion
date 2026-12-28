package com.btxtech.server.service.history;

import com.btxtech.server.model.history.GameHistory;
import com.btxtech.server.model.history.GameHistorySource;
import com.btxtech.server.model.history.GameHistoryType;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.Collectors;

/**
 * How bad the scrapping on the PvP planet is (docs/game-design/planet-split.md): players taking out
 * other players' units and bases, how soon after landing, by whom, and what the victim does next.
 * Read from the game history, which both planet servers write to, so either server answers for all
 * planets. The rows are few - one per destroyed player unit - and kept 90 days.
 */
@Service
public class PvpReportService {
    static final Duration AFTERWARDS = Duration.ofHours(24);
    private final MongoTemplate mongoTemplate;

    public PvpReportService(MongoTemplate mongoTemplate) {
        this.mongoTemplate = mongoTemplate;
    }

    public record Day(String day, Integer planetId, int unitsLost, int basesWiped, int victims, int killers) {
    }

    /**
     * One base wiped by another player. minutesAfterLanding counts from the victim's first base on
     * that planet; afterwards: rebuilt (new base within 24 h), played-on (a quest or level, no new
     * base), left (nothing within 24 h), open (24 h not over yet).
     */
    public record Wipe(Date time, Integer planetId, String victim, String killer, Integer victimLevel, Integer killerLevel,
                       Long minutesAfterLanding, int unitsLostBefore, String afterwards) {
    }

    public record Report(Date since, int unitsLost, int basesWiped, List<Day> days, List<Wipe> wipes,
                         Map<String, Integer> afterwards) {
    }

    public Report report(int days) {
        Date since = Date.from(Instant.now().minus(Duration.ofDays(days)));
        List<GameHistory> pvp = find(Criteria.where("serverTime").gte(since)
                .and("type").in(GameHistoryType.ITEM_DESTROYED, GameHistoryType.BASE_DEFEATED)
                .and("source").is(GameHistorySource.HUMAN)
                .and("targetUserId").ne(null)
                .and("userId").ne(null))
                .stream().filter(GameHistory::isPlayerAgainstPlayer).toList();
        Set<String> users = new HashSet<>();
        pvp.forEach(row -> {
            users.add(row.getUserId());
            users.add(row.getTargetUserId());
        });
        List<GameHistory> context = users.isEmpty() ? List.of() : find(Criteria.where("userId").in(users)
                .and("source").is(GameHistorySource.HUMAN)
                .and("type").in(GameHistoryType.LEVEL_UP, GameHistoryType.BASE_CREATED, GameHistoryType.QUEST_PASSED, GameHistoryType.USER_LOGGED_IN));
        return build(since, pvp, context, new Date());
    }

    private List<GameHistory> find(Criteria criteria) {
        return mongoTemplate.find(new Query(criteria).with(Sort.by("serverTime")), GameHistory.class, HistoryService.GAME_HISTORY);
    }

    /** The report from the rows, apart from the database for the tests. */
    static Report build(Date since, List<GameHistory> pvp, List<GameHistory> context, Date now) {
        Map<String, List<GameHistory>> perUser = context.stream()
                .sorted(Comparator.comparing(GameHistory::getServerTime))
                .collect(Collectors.groupingBy(GameHistory::getUserId, TreeMap::new, Collectors.toList()));
        Map<String, List<GameHistory>> perDay = pvp.stream()
                .collect(Collectors.groupingBy(row -> day(row.getServerTime()) + "|" + row.getPlanetId(), TreeMap::new, Collectors.toList()));
        List<Day> days = new ArrayList<>();
        perDay.forEach((key, rows) -> days.add(new Day(key.substring(0, key.indexOf('|')), rows.get(0).getPlanetId(),
                (int) rows.stream().filter(row -> row.getType() == GameHistoryType.ITEM_DESTROYED).count(),
                (int) rows.stream().filter(row -> row.getType() == GameHistoryType.BASE_DEFEATED).count(),
                (int) rows.stream().map(GameHistory::getTargetUserId).distinct().count(),
                (int) rows.stream().map(GameHistory::getUserId).distinct().count())));
        List<Wipe> wipes = new ArrayList<>();
        for (GameHistory wipe : pvp) {
            if (wipe.getType() != GameHistoryType.BASE_DEFEATED) {
                continue;
            }
            List<GameHistory> victimRows = perUser.getOrDefault(wipe.getTargetUserId(), List.of());
            Date landed = victimRows.stream()
                    .filter(row -> row.getType() == GameHistoryType.BASE_CREATED && samePlanet(row, wipe))
                    .map(GameHistory::getServerTime).findFirst().orElse(null);
            int unitsBefore = (int) pvp.stream().filter(row -> row.getType() == GameHistoryType.ITEM_DESTROYED
                    && wipe.getTargetUserId().equals(row.getTargetUserId())
                    && !row.getServerTime().after(wipe.getServerTime())
                    && (landed == null || !row.getServerTime().before(landed))).count();
            wipes.add(new Wipe(wipe.getServerTime(), wipe.getPlanetId(), wipe.getTargetUserId(), wipe.getUserId(),
                    levelAt(victimRows, wipe.getServerTime()), levelAt(perUser.getOrDefault(wipe.getUserId(), List.of()), wipe.getServerTime()),
                    landed != null ? Duration.between(landed.toInstant(), wipe.getServerTime().toInstant()).toMinutes() : null,
                    unitsBefore, afterwards(victimRows, wipe.getServerTime(), now)));
        }
        Map<String, Integer> afterwards = new TreeMap<>();
        wipes.forEach(wipe -> afterwards.merge(wipe.afterwards(), 1, Integer::sum));
        return new Report(since,
                (int) pvp.stream().filter(row -> row.getType() == GameHistoryType.ITEM_DESTROYED).count(),
                wipes.size(), days, wipes, afterwards);
    }

    private static boolean samePlanet(GameHistory row, GameHistory wipe) {
        return wipe.getPlanetId() == null || wipe.getPlanetId().equals(row.getPlanetId());
    }

    private static Integer levelAt(List<GameHistory> rows, Date time) {
        Integer level = null;
        for (GameHistory row : rows) {
            if (row.getServerTime().after(time)) {
                break;
            }
            if ((row.getType() == GameHistoryType.LEVEL_UP || row.getType() == GameHistoryType.USER_LOGGED_IN) && row.getLevelNumber() != null) {
                level = row.getLevelNumber();
            }
        }
        return level;
    }

    static String afterwards(List<GameHistory> victimRows, Date wiped, Date now) {
        Date until = new Date(wiped.getTime() + AFTERWARDS.toMillis());
        List<GameHistory> next = victimRows.stream()
                .filter(row -> row.getServerTime().after(wiped) && row.getServerTime().before(until)).toList();
        if (next.stream().anyMatch(row -> row.getType() == GameHistoryType.BASE_CREATED)) {
            return "rebuilt";
        }
        if (next.stream().anyMatch(row -> row.getType() == GameHistoryType.QUEST_PASSED || row.getType() == GameHistoryType.LEVEL_UP)) {
            return "played-on";
        }
        return now.before(until) ? "open" : "left";
    }

    private static String day(Date time) {
        return time.toInstant().atOffset(ZoneOffset.UTC).toLocalDate().toString();
    }
}
