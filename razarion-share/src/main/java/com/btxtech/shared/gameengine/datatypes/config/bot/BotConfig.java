package com.btxtech.shared.gameengine.datatypes.config.bot;


import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.dto.Config;
import com.btxtech.shared.gameengine.datatypes.config.PlaceConfig;
import com.btxtech.shared.gameengine.planet.terrain.BotGroundSlopeBox;
import com.btxtech.shared.system.Nullable;

import java.util.List;

public class BotConfig implements Config {
    private Integer id;
    private String internalName;
    private Integer auxiliaryId;
    private boolean npc;
    private int actionDelay;
    private PlaceConfig realm;
    private String name;
    private boolean autoAttack;
    private Integer minInactiveMs;
    private Integer maxInactiveMs;
    private Integer minActiveMs;
    private Integer maxActiveMs;
    private List<BotEnragementStateConfig> botEnragementStateConfigs;
    private boolean groundBoxEnabled;
    private boolean noBoxDrop;
    private Double groundBoxHeight;
    private List<DecimalPosition> groundBoxPositions;
    private List<BotGroundSlopeBox> botGroundSlopeBoxes;
    /**
     * Null means OUTPOST.
     */
    private BotType type;
    /**
     * REGION: where the camps are spread, in map coordinates.
     */
    private PlaceConfig campRegion;
    /**
     * REGION: how many camps.
     */
    private Integer campCount;
    /**
     * REGION: a camp is placed where no item of anybody stands within its realm and this many metres
     * around it. Null: items do not matter, only the terrain and the other camps.
     */
    private Double campClearance;
    /**
     * REGION: a camp whose items are all destroyed is set up anew at another spot, after the longest
     * re-pop time of its items. Otherwise its items come back where it stands, as at an outpost.
     */
    private boolean campMoveOn;

    public int getId() {
        // id is null for a not-yet-persisted (new) BotConfig. The Config contract
        // forces a primitive return, so map "no id" to 0 instead of unboxing null
        // (NPE). 0 matches no persisted entity, so id-preserving updates
        // (fromConfigsNoClear) correctly treat it as a new bot.
        return id == null ? 0 : id;
    }

    public void setId(Integer id) {
        this.id = id;
    }

    public String getInternalName() {
        return internalName;
    }

    public void setInternalName(String internalName) {
        this.internalName = internalName;
    }

    public Integer getAuxiliaryId() {
        return auxiliaryId;
    }

    public void setAuxiliaryId(Integer auxiliaryId) {
        this.auxiliaryId = auxiliaryId;
    }

    public boolean isNpc() {
        return npc;
    }

    public void setNpc(boolean npc) {
        this.npc = npc;
    }

    public int getActionDelay() {
        return actionDelay;
    }

    public void setActionDelay(int actionDelay) {
        this.actionDelay = actionDelay;
    }

    public @Nullable PlaceConfig getRealm() {
        return realm;
    }

