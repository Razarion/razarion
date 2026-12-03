package com.btxtech.server.model.engine;

import com.btxtech.server.model.BaseEntity;
import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.gameengine.datatypes.config.PlaceConfig;
import com.btxtech.shared.gameengine.datatypes.config.bot.BotConfig;
import com.btxtech.shared.gameengine.datatypes.config.bot.BotEnragementStateConfig;
import com.btxtech.shared.gameengine.planet.terrain.BotGroundSlopeBox;
import com.btxtech.shared.gameengine.datatypes.config.bot.BotType;
import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OneToOne;
import jakarta.persistence.OrderColumn;
import jakarta.persistence.Table;

import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "BOT_CONFIG")
public class BotConfigEntity extends BaseEntity {
    private Integer auxiliaryId;
    private boolean npc;
    private int actionDelay;
    @OneToOne(cascade = CascadeType.ALL, fetch = FetchType.LAZY, orphanRemoval = true)
    private PlaceConfigEntity realm;
    private String name;
    private boolean autoAttack;
    private Integer minInactiveMs;
    private Integer maxInactiveMs;
    private Integer minActiveMs;
    private Integer maxActiveMs;
    @OneToMany(orphanRemoval = true, cascade = CascadeType.ALL)
    @JoinColumn(name = "botConfig", nullable = false)
    private List<BotEnragementStateConfigEntity> botEnragementStateConfigs;
    private boolean groundBoxEnabled;
    private boolean noBoxDrop;
    private Double groundBoxHeight;
    @ElementCollection
    @CollectionTable(name = "BOT_CONFIG_GROUND_BOX_POSITIONS", joinColumns = @JoinColumn(name = "OWNER_ID"))
    @OrderColumn(name = "orderColumn")
    private List<DecimalPosition> groundBoxPositions;
    @OneToMany(orphanRemoval = true, cascade = CascadeType.ALL)
    @JoinColumn(name = "botConfig", nullable = false)
    private List<BotGroundSlopeBoxEntity> botGroundSlopeBoxEntities;
    @OneToOne(cascade = CascadeType.ALL, fetch = FetchType.LAZY, orphanRemoval = true)
    private PlaceConfigEntity campRegion;
    private Integer campCount;
    // Null for the bots from before the type: an outpost. Length set, or Hibernate guesses one (PROD cut enums off).
    @Enumerated(EnumType.STRING)
    @Column(length = 16)
    private BotType type;
    private Double campClearance;
    // Boxed: the column comes to a table with rows, a primitive would make it NOT NULL without a default.
    private Boolean campMoveOn;

    public BotConfig toBotConfig() {
        PlaceConfig realm = null;
        if (this.realm != null) {
            realm = this.realm.toPlaceConfig();
        }
        List<BotEnragementStateConfig> botEnragementStateConfigs = new ArrayList<>();
        if (this.botEnragementStateConfigs != null) {
            for (BotEnragementStateConfigEntity botEnragementStateConfigEnity : this.botEnragementStateConfigs) {
                botEnragementStateConfigs.add(botEnragementStateConfigEnity.toBotEnragementStateConfig());
            }
        }
        List<DecimalPosition> lazyInitPositions = new ArrayList<>();
        if (groundBoxPositions != null) {
            lazyInitPositions.addAll(groundBoxPositions);
        }
        List<BotGroundSlopeBox> botGroundSlopeBoxes = new ArrayList<>();
        if (botGroundSlopeBoxEntities != null) {
            botGroundSlopeBoxes.addAll(botGroundSlopeBoxEntities.stream().map(BotGroundSlopeBoxEntity::toBotGroundSlopeBox).toList());
        }
        return new BotConfig()
                .auxiliaryId(auxiliaryId)
                .id(getId())
                .internalName(getInternalName())
                .autoAttack(autoAttack)
                .npc(npc)
                .actionDelay(actionDelay)
                .realm(realm)
                .name(name)
                .minInactiveMs(minInactiveMs)
                .maxInactiveMs(maxInactiveMs)
                .minActiveMs(minActiveMs)
                .maxActiveMs(maxActiveMs)
                .botEnragementStateConfigs(botEnragementStateConfigs)
                .groundBoxEnabled(groundBoxEnabled)
                .noBoxDrop(noBoxDrop)
                .groundBoxHeight(groundBoxHeight)
                .groundBoxPositions(lazyInitPositions)
                .botGroundSlopeBoxes(botGroundSlopeBoxes)
                .campRegion(campRegion != null ? campRegion.toPlaceConfig() : null)
                .campCount(campCount)
                .type(type)
                .campClearance(campClearance)
                .campMoveOn(campMoveOn != null && campMoveOn);
    }

