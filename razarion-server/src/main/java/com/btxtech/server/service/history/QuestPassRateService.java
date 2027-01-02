package com.btxtech.server.service.history;

import com.btxtech.server.model.history.GameHistory;
import com.btxtech.server.model.history.GameHistoryType;
import com.btxtech.server.model.history.QuestPassRate;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/** The pass rate of every quest, from the game history. */
@Service
public class QuestPassRateService {
    /** Who got a quest this recently may still be on it and is left out, whether passed or not */
    static final Duration STILL_PLAYING = Duration.ofHours(1);
    private final MongoTemplate mongoTemplate;

    public QuestPassRateService(MongoTemplate mongoTemplate) {
        this.mongoTemplate = mongoTemplate;
    }

    /** Scans the collection, which has no index on type or serverTime: for an admin who asks for it, not for polling. */
    public List<QuestPassRate> load(Duration window) {
        Date now = new Date();
        Query query = new Query(Criteria.where("type").in(GameHistoryType.QUEST_ACTIVATED, GameHistoryType.QUEST_PASSED)
                .and("serverTime").gte(new Date(now.getTime() - window.toMillis())));
        query.fields().include("type", "serverTime", "userId", "questId");
        return build(mongoTemplate.find(query, GameHistory.class, HistoryService.GAME_HISTORY), now);
    }

    /**
     * Each player counts once per quest, from the first time he got it within the rows. A pass without that is not
     * counted: he got the quest before the window.
     */
    static List<QuestPassRate> build(Collection<GameHistory> rows, Date now) {
        Map<Integer, Map<String, Long>> starts = new TreeMap<>();
        for (GameHistory row : rows) {
            if (row.getType() == GameHistoryType.QUEST_ACTIVATED && isComplete(row)) {
                starts.computeIfAbsent(row.getQuestId(), id -> new HashMap<>())
                        .merge(row.getUserId(), row.getServerTime().getTime(), Math::min);
            }
        }
        long latestStart = now.getTime() - STILL_PLAYING.toMillis();
        starts.values().forEach(users -> users.values().removeIf(start -> start > latestStart));

        Map<Integer, Map<String, Long>> durations = new HashMap<>();
        for (GameHistory row : rows) {
            if (row.getType() == GameHistoryType.QUEST_PASSED && isComplete(row)) {
                Long start = starts.getOrDefault(row.getQuestId(), Map.of()).get(row.getUserId());
                if (start != null && row.getServerTime().getTime() >= start) {
                    durations.computeIfAbsent(row.getQuestId(), id -> new HashMap<>())
                            .merge(row.getUserId(), row.getServerTime().getTime() - start, Math::min);
                }
            }
        }

        List<QuestPassRate> rates = new ArrayList<>();
        starts.forEach((questId, users) -> {
            if (!users.isEmpty()) {
                List<Long> passed = durations.getOrDefault(questId, Map.of()).values().stream().sorted().toList();
                Integer median = passed.isEmpty() ? null : (int) (passed.get((passed.size() - 1) / 2) / 1000);
                rates.add(new QuestPassRate(questId, users.size(), passed.size(), median));
            }
        });
        return rates;
    }

    private static boolean isComplete(GameHistory row) {
        return row.getQuestId() != null && row.getUserId() != null && row.getServerTime() != null;
    }
}