    public void setRealm(@Nullable PlaceConfig realm) {
        this.realm = realm;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public boolean isAutoAttack() {
        return autoAttack;
    }

    public void setAutoAttack(boolean autoAttack) {
        this.autoAttack = autoAttack;
    }

    public @Nullable Integer getMinInactiveMs() {
        return minInactiveMs;
    }

    public void setMinInactiveMs(@Nullable Integer minInactiveMs) {
        this.minInactiveMs = minInactiveMs;
    }

    public @Nullable Integer getMaxInactiveMs() {
        return maxInactiveMs;
    }

    public void setMaxInactiveMs(@Nullable Integer maxInactiveMs) {
        this.maxInactiveMs = maxInactiveMs;
    }

    public @Nullable Integer getMinActiveMs() {
        return minActiveMs;
    }

    public void setMinActiveMs(@Nullable Integer minActiveMs) {
        this.minActiveMs = minActiveMs;
    }

    public @Nullable Integer getMaxActiveMs() {
        return maxActiveMs;
    }

    public void setMaxActiveMs(@Nullable Integer maxActiveMs) {
        this.maxActiveMs = maxActiveMs;
    }

    public List<BotEnragementStateConfig> getBotEnragementStateConfigs() {
        return botEnragementStateConfigs;
    }

    public void setBotEnragementStateConfigs(List<BotEnragementStateConfig> botEnragementStateConfigs) {
        this.botEnragementStateConfigs = botEnragementStateConfigs;
    }

    public boolean isGroundBoxEnabled() {
        return groundBoxEnabled;
    }

    public void setGroundBoxEnabled(boolean groundBoxEnabled) {
        this.groundBoxEnabled = groundBoxEnabled;
    }

    /**
     * The items of this bot drop no boxes, whatever their item type says. The drop belongs to the
     * item type, which several bots share: without this the bots of the low levels would be camped
     * by high-level players for their boxes.
     */
    public boolean isNoBoxDrop() {
        return noBoxDrop;
    }

    public void setNoBoxDrop(boolean noBoxDrop) {
        this.noBoxDrop = noBoxDrop;
    }

    public @Nullable Double getGroundBoxHeight() {
        return groundBoxHeight;
    }

    public void setGroundBoxHeight(@Nullable Double groundBoxHeight) {
        this.groundBoxHeight = groundBoxHeight;
    }

    public List<DecimalPosition> getGroundBoxPositions() {
        return groundBoxPositions;
    }

    public void setGroundBoxPositions(List<DecimalPosition> groundBoxPositions) {
        this.groundBoxPositions = groundBoxPositions;
    }

    public List<BotGroundSlopeBox> getBotGroundSlopeBoxes() {
        return botGroundSlopeBoxes;
    }

    public void setBotGroundSlopeBoxes(List<BotGroundSlopeBox> botGroundSlopeBoxes) {
        this.botGroundSlopeBoxes = botGroundSlopeBoxes;
    }

    public BotConfig id(Integer id) {
        setId(id);
        return this;
    }

    public BotConfig internalName(String internalName) {
        setInternalName(internalName);
        return this;
    }

    public BotConfig auxiliaryId(Integer auxiliaryId) {
        setAuxiliaryId(auxiliaryId);
        return this;
    }

    public BotConfig npc(boolean npc) {
        setNpc(npc);
        return this;
    }

    public BotConfig actionDelay(int actionDelay) {
        setActionDelay(actionDelay);
        return this;
    }

    public BotConfig realm(PlaceConfig realm) {
        setRealm(realm);
        return this;
    }

    public BotConfig name(String name) {
        setName(name);
        return this;
    }

    public BotConfig autoAttack(boolean autoAttack) {
        setAutoAttack(autoAttack);
        return this;
    }

    public BotConfig minInactiveMs(Integer minInactiveMs) {
        setMinInactiveMs(minInactiveMs);
        return this;
    }

    public BotConfig maxInactiveMs(Integer maxInactiveMs) {
        setMaxInactiveMs(maxInactiveMs);
        return this;
    }

    public BotConfig minActiveMs(Integer minActiveMs) {
        setMinActiveMs(minActiveMs);
        return this;
    }

    public BotConfig maxActiveMs(Integer maxActiveMs) {
        setMaxActiveMs(maxActiveMs);
        return this;
    }

    public BotConfig botEnragementStateConfigs(List<BotEnragementStateConfig> botEnragementStateConfigs) {
        setBotEnragementStateConfigs(botEnragementStateConfigs);
        return this;
    }

    public BotConfig groundBoxEnabled(boolean groundBoxEnabled) {
        setGroundBoxEnabled(groundBoxEnabled);
        return this;
    }

    public BotConfig noBoxDrop(boolean noBoxDrop) {
        setNoBoxDrop(noBoxDrop);
        return this;
    }

    public BotConfig groundBoxHeight(Double groundBoxHeight) {
        setGroundBoxHeight(groundBoxHeight);
        return this;
    }

    public BotConfig groundBoxPositions(List<DecimalPosition> groundBoxPositions) {
        setGroundBoxPositions(groundBoxPositions);
        return this;
    }

    public BotConfig botGroundSlopeBoxes(List<BotGroundSlopeBox> botGroundSlopeBoxes) {
        setBotGroundSlopeBoxes(botGroundSlopeBoxes);
        return this;
    }

    public @Nullable PlaceConfig getCampRegion() {
        return campRegion;
    }

    public void setCampRegion(@Nullable PlaceConfig campRegion) {
        this.campRegion = campRegion;
    }

    public @Nullable Integer getCampCount() {
        return campCount;
    }

    public void setCampCount(@Nullable Integer campCount) {
        this.campCount = campCount;
    }

    public @Nullable BotType getType() {
        return type;
    }

    public void setType(@Nullable BotType type) {
        this.type = type;
    }

    public @Nullable Double getCampClearance() {
        return campClearance;
    }

    public void setCampClearance(@Nullable Double campClearance) {
        this.campClearance = campClearance;
    }

    public boolean isCampMoveOn() {
        return campMoveOn;
    }

    public void setCampMoveOn(boolean campMoveOn) {
        this.campMoveOn = campMoveOn;
    }

    public BotConfig type(BotType type) {
        setType(type);
        return this;
    }

    public BotConfig campClearance(Double campClearance) {
        setCampClearance(campClearance);
        return this;
    }

    public BotConfig campMoveOn(boolean campMoveOn) {
        setCampMoveOn(campMoveOn);
        return this;
    }

    public BotConfig campRegion(PlaceConfig campRegion) {
        setCampRegion(campRegion);
        return this;
    }

    public BotConfig campCount(Integer campCount) {
        setCampCount(campCount);
        return this;
    }

    /**
     * A region bot with what it takes to place camps: a region, how many, and a realm.
     */
    public boolean campTemplate() {
        return type == BotType.REGION && campRegion != null && campCount != null && campCount > 0 && realm != null;
    }

    /**
     * One camp of a region bot: realm and every item place moved from relative (0/0) to the camp centre
     * delta, the rest shared with this config. Same id, so kills on any camp count for the quests that
     * name this bot. The copy is an ordinary bot (no type), so it is not spread again.
     */
    public BotConfig movedBy(DecimalPosition delta) {
        BotConfig copy = new BotConfig()
                .id(id)
                .internalName(internalName)
                .auxiliaryId(auxiliaryId)
                .npc(npc)
                .actionDelay(actionDelay)
                .realm(PlaceConfig.cloneWithAbsolutePosition(realm, delta))
                .name(name)
                .autoAttack(autoAttack)
                .minInactiveMs(minInactiveMs)
                .maxInactiveMs(maxInactiveMs)
                .minActiveMs(minActiveMs)
                .maxActiveMs(maxActiveMs)
                .groundBoxEnabled(false) // the ground box is baked into the terrain at one spot
                .noBoxDrop(noBoxDrop);
        if (botEnragementStateConfigs != null) {
            copy.setBotEnragementStateConfigs(botEnragementStateConfigs.stream().map(state -> state.movedBy(delta)).collect(java.util.stream.Collectors.toList()));
        }
        return copy;
    }

    public boolean intervalBot() {
        return minInactiveMs != null || maxInactiveMs != null || minActiveMs != null || maxActiveMs != null;
    }

    public boolean intervalValid() {
        return !(minInactiveMs == null || maxInactiveMs == null || minActiveMs == null || maxActiveMs == null)
                && !(minInactiveMs <= 0 || maxInactiveMs <= 0 || minActiveMs <= 0 || maxActiveMs <= 0)
                && minInactiveMs <= maxInactiveMs
                && minActiveMs <= maxActiveMs;
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) {
            return true;
        }
        if (o == null || getClass() != o.getClass()) {
            return false;
        }

        BotConfig botConfig = (BotConfig) o;

        return id == botConfig.id;
    }

    @Override
    public int hashCode() {
        return id;
    }

    @Override
    public String toString() {
        return "BotConfig" + name + "(" + id + "): realm: " + realm;
    }
}