    public BotConfigEntity fromBotConfig(BotConfig botConfig) {
        setInternalName(botConfig.getInternalName());
        auxiliaryId = botConfig.getAuxiliaryId();
        npc = botConfig.isNpc();
        actionDelay = botConfig.getActionDelay();
        if (botConfig.getRealm() != null) {
            realm = new PlaceConfigEntity();
            realm.fromPlaceConfig(botConfig.getRealm());
        } else {
            realm = null;
        }
        name = botConfig.getName();
        autoAttack = botConfig.isAutoAttack();
        minInactiveMs = botConfig.getMinInactiveMs();
        maxInactiveMs = botConfig.getMaxInactiveMs();
        minActiveMs = botConfig.getMinActiveMs();
        maxActiveMs = botConfig.getMaxActiveMs();
        if (this.botEnragementStateConfigs == null) {
            this.botEnragementStateConfigs = new ArrayList<>();
        }
        this.botEnragementStateConfigs.clear();
        if (botConfig.getBotEnragementStateConfigs() != null) {
            for (BotEnragementStateConfig botEnragementStateConfig : botConfig.getBotEnragementStateConfigs()) {
                BotEnragementStateConfigEntity botEnragementStateConfigEntity = new BotEnragementStateConfigEntity();
                botEnragementStateConfigEntity.fromBotEnragementStateConfig(botEnragementStateConfig);
                this.botEnragementStateConfigs.add(botEnragementStateConfigEntity);
            }
        }
        groundBoxEnabled = botConfig.isGroundBoxEnabled();
        noBoxDrop = botConfig.isNoBoxDrop();
        if (botConfig.getCampRegion() != null) {
            campRegion = new PlaceConfigEntity();
            campRegion.fromPlaceConfig(botConfig.getCampRegion());
        } else {
            campRegion = null;
        }
        campCount = botConfig.getCampCount();
        type = botConfig.getType();
        campClearance = botConfig.getCampClearance();
        campMoveOn = botConfig.isCampMoveOn();
        groundBoxHeight = botConfig.getGroundBoxHeight();
        if (groundBoxPositions == null) {
            groundBoxPositions = new ArrayList<>();
        }
        groundBoxPositions.clear();
        groundBoxPositions.addAll(botConfig.getGroundBoxPositions());
        if (botGroundSlopeBoxEntities == null) {
            botGroundSlopeBoxEntities = new ArrayList<>();
        }
        botGroundSlopeBoxEntities.clear();
        if (botConfig.getBotGroundSlopeBoxes() != null) {
            botGroundSlopeBoxEntities.addAll(botConfig.getBotGroundSlopeBoxes()
                    .stream()
                    .map(botGroundSlopeBox -> new BotGroundSlopeBoxEntity().fromBotGroundSlopeBox(botGroundSlopeBox))
                    .toList());
        }
        return this;
    }

    public BotConfigEntity setAutoAttack(boolean autoAttack) {
        this.autoAttack = autoAttack;
        return this;
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) {
            return true;
        }
        if (o == null || getClass() != o.getClass()) {
            return false;
        }

        BotConfigEntity that = (BotConfigEntity) o;
        return getId() != null && getId().equals(that.getId());
    }

    @Override
    public int hashCode() {
        return getId() != null ? getId().hashCode() : System.identityHashCode(this);
    }
}
