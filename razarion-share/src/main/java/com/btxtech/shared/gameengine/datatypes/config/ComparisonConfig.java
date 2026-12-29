package com.btxtech.shared.gameengine.datatypes.config;

import com.btxtech.shared.system.Nullable;
import jsinterop.annotations.JsType;

import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * User: Razarion contributors
 * Date: 01.01.2011
 * Time: 14:04:29
 */
@JsType
public class ComparisonConfig {
    private Integer count;
    private Map<Integer, Integer> typeCount;
    private boolean includeExisting;
    private Integer timeSeconds;
    private PlaceConfig placeConfig;
    private Integer startRegionId;
    private List<Integer> botIds;
    private boolean playersOnly;

    /**
     * @return Key Item Type, Value count
     */
    public Integer[][] toTypeCountAngular() {
        if (typeCount == null) {
            return null;
        }

        Integer[][] types = new Integer[typeCount.size()][];
        int index = 0;
        for (Map.Entry<Integer, Integer> entry : typeCount.entrySet()) {
            types[index++] = new Integer[]{entry.getKey(), entry.getValue()};
        }
        return types;
    }

    public Set<Integer> toBotIdSet() {
        if (botIds != null) {
            return new HashSet<>(botIds);
        } else {
            return null;
        }
    }

    public @Nullable Integer getCount() {
        return count;
    }

    public void setCount(@Nullable Integer count) {
        this.count = count;
    }

    public boolean isIncludeExisting() {
        return includeExisting;
    }

    public void setIncludeExisting(boolean includeExisting) {
        this.includeExisting = includeExisting;
    }

    public Map<Integer, Integer> getTypeCount() {
        return typeCount;
    }

    public void setTypeCount(Map<Integer, Integer> typeCount) {
        this.typeCount = typeCount;
    }

    public @Nullable Integer getTimeSeconds() {
        return timeSeconds;
    }

    public void setTimeSeconds(@Nullable Integer timeSeconds) {
        this.timeSeconds = timeSeconds;
    }

    public @Nullable PlaceConfig getPlaceConfig() {
        return placeConfig;
    }

    public void setPlaceConfig(@Nullable PlaceConfig placeConfig) {
        this.placeConfig = placeConfig;
    }

    public @Nullable Integer getStartRegionId() {
        return startRegionId;
    }

    public void setStartRegionId(@Nullable Integer startRegionId) {
        this.startRegionId = startRegionId;
    }

    public List<Integer> getBotIds() {
        return botIds;
    }

    public void setBotIds(List<Integer> botIds) {
        this.botIds = botIds;
    }

    /**
     * For SYNC_ITEM_KILLED: only units and buildings of other players count. Bots count as well while
     * there is no such target, and after a while, so nobody hangs in the quest.
     */
    public boolean isPlayersOnly() {
        return playersOnly;
    }

    public void setPlayersOnly(boolean playersOnly) {
        this.playersOnly = playersOnly;
    }

    public ComparisonConfig playersOnly(boolean playersOnly) {
        setPlayersOnly(playersOnly);
        return this;
    }

    public ComparisonConfig count(Integer count) {
        setCount(count);
        return this;
    }

    public ComparisonConfig typeCount(Map<Integer, Integer> typeCount) {
        setTypeCount(typeCount);
        return this;
    }

    public ComparisonConfig timeSeconds(Integer timeSeconds) {
        setTimeSeconds(timeSeconds);
        return this;
    }

    public ComparisonConfig placeConfig(PlaceConfig placeConfig) {
        setPlaceConfig(placeConfig);
        return this;
    }

    public ComparisonConfig startRegionId(Integer startRegionId) {
        setStartRegionId(startRegionId);
        return this;
    }

    public ComparisonConfig botIds(List<Integer> botIds) {
        setBotIds(botIds);
        return this;
    }

    public ComparisonConfig includeExisting(boolean includeExisting) {
        setIncludeExisting(includeExisting);
        return this;
    }
}