package com.btxtech.server.model.engine;

import com.btxtech.server.model.BaseEntity;
import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.gameengine.datatypes.config.PlanetConfig;
import jakarta.persistence.*;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static com.btxtech.server.service.PersistenceUtil.extractItemTypeLimitation;

/**
 * Created by Beat
 * 06.07.2016.
 */
@Entity
@Table(name = "PLANET")
public class PlanetEntity extends BaseEntity {
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn
    private GroundConfigEntity groundConfig;
    @OneToMany(orphanRemoval = true, cascade = CascadeType.ALL, fetch = FetchType.LAZY)
    @JoinColumn(nullable = false, name = "planet")
    private List<TerrainObjectPositionEntity> terrainObjectPositionEntities;
    @AttributeOverrides({
            @AttributeOverride(name = "x", column = @Column(name = "width")),
            @AttributeOverride(name = "y", column = @Column(name = "height")),
    })
    private DecimalPosition size;
    @ElementCollection
    @MapKeyJoinColumn(name = "baseItemTypeEntityId")
    @CollectionTable(name = "PLANET_LIMITATION")
    private Map<BaseItemTypeEntity, Integer> itemTypeLimitation;
    private int houseSpace;
    private int startRazarion;
    private int maxRazarion;
    private boolean pvp;
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn
    private BaseItemTypeEntity startBaseItemType;
    @Lob
    @Basic(fetch = FetchType.LAZY)
    private byte[] miniMapImage;
    @Lob
    @Basic(fetch = FetchType.LAZY)
    private byte[] compressedHeightMap;
    /**
     * SHA-256 of {@link #compressedHeightMap}, hex, as the HTTP entity tag for it. See
     * {@link com.btxtech.server.service.ContentDigest} for why it is stored rather than computed:
     * the blob is four megabytes and lazily fetched, and answering "has it changed?" must not have
     * to load it. Length stated, because a truncated digest would silently match the wrong content.
     */
    @Column(length = 64)
    private String heightMapDigest;
    /** SHA-256 of {@link #miniMapImage}, hex - the same arrangement as {@link #heightMapDigest}. */
    @Column(length = 64)
    private String miniMapDigest;

    public boolean isPvp() {
        return pvp;
    }

    public PlanetConfig toPlanetConfig() {
        PlanetConfig planetConfig = new PlanetConfig()
                .id(getId())
                .internalName(getInternalName())
                .size(size)
                .houseSpace(houseSpace)
                .startRazarion(startRazarion)
                .maxRazarion(maxRazarion)
                .pvp(pvp);
        if (groundConfig != null) {
            planetConfig.setGroundConfigId(groundConfig.getId());
        }
        planetConfig.setItemTypeLimitation(extractItemTypeLimitation(itemTypeLimitation));
        if (startBaseItemType != null) {
            planetConfig.setStartBaseItemTypeId(startBaseItemType.getId());
        }
        return planetConfig;
    }

    public void fromPlanetConfig(PlanetConfig planetConfig, GroundConfigEntity groundConfig, BaseItemTypeEntity startBaseItemType, Map<BaseItemTypeEntity, Integer> itemTypeLimitation) {
        setInternalName(planetConfig.getInternalName());
        this.groundConfig = groundConfig;
        houseSpace = planetConfig.getHouseSpace();
        startRazarion = planetConfig.getStartRazarion();
        maxRazarion = planetConfig.getMaxRazarion();
        pvp = planetConfig.isPvp();
        size = planetConfig.getSize();
        this.startBaseItemType = startBaseItemType;
        if (this.itemTypeLimitation == null) {
            this.itemTypeLimitation = new HashMap<>();
        }
        this.itemTypeLimitation.clear();
        this.itemTypeLimitation.putAll(itemTypeLimitation);
    }

    public List<TerrainObjectPositionEntity> getTerrainObjectPositionEntities() {
        if (terrainObjectPositionEntities == null) {
            terrainObjectPositionEntities = new ArrayList<>();
        }
        return terrainObjectPositionEntities;
    }

    public byte[] getMiniMapImage() {
        return miniMapImage;
    }

    public void setMiniMapImage(byte[] miniMapImage) {
        this.miniMapImage = miniMapImage;
    }

    public byte[] getCompressedHeightMap() {
        return compressedHeightMap;
    }

    public void setCompressedHeightMap(byte[] compressedHeightMap) {
        this.compressedHeightMap = compressedHeightMap;
    }

    public String getHeightMapDigest() {
        return heightMapDigest;
    }

    public void setHeightMapDigest(String heightMapDigest) {
        this.heightMapDigest = heightMapDigest;
    }

    public String getMiniMapDigest() {
        return miniMapDigest;
    }

    public void setMiniMapDigest(String miniMapDigest) {
        this.miniMapDigest = miniMapDigest;
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) {
            return true;
        }
        if (o == null || getClass() != o.getClass()) {
            return false;
        }

        PlanetEntity that = (PlanetEntity) o;
        return getId() != null && getId().equals(that.getId());
    }

    @Override
    public int hashCode() {
        return getId() != null ? getId().hashCode() : System.identityHashCode(this);
    }
}
