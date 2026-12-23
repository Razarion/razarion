package com.btxtech.uiservice.itemplacer;


import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.dto.BaseItemPlacerConfig;
import com.btxtech.shared.gameengine.ItemTypeService;
import com.btxtech.shared.gameengine.datatypes.config.PlaceConfig;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
import com.btxtech.shared.gameengine.datatypes.itemtype.FactoryType;
import com.btxtech.shared.gameengine.planet.pathing.PathingService;
import com.btxtech.shared.gameengine.planet.terrain.container.TerrainType;
import com.btxtech.shared.utils.MathHelper;
import com.btxtech.uiservice.item.BaseItemUiService;
import com.btxtech.uiservice.item.ResourceUiService;
import com.btxtech.uiservice.terrain.TerrainUiService;

import jakarta.inject.Inject;
import java.util.ArrayList;
import java.util.Collection;

/**
 * User: Razarion contributors
 * Date: 01.05.13
 * Time: 12:55
 */

public class BaseItemPlacerChecker {
    // private Logger logger = Logger.getLogger(BaseItemPlacerChecker.class.getName());
    private static final double SAFETY_DISTANCE = 0.2;
    private final TerrainUiService terrainUiService;
    private final BaseItemUiService baseItemUiService;
    private final ResourceUiService resourceUiService;
    private final ItemTypeService itemTypeService;
    private Collection<DecimalPosition> relativeItemPositions;
    private boolean isAllowedAreaOk;
    private boolean isTerrainOk;
    private boolean isItemsOk;
    private boolean isResourcesOk;
    private boolean isEnemiesOk;
    private boolean isRallyTerrainOk;
    private BaseItemType baseItemType;
    private PlaceConfig allowedArea;
    private double enemyFreeRadius;
    private DecimalPosition relativeRallyPosition;
    private double rallyRadius;
    private TerrainType rallyTerrainType;

    @Inject
    public BaseItemPlacerChecker(BaseItemUiService baseItemUiService, ResourceUiService resourceUiService, TerrainUiService terrainUiService, ItemTypeService itemTypeService) {
        this.baseItemUiService = baseItemUiService;
        this.resourceUiService = resourceUiService;
        this.terrainUiService = terrainUiService;
        this.itemTypeService = itemTypeService;
    }

    public void init(BaseItemType baseItemType, BaseItemPlacerConfig baseItemPlacerConfig) {
        this.baseItemType = baseItemType;
        allowedArea = baseItemPlacerConfig.getAllowedArea();
        setupGeometry(baseItemType, baseItemPlacerConfig);
        setupRallyGeometry(baseItemType);
    }

    public void check(DecimalPosition position) {
        // Reset everything up front: the checks below short-circuit, and on an exception a flag that
        // kept its value from the previous cursor position would silently decide isPositionValid().
        isAllowedAreaOk = false;
        isEnemiesOk = false;
        isItemsOk = false;
        isResourcesOk = false;
        isTerrainOk = false;
        isRallyTerrainOk = false;

        Collection<DecimalPosition> absoluteItemPositions = setupAbsolutePositions(position);
        isAllowedAreaOk = allowedArea == null || allowedArea.checkInside(absoluteItemPositions);
        if (isAllowedAreaOk) {
            isEnemiesOk = !baseItemUiService.hasEnemyForSpawn(position, enemyFreeRadius);
        }
        if (isEnemiesOk && baseItemType != null && baseItemType.getPhysicalAreaConfig() != null) {
            double radius = baseItemType.getPhysicalAreaConfig().getRadius();
            isItemsOk = !baseItemUiService.hasItemsInRangeInViewField(absoluteItemPositions, radius);
            // Resources count as occupied ground too: the master rejects a builder build over a resource
            // (SyncItemContainerServiceImpl.isFree()), and a base spawned on a resource spot blocks it.
            // Kept apart from isItemsOk so the player is told which of the two it is - "there is a
            // razarion field here" is not something the ghost model shows.
            isResourcesOk = isItemsOk && !resourceUiService.hasResourcesInRange(absoluteItemPositions, radius);
        }
        isTerrainOk = isResourcesOk && terrainUiService.isTerrainFree(absoluteItemPositions, baseItemType);
        isRallyTerrainOk = !hasRallyPoint() || terrainUiService.isTerrainFree(getAbsoluteRallyPosition(position), rallyRadius, rallyTerrainType);
    }

    public boolean isAllowedAreaOk() {
        return isAllowedAreaOk;
    }

    public boolean isTerrainOk() {
        return isTerrainOk;
    }

    public boolean isItemsOk() {
        return isItemsOk;
    }

    public boolean isResourcesOk() {
        return isResourcesOk;
    }

    public boolean isEnemiesOk() {
        return isEnemiesOk;
    }

    public boolean isRallyTerrainOk() {
        return isRallyTerrainOk;
    }

