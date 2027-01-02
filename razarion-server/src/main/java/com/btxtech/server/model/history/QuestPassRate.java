package com.btxtech.server.model.history;

/** How many players got a quest in a time window and how many of them passed it. */
public class QuestPassRate {
    private int questId;
    private int started;
    private int passed;
    /** Half of those who passed needed at most this long, from getting the quest. Null if nobody passed. */
    private Integer medianSeconds;

    public QuestPassRate() {
    }

    public QuestPassRate(int questId, int started, int passed, Integer medianSeconds) {
        this.questId = questId;
        this.started = started;
        this.passed = passed;
        this.medianSeconds = medianSeconds;
    }

    public int getQuestId() { return questId; }
    public void setQuestId(int questId) { this.questId = questId; }
    public int getStarted() { return started; }
    public void setStarted(int started) { this.started = started; }
    public int getPassed() { return passed; }
    public void setPassed(int passed) { this.passed = passed; }
    public Integer getMedianSeconds() { return medianSeconds; }
    public void setMedianSeconds(Integer medianSeconds) { this.medianSeconds = medianSeconds; }
}
