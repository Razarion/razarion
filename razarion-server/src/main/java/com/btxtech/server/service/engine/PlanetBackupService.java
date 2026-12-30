package com.btxtech.server.service.engine;

import com.btxtech.server.model.engine.BackupPlanetOverview;
import com.btxtech.shared.gameengine.datatypes.BackupPlanetInfo;
import jakarta.annotation.PostConstruct;
import org.bson.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.aggregation.Aggregation;
import org.springframework.data.mongodb.core.aggregation.AggregationResults;
import org.springframework.data.mongodb.core.index.Index;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import static org.springframework.data.mongodb.core.aggregation.Aggregation.newAggregation;
import static org.springframework.data.mongodb.core.aggregation.Aggregation.project;

@Service
public class PlanetBackupService {
    public static final String PLANET_BACKUP = "planet_backup";
    private static final Duration KEEP_ALL = Duration.ofDays(1);
    private static final Duration KEEP_DAILY = Duration.ofDays(8);
    private final MongoTemplate mongoTemplate;
    private final Logger logger = LoggerFactory.getLogger(PlanetBackupService.class);

    public PlanetBackupService(MongoTemplate mongoTemplate) {
        this.mongoTemplate = mongoTemplate;
    }

    /**
     * What {@link #loadLastBackup} asks for on every start, and it had no index at all.
     * <p>
     * Deliberately <b>no</b> expiry, unlike every tracking collection. A TTL here is a rule that
     * deletes the world: it cannot say "keep the newest per planet", only "delete everything past
     * an age", and a server that has been down longer than that age would come back to an empty
     * planet. The backups of a shutdown and the ones made by hand stay until somebody deletes them in
     * the backend's restore list; the automatic ones are thinned out by {@link #saveAutomaticBackup},
     * which counts from the newest one and so never empties a planet.
     */
    @PostConstruct
    public void ensureIndexes() {
        try {
            mongoTemplate.indexOps(PLANET_BACKUP)
                    .ensureIndex(new Index().on("planetId", Sort.Direction.ASC).on("date", Sort.Direction.DESC));
        } catch (Exception e) {
            logger.warn("Could not ensure the planetId/date index on {}: {}", PLANET_BACKUP, e.getMessage());
        }
    }

    public BackupPlanetInfo loadLastBackup(int planetId) {
        Query query = new Query()
                .addCriteria(Criteria.where("planetId").is(planetId))
                .with(Sort.by(Sort.Direction.DESC, "date"))
                .limit(1);

        return mongoTemplate.findOne(query, BackupPlanetInfo.class, PLANET_BACKUP);
    }

    public void saveBackup(BackupPlanetInfo backupPlanetInfo) {
        mongoTemplate.save(backupPlanetInfo, PLANET_BACKUP);
    }

    /**
     * Saves a backup of the timer and thins out its older ones: 80 to 120 kB each (2026-12-30), 48 a
     * day and planet, in a 512 MB cluster.
     */
    public void saveAutomaticBackup(BackupPlanetInfo backupPlanetInfo) {
        backupPlanetInfo.setAutomatic(true);
        saveBackup(backupPlanetInfo);
        Criteria automatic = Criteria.where("planetId").is(backupPlanetInfo.getPlanetId()).and("automatic").is(true);
        Query datesQuery = new Query(automatic);
        datesQuery.fields().include("date").exclude("_id");
        List<Date> dates = mongoTemplate.find(datesQuery, Document.class, PLANET_BACKUP).stream()
                .map(document -> document.getDate("date"))
                .toList();
        List<Date> superfluous = superfluous(dates);
        if (!superfluous.isEmpty()) {
            mongoTemplate.remove(new Query(Criteria.where("planetId").is(backupPlanetInfo.getPlanetId())
                    .and("automatic").is(true)
                    .and("date").in(superfluous)), PLANET_BACKUP);
        }
    }

    /**
     * Kept are all of the last day and the newest of each (UTC) day of the week before. Counted from the
     * newest backup and not from now: a server that was down for a month finds what it left.
     */
    static List<Date> superfluous(List<Date> dates) {
        List<Date> newestFirst = dates.stream().sorted(Comparator.reverseOrder()).toList();
        if (newestFirst.isEmpty()) {
            return List.of();
        }
        Instant newest = newestFirst.get(0).toInstant();
        Set<LocalDate> keptDays = new HashSet<>();
        List<Date> superfluous = new ArrayList<>();
        for (Date date : newestFirst) {
            Duration age = Duration.between(date.toInstant(), newest);
            boolean firstOfItsDay = keptDays.add(LocalDate.ofInstant(date.toInstant(), ZoneOffset.UTC));
            if (age.compareTo(KEEP_ALL) > 0 && (!firstOfItsDay || age.compareTo(KEEP_DAILY) > 0)) {
                superfluous.add(date);
            }
        }
        return superfluous;
    }

    public BackupPlanetInfo loadBackup(BackupPlanetOverview backupPlanetOverview) {
        Query query = new Query()
                .addCriteria(Criteria.where("date").is(backupPlanetOverview.getDate())
                        .and("planetId").is(backupPlanetOverview.getPlanetId()));
        return mongoTemplate.findOne(query, BackupPlanetInfo.class, PLANET_BACKUP);
    }

    public List<BackupPlanetOverview> loadAllBackupBaseOverviews() {
        Aggregation aggregation = newAggregation(
                project("date", "planetId")
                        .andExpression("size(playerBaseInfos)").as("bases")
                        .andExpression("size(syncBaseItemInfos)").as("items")
                        .andExpression("size(backupComparisionInfos)").as("quests")
        );

        AggregationResults<BackupPlanetOverview> results =
                mongoTemplate.aggregate(aggregation, PLANET_BACKUP, BackupPlanetOverview.class);

        return results.getMappedResults();
    }

    public void deleteBackup(BackupPlanetOverview backupPlanetOverview) {
        Query query = new Query()
                .addCriteria(Criteria.where("date").is(backupPlanetOverview.getDate())
                        .and("planetId").is(backupPlanetOverview.getPlanetId()));

        mongoTemplate.remove(query, BackupPlanetInfo.class, PLANET_BACKUP);
    }

}