    public boolean isPositionValid() {
        return isAllowedAreaOk && isItemsOk && isResourcesOk && isEnemiesOk && isTerrainOk && isRallyTerrainOk;
    }

    public double getEnemyFreeRadius() {
        return enemyFreeRadius;
    }

    /** An item of another base within the distance, see BaseItemUiService#hasForeignItemInRange. */
    public boolean hasForeignItemInRange(DecimalPosition position, double radius) {
        return baseItemUiService.hasForeignItemInRange(position, radius);
    }

    /** Clear ground to the nearest item of another base, see BaseItemUiService#foreignItemGap. */
    public double foreignItemGap(DecimalPosition position) {
        return baseItemUiService.foreignItemGap(position);
    }

    public Collection<DecimalPosition> setupAbsolutePositions(DecimalPosition position) {
        return DecimalPosition.add(relativeItemPositions, position);
    }

    public Collection<DecimalPosition> getRelativeItemPositions() {
        return relativeItemPositions;
    }

    public boolean hasRallyPoint() {
        return relativeRallyPosition != null;
    }

    public DecimalPosition getRelativeRallyPosition() {
        return relativeRallyPosition;
    }

    public double getRallyRadius() {
        return rallyRadius;
    }

    public DecimalPosition getAbsoluteRallyPosition(DecimalPosition itemPosition) {
        return relativeRallyPosition != null ? itemPosition.add(relativeRallyPosition) : null;
    }

    private void setupRallyGeometry(BaseItemType baseItemType) {
        relativeRallyPosition = null;
        FactoryType factoryType = baseItemType.getFactoryType();
        if (factoryType == null || factoryType.getAbleToBuildIds() == null || factoryType.getAbleToBuildIds().isEmpty()) {
            return;
        }
        double maxRadius = 0;
        TerrainType terrainType = TerrainType.LAND;
        for (int ableToBuildId : factoryType.getAbleToBuildIds()) {
            BaseItemType buildable = itemTypeService.getBaseItemType(ableToBuildId);
            // A buildable that cannot be resolved, or one without a physical area, is skipped rather
            // than dereferenced: this runs once per placer activation and a trap here is not
            // catchable in TeaVM WASM-GC.
            if (buildable == null || buildable.getPhysicalAreaConfig() == null) {
                continue;
            }
            double radius = buildable.getPhysicalAreaConfig().getRadius();
            if (radius > maxRadius) {
                maxRadius = radius;
            }
            // Only when it has one. Overwriting the LAND default with null would leave
            // rallyTerrainType null, and the rally check dereferences it on every cursor move.
            if (buildable.getPhysicalAreaConfig().getTerrainType() != null) {
                terrainType = buildable.getPhysicalAreaConfig().getTerrainType();
            }
        }
        rallyRadius = maxRadius;
        rallyTerrainType = terrainType;
        // Mirror SyncFactory.setupRallyPoint: rally to the right of the factory at totalRadius distance.
        double totalRadius = maxRadius + baseItemType.getPhysicalAreaConfig().getRadius() + 2.0 * PathingService.STOP_DETECTION_NEIGHBOUR_DISTANCE;
        relativeRallyPosition = new DecimalPosition(totalRadius, 0);
    }

    private void setupGeometry(BaseItemType baseItemType, BaseItemPlacerConfig baseItemPlacerConfig) {
        relativeItemPositions = new ArrayList<>();
        double itemRadius = baseItemType.getPhysicalAreaConfig().getRadius() + SAFETY_DISTANCE;
        double bipcEnemyFreeRadius = baseItemPlacerConfig.getEnemyFreeRadius() != null ? baseItemPlacerConfig.getEnemyFreeRadius() : 0;
        if (baseItemPlacerConfig.getBaseItemCount() == 1) {
            relativeItemPositions.add(new DecimalPosition(0, 0));
            enemyFreeRadius = itemRadius + bipcEnemyFreeRadius;
        } else {
            double value = Math.sqrt(baseItemPlacerConfig.getBaseItemCount());
            int columns = (int) Math.ceil(value);
            int rows = (int) Math.round(value);
            double columnOffset = (double) (columns - 1) * itemRadius;
            double rowOffset = (double) (rows - 1) * itemRadius;
            int count = 0;
            for (int column = 0; column < columns; column++) {
                for (int row = 0; row < rows; row++) {
                    count++;
                    if (count <= baseItemPlacerConfig.getBaseItemCount()) {
                        double xPos = (double) column * baseItemType.getPhysicalAreaConfig().getRadius() * 2.0 - columnOffset;
                        double yPos = (double) row * baseItemType.getPhysicalAreaConfig().getRadius() * 2.0 - rowOffset;
                        relativeItemPositions.add(new DecimalPosition(xPos, yPos));
                    }
                }
            }
            enemyFreeRadius = bipcEnemyFreeRadius + MathHelper.getPythagorasC((double) columns * itemRadius, (double) rows * itemRadius);
        }
    }
}
