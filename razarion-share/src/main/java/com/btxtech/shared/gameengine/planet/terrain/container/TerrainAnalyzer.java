package com.btxtech.shared.gameengine.planet.terrain.container;

import com.btxtech.shared.datatypes.Circle2D;
import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Index;
import com.btxtech.shared.datatypes.Line;
import com.btxtech.shared.datatypes.Rectangle2D;
import com.btxtech.shared.datatypes.Vertex;
import com.btxtech.shared.gameengine.datatypes.workerdto.NativeUtil;
import com.btxtech.shared.gameengine.planet.pathing.Obstacle;
import com.btxtech.shared.gameengine.planet.pathing.ObstacleTerrainObject;
import com.btxtech.shared.gameengine.planet.terrain.TerrainUtil;
import com.btxtech.shared.gameengine.planet.terrain.container.json.NativeBotGround;
import com.btxtech.shared.gameengine.planet.terrain.container.json.NativeBotGroundSlopeBox;
import com.btxtech.shared.gameengine.planet.terrain.container.json.NativeTerrainShapeObjectList;
import com.btxtech.shared.gameengine.planet.terrain.container.json.NativeTerrainShapeObjectPosition;
import com.btxtech.shared.utils.CollectionUtils;
import com.btxtech.shared.utils.GeometricUtil;
import com.btxtech.shared.utils.MathHelper;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.btxtech.shared.gameengine.planet.terrain.TerrainUtil.*;

public class TerrainAnalyzer {
    // private final Logger log = Logger.getLogger(TerrainAnalyzer.class.getName());
    private static final byte[] NO_BLOCKED_NODES = new byte[0];
    /** Client only, tile-local: see setLocalBlockedNodeMask. */
    private byte[] localBlockedNodeMask;
    /** Edge length of the cells the terrain object circles are filed under for {@link #getObstacles}. */
    private static final int OBSTACLE_CELL_SIZE = 8;
    private final HeightMapAccess heightMapAccess;
    private final TerrainShapeManager terrainShapeManager;
    private static final TerrainType[] TERRAIN_TYPES = TerrainType.values();
    /**
     * Terrain type per node, worked out once: one array per tile, the ordinal + 1, 0 = not yet. It was a
     * HashMap keyed by Index, whose hash (31 * x + y) gives a whole planet of nodes only some 64 000
     * values - long chains in every bucket, and A* asks for every node it looks at ([SlowPath] up to
     * 1270 ms on PROD, 24.10.2026). Nodes off the tile grid keep the map.
     */
    private byte[][] terrainTypeTiles;
    private final Map<Index, TerrainType> terrainTypeOffGrid = new HashMap<>();
    /**
     * Per tile bitmask (one bit per node, row-major) of the nodes blocked by terrain objects.
     * Built lazily per tile by stamping every blocking circle once, instead of scanning all
     * objects of the tile for every single node - see {@link #buildBlockedNodeMask}.
     */
    private final Map<Index, byte[]> blockedNodeMasks = new HashMap<>();
    private int lastMaskTileX = Integer.MIN_VALUE;
    private int lastMaskTileY = Integer.MIN_VALUE;
    private byte[] lastMask;
    /** As {@link #blockedNodeMasks}, without the plants: what blocks a driving unit, see {@link #getDriveTerrainType}. */
    private final Map<Index, byte[]> driveBlockedNodeMasks = new HashMap<>();
    /** Ground under the nodes only plants block. Few, so a map will do. */
    private final Map<Index, TerrainType> groundUnderPlants = new HashMap<>();
    /**
     * The blocking terrain object circles, each filed under every cell of {@link #OBSTACLE_CELL_SIZE}
     * its circle touches, row-major, null = no circle. Built on the first {@link #getObstacles} call
     * for the whole planet: ORCA asks for every moving unit in every tick, a scan over the objects of
     * a tile would be paid each time.
     */
    private List<List<ObstacleTerrainObject>> obstacleCells;
    private int obstacleCellXCount;
    private int obstacleCellYCount;

    public TerrainAnalyzer(HeightMapAccess heightMapAccess, TerrainShapeManager terrainShape) {
        this.heightMapAccess = heightMapAccess;
        this.terrainShapeManager = terrainShape;
    }

    private static Double findHeightInSlopeBoxes(TerrainShapeTile terrainShapeTile, DecimalPosition position) {
        for (NativeBotGround nativeBotGround : terrainShapeTile.getNativeBotGrounds()) {
            if (nativeBotGround.botGroundSlopeBoxes != null) {
                for (NativeBotGroundSlopeBox botGroundSlopeBox : nativeBotGround.botGroundSlopeBoxes) {
                    DecimalPosition boxMiddle = new DecimalPosition(botGroundSlopeBox.xPos, botGroundSlopeBox.yPos);
                    Rectangle2D box = Rectangle2D.generateRectangleFromMiddlePoint(boxMiddle, BOT_BOX_LENGTH, BOT_BOX_LENGTH);
                    if (box.containsExclusive(position)) {

                        double yRot = botGroundSlopeBox.yRot % (2 * Math.PI);
                        double factor;
                        if (yRot < Math.toRadians(90)) {
                            factor = (position.getX() - box.startX()) / BOT_BOX_LENGTH;
                        } else if (yRot < Math.toRadians(180)) {
                            factor = 1 - (position.getY() - box.startY()) / BOT_BOX_LENGTH;
                        } else if (yRot < Math.toRadians(270)) {
                            factor = 1 - (position.getX() - box.startX()) / BOT_BOX_LENGTH;
                        } else {
                            factor = (position.getY() - box.startY()) / BOT_BOX_LENGTH;
                        }

                        double heightDelta = Math.tan(botGroundSlopeBox.zRot) * BOT_BOX_LENGTH;
                        return botGroundSlopeBox.height + heightDelta * factor - heightDelta / 2;
                    }
                }
            }
        }
        return null;
    }

    public Vertex toPosition3d(DecimalPosition position2d) {
        double z = getHeightNodeAt(TerrainUtil.terrainPositionToNodeIndex(position2d));
        return new Vertex(position2d, z);
    }

    public TerrainType getTerrainType(Index terrainNodeIndex) {
        int x = terrainNodeIndex.getX();
        int y = terrainNodeIndex.getY();
        int tileXCount = terrainShapeManager != null ? terrainShapeManager.getTileXCount() : 0;
        int tileYCount = terrainShapeManager != null ? terrainShapeManager.getTileYCount() : 0;
        if (x < 0 || y < 0 || x >= tileXCount * NODE_X_COUNT || y >= tileYCount * NODE_Y_COUNT) {
            TerrainType cached = terrainTypeOffGrid.get(terrainNodeIndex);
            if (cached == null) {
                cached = analyze(terrainNodeIndex);
                terrainTypeOffGrid.put(terrainNodeIndex, cached);
            }
            return cached;
        }
        if (terrainTypeTiles == null) {
            terrainTypeTiles = new byte[tileXCount * tileYCount][];
        }
        int tileX = x / NODE_X_COUNT;
        int tileY = y / NODE_Y_COUNT;
        int tile = tileX * tileYCount + tileY;
        byte[] types = terrainTypeTiles[tile];
        if (types == null) {
            types = new byte[NODE_X_COUNT * NODE_Y_COUNT];
            terrainTypeTiles[tile] = types;
        }
        int node = (y - tileY * NODE_Y_COUNT) * NODE_X_COUNT + (x - tileX * NODE_X_COUNT);
        byte cached = types[node];
        if (cached != 0) {
            return TERRAIN_TYPES[cached - 1];
        }
        TerrainType terrainType = analyze(terrainNodeIndex);
        types[node] = (byte) (terrainType.ordinal() + 1);
        return terrainType;
    }

    /**
     * The terrain type as a driving unit meets it: plants - terrain objects below
     * {@link ObstacleTerrainObject#PLANT_MAX_RADIUS} - are decoration it drives through, trees and rocks
     * block. Everything that plans or follows a way asks here, and {@link #getObstacles} leaves the same
     * plants out for ORCA. {@link #getTerrainType} stays the answer for a place to build or to stand on.
     * <p>
     * A node blocks if its centre lies in an object, and 77 % of the plants (0.4-0.85 m on 1 m nodes) lie
     * between the centres: A* led the way right through them, ORCA, which knows the exact circles since
     * 2026-11-03, stopped the unit in front of each. Local test 2026-12-15, a Viper from (747,346) to
     * (758,757): 50 s instead of 33 s, with four stops.
     */
    public TerrainType getDriveTerrainType(Index terrainNodeIndex) {
        if (terrainShapeManager == null || !isBlockedByTerrainObject(terrainNodeIndex) || isDriveBlockedByTerrainObject(terrainNodeIndex)) {
            return getTerrainType(terrainNodeIndex);
        }
        TerrainType ground = groundUnderPlants.get(terrainNodeIndex);
        if (ground == null) {
            ground = analyzeGround(terrainNodeIndex);
            groundUnderPlants.put(terrainNodeIndex, ground);
        }
        return ground;
    }

    public boolean isDriveTerrainTypeAllowed(TerrainType terrainType, Index nodeIndex) {
        return TerrainType.isAllowed(terrainType, getDriveTerrainType(nodeIndex));
    }

    /** {@link #isTerrainTypeAllowed(TerrainType, DecimalPosition, double)} for a driving unit. */
    public boolean isDriveTerrainTypeAllowed(TerrainType terrainType, DecimalPosition terrainPosition, double radius) {
        if (!terrainType.isAreaCheck()) {
            return isDriveTerrainTypeAllowed(terrainType, terrainPositionToNodeIndex(terrainPosition));
        }
        for (Index node : areaCheckNodes(terrainPosition, radius)) {
            if (!isDriveTerrainTypeAllowed(terrainType, node)) {
                return false;
            }
        }
        return true;
    }

    /**
     * Forgets every terrain type worked out so far. For a height map that arrived after the game
     * started: a type read from a stand-in height would otherwise stay wrong for the life of the
     * planet. The blocked-node masks stay - they come from the terrain objects, not the heights.
     */
    public void clearTerrainTypeCache() {
        terrainTypeTiles = null;
        terrainTypeOffGrid.clear();
        groundUnderPlants.clear();
    }

    private TerrainType analyze(Index terrainNodeIndex) {
        if (terrainShapeManager != null) {
            if (isBlockedByTerrainObject(terrainNodeIndex)) {
                return TerrainType.BLOCKED;
            }
        } else if (isBlockedByLocalNodeMask(terrainNodeIndex)) {
            return TerrainType.BLOCKED;
        }
        return analyzeGround(terrainNodeIndex);
    }

    /** The terrain type from the heights alone. */
    private TerrainType analyzeGround(Index terrainNodeIndex) {
        double blHeight = getHeightNodeAt(terrainNodeIndex);
        double brHeight = getHeightNodeAt(terrainNodeIndex.add(1, 0));
        double trHeight = getHeightNodeAt(terrainNodeIndex.add(1, 1));
        double tlHeight = getHeightNodeAt(terrainNodeIndex.add(0, 1));

        double avgHeight = (blHeight + brHeight + trHeight + tlHeight) / 4.0;
        if (avgHeight < WATER_LEVEL) {
            return TerrainType.WATER;
        }

        double maxHeight = CollectionUtils.getMax(blHeight, brHeight, trHeight, tlHeight);
        double minHeight = CollectionUtils.getMin(blHeight, brHeight, trHeight, tlHeight);
        if (Math.abs(maxHeight - minHeight) < WALL_HEIGHT_DIFF) {
            return TerrainType.LAND;
        } else {
            return TerrainType.BLOCKED;
        }
    }

    /**
     * The client's per-tile analyzer has no TerrainShapeManager and so knew nothing of terrain
     * objects: its placer showed green over a small plant or rock and the master refused the build
     * (PROD 18.-25.11.2026, 20 refused builds, every one on a node blocked by a terrain object). The
     * worker now sends each tile's blocked-node mask along (GameEngineWorker.getTerrainTile), and the
     * client's analyzer, which works in tile-local node indices, reads it here.
     */
    public void setLocalBlockedNodeMask(byte[] localBlockedNodeMask) {
        this.localBlockedNodeMask = localBlockedNodeMask;
    }

    private boolean isBlockedByLocalNodeMask(Index localNodeIndex) {
        if (localBlockedNodeMask == null || localBlockedNodeMask.length == 0) {
            return false;
        }
        int x = localNodeIndex.getX();
        int y = localNodeIndex.getY();
        if (x < 0 || y < 0 || x >= NODE_X_COUNT || y >= NODE_Y_COUNT) {
            return false;
        }
        int bit = y * NODE_X_COUNT + x;
        return (localBlockedNodeMask[bit >> 3] & (1 << (bit & 7))) != 0;
    }

    /**
     * The nodes of a tile blocked by its terrain objects, one bit per node (row-major), or an empty
     * array when none is. Cheap and cached - see buildBlockedNodeMask.
     */
    public byte[] getBlockedNodeMask(Index terrainTileIndex) {
        if (terrainShapeManager == null) {
            return NO_BLOCKED_NODES;
        }
        return getBlockedNodeMask(terrainTileIndex.getX(), terrainTileIndex.getY());
    }

    private boolean isBlockedByTerrainObject(Index terrainNodeIndex) {
        // Same truncating division as TerrainUtil.nodeIndexToTileIndex(), but without allocating
        // an Index - this runs once per analyzed node.
        int tileX = (int) (terrainNodeIndex.getX() / (double) NODE_X_COUNT);
        int tileY = (int) (terrainNodeIndex.getY() / (double) NODE_Y_COUNT);
        int localX = terrainNodeIndex.getX() - tileX * NODE_X_COUNT;
        int localY = terrainNodeIndex.getY() - tileY * NODE_Y_COUNT;
        if (localX < 0 || localY < 0 || localX >= NODE_X_COUNT || localY >= NODE_Y_COUNT) {
            // Only reachable for off-map (negative) node indices, where the truncating division
            // above maps to tile 0. Nothing sensible to report there.
            return false;
        }
        byte[] mask = getBlockedNodeMask(tileX, tileY);
        if (mask.length == 0) {
            return false;
        }
        int bit = localY * NODE_X_COUNT + localX;
        return (mask[bit >> 3] & (1 << (bit & 7))) != 0;
    }

    /** Only for nodes {@link #isBlockedByTerrainObject} says yes to, so the node is on the map. */
    private boolean isDriveBlockedByTerrainObject(Index terrainNodeIndex) {
        Index terrainTileIndex = nodeIndexToTileIndex(terrainNodeIndex);
        byte[] mask = driveBlockedNodeMasks.get(terrainTileIndex);
        if (mask == null) {
            mask = buildBlockedNodeMask(terrainTileIndex, false);
            driveBlockedNodeMasks.put(terrainTileIndex, mask);
        }
        if (mask.length == 0) {
            return false;
        }
        Index local = terrainNodeIndex.sub(tileIndexToNodeIndex(terrainTileIndex));
        int bit = local.getY() * NODE_X_COUNT + local.getX();
        return (mask[bit >> 3] & (1 << (bit & 7))) != 0;
    }

    private byte[] getBlockedNodeMask(int tileX, int tileY) {
        if (tileX == lastMaskTileX && tileY == lastMaskTileY) {
            return lastMask;
        }
        Index terrainTileIndex = new Index(tileX, tileY);
        byte[] mask = blockedNodeMasks.get(terrainTileIndex);
        if (mask == null) {
            mask = buildBlockedNodeMask(terrainTileIndex, true);
            blockedNodeMasks.put(terrainTileIndex, mask);
        }
        lastMaskTileX = tileX;
        lastMaskTileY = tileY;
        lastMask = mask;
        return mask;
    }

    /**
     * Stamps every blocking terrain object of the tile into a node bitmask. Cost is
     * O(objects * covered nodes) instead of the O(nodes * objects) a per-node scan pays, which is
     * what makes a whole-tile analysis affordable (see
     * {@link #generateTerrainTypeOrdinals(Index)}).
     *
     * Only objects registered on THIS tile are considered - identical to the previous per-node
     * scan. TerrainShapeManagerSetup files an object under the tile its centre falls into, so a
     * blocking circle reaching across a tile border does not block on the other side. That quirk
     * is shared with the pathing and deliberately left untouched here.
     */
    private byte[] buildBlockedNodeMask(Index terrainTileIndex, boolean plants) {
        TerrainShapeTile terrainShapeTile = terrainShapeManager.getTerrainShapeTile(terrainTileIndex);
        if (terrainShapeTile == null || terrainShapeTile.getNativeTerrainShapeObjectLists() == null) {
            return NO_BLOCKED_NODES;
        }
        Index nodeBase = tileIndexToNodeIndex(terrainTileIndex);
        byte[] mask = null;
        for (NativeTerrainShapeObjectList nativeTerrainShapeObjectList : terrainShapeTile.getNativeTerrainShapeObjectLists()) {
            double radius = terrainShapeManager.getTerrainTypeService().getTerrainObjectConfig(nativeTerrainShapeObjectList.terrainObjectConfigId).getRadius();
            if (radius <= 0.0 || (!plants && ObstacleTerrainObject.isPlant(radius))) {
                continue;
            }
            for (NativeTerrainShapeObjectPosition position : nativeTerrainShapeObjectList.terrainShapeObjectPositions) {
                // A node blocks if its CENTRE (nodeIndex + NODE_SIZE / 2) is closer than radius.
                double localCentreX = position.x - nodeBase.getX() - NODE_SIZE / 2.0;
                double localCentreY = position.y - nodeBase.getY() - NODE_SIZE / 2.0;
                int minX = Math.max(0, (int) Math.floor(localCentreX - radius));
                int maxX = Math.min(NODE_X_COUNT - 1, (int) Math.ceil(localCentreX + radius));
                int minY = Math.max(0, (int) Math.floor(localCentreY - radius));
                int maxY = Math.min(NODE_Y_COUNT - 1, (int) Math.ceil(localCentreY + radius));
                for (int localY = minY; localY <= maxY; localY++) {
                    double deltaY = localY - localCentreY;
                    for (int localX = minX; localX <= maxX; localX++) {
                        double deltaX = localX - localCentreX;
                        if (Math.sqrt(deltaX * deltaX + deltaY * deltaY) - radius < 0) {
                            if (mask == null) {
                                mask = new byte[(NODE_X_COUNT * NODE_Y_COUNT + 7) / 8];
                            }
                            int bit = localY * NODE_X_COUNT + localX;
                            mask[bit >> 3] |= (byte) (1 << (bit & 7));
                        }
                    }
                }
            }
        }
        return mask == null ? NO_BLOCKED_NODES : mask;
    }

    /**
     * Computes the {@link TerrainType} ordinals of a whole tile (row-major
     * NODE_Y_COUNT * NODE_X_COUNT).
     *
     * Calls {@link #analyze(Index)} rather than {@link #getTerrainType(Index)} on purpose: the
     * result is the same, and the editor overlay asking for a tile does not need to leave it in
     * {@link #terrainTypeTiles}, which serves the nodes the pathing walks.
     */
    public int[] generateTerrainTypeOrdinals(Index terrainTileIndex) {
        Index nodeBase = tileIndexToNodeIndex(terrainTileIndex);
        int[] ordinals = new int[NODE_X_COUNT * NODE_Y_COUNT];
        for (int localY = 0; localY < NODE_Y_COUNT; localY++) {
            for (int localX = 0; localX < NODE_X_COUNT; localX++) {
                ordinals[localY * NODE_X_COUNT + localX] = analyze(nodeBase.add(localX, localY)).ordinal();
            }
        }
        return ordinals;
    }

    public double getHeightNodeAt(Index terrainNodeIndex) {
        Double botSlopeHeight = null;
        Double botHeight = null;
        if (terrainShapeManager != null) {
            TerrainShapeTile terrainShapeTile = terrainShapeManager.getTerrainShapeTile(TerrainUtil.nodeIndexToTileIndex(terrainNodeIndex));
            if (terrainShapeTile != null && terrainShapeTile.getNativeBotGrounds() != null) {
                DecimalPosition position = TerrainUtil.nodeIndexToTerrainPosition(terrainNodeIndex);
                botSlopeHeight = findHeightInSlopeBoxes(terrainShapeTile, position);

                botHeight = Arrays.stream(terrainShapeTile.getNativeBotGrounds())
                        .filter(nativeBotGround ->
                                Arrays.stream(nativeBotGround.positions)
                                        .anyMatch(boxPosition -> Rectangle2D.generateRectangleFromMiddlePoint(NativeUtil.toDecimalPosition(boxPosition), BOT_BOX_LENGTH, BOT_BOX_LENGTH).containsExclusive(position))
                        )
                        .map(nativeBotGround -> nativeBotGround.height)
                        .findFirst()
                        .orElse(null);
            }
        }

        int uint16 = getUInt16GroundHeightAt(terrainNodeIndex);
        double height = uint16ToHeight(uint16);

        if (botSlopeHeight != null && botHeight != null) {
            return Math.max(height, Math.max(botSlopeHeight, botHeight));
        } else if (botSlopeHeight != null) {
            return Math.max(height, botSlopeHeight);
        } else if (botHeight != null) {
            return Math.max(height, botHeight);
        } else {
            return height;
        }


    }

    /**
     * Returns true if the node covering the given position is raised onto a flat bot-ground
     * (plateau) box. Mirrors the bot-ground branch of {@link #getHeightNodeAt(Index)} so callers can
     * predict whether something placed here will sit at the raised plateau height instead of the low
     * terrain height. Slope (ramp) boxes are intentionally excluded — only the flat top counts.
     */
    public boolean isBotGround(DecimalPosition position) {
        if (terrainShapeManager == null) {
            return false;
        }
        Index terrainNodeIndex = terrainPositionToNodeIndex(position);
        TerrainShapeTile terrainShapeTile = terrainShapeManager.getTerrainShapeTile(nodeIndexToTileIndex(terrainNodeIndex));
        if (terrainShapeTile == null || terrainShapeTile.getNativeBotGrounds() == null) {
            return false;
        }
        DecimalPosition nodePosition = nodeIndexToTerrainPosition(terrainNodeIndex);
        return Arrays.stream(terrainShapeTile.getNativeBotGrounds())
                .anyMatch(nativeBotGround -> Arrays.stream(nativeBotGround.positions)
                        .anyMatch(boxPosition -> Rectangle2D.generateRectangleFromMiddlePoint(NativeUtil.toDecimalPosition(boxPosition), BOT_BOX_LENGTH, BOT_BOX_LENGTH).containsExclusive(nodePosition)));
    }

    private int getUInt16GroundHeightAt(Index terrainNodeIndex) {
        if (terrainShapeManager == null) {
            // The client's tile: local node indices, and its height map brings the first row and column of the
            // next tiles along (161 x 161). Node 160 is that row - taken for node 0 of the next tile, it gave
            // the height of the opposite edge, and the last nodes of every tile were BLOCKED for the placer:
            // "Terrain not suitable here" on open ground, a strip every 160 m (2026-12-29).
            return heightMapAccess.getUInt16HeightAt(terrainNodeIndex.getY() * (NODE_X_COUNT + 1) + terrainNodeIndex.getX());
        }
        Index terrainTileIndex = nodeIndexToTileIndex(terrainNodeIndex);
        int startTileNodeIndex = TILE_NODE_SIZE * (terrainTileIndex.getY() * terrainShapeManager.getTileXCount() + terrainTileIndex.getX());
        Index offset = terrainNodeIndex.sub(terrainTileIndex.scale(NODE_X_COUNT, NODE_Y_COUNT));
        return heightMapAccess.getUInt16HeightAt(startTileNodeIndex + offset.getY() * NODE_X_COUNT + offset.getX());
    }

    public boolean isTerrainTypeAllowed(TerrainType terrainType, Index nodeIndex) {
        return TerrainType.isAllowed(terrainType, getTerrainType(nodeIndex));
    }

    public boolean isTerrainTypeAllowed(TerrainType terrainType, DecimalPosition terrainPosition, double radius) {
        if (terrainType == null) {
            throw new NullPointerException("PathingAccess.isTerrainTypeAllowed() terrainType==null");
        }
        if (terrainType.isAreaCheck()) {
            for (Index node : areaCheckNodes(terrainPosition, radius)) {
                if (!isTerrainTypeAllowed(terrainType, node)) {
                    return false;
                }
            }
            return true;
        } else {
            return isTerrainTypeAllowed(terrainType, terrainPositionToNodeIndex(terrainPosition));
        }
    }

    /**
     * The nodes a body of this radius at this position covers, for an area check: a circle rasterized
     * around the origin and laid on the node the position falls in. The client's placer
     * (TerrainUiService.isTerrainFree) asks the same nodes, so that what it shows as free is what the
     * master accepts - it used to lay the circle on the exact position and checked other ground.
     */
    public static List<Index> areaCheckNodes(DecimalPosition terrainPosition, double radius) {
        Index centerNode = terrainPositionToNodeIndex(terrainPosition);
        List<Index> rasterOffsets = GeometricUtil.rasterizeCircle(new Circle2D(DecimalPosition.NULL, radius), (int) TerrainUtil.NODE_SIZE);
        List<Index> nodes = new ArrayList<>(rasterOffsets.size());
        for (Index rasterOffset : rasterOffsets) {
            nodes.add(centerNode.add(rasterOffset));
        }
        return nodes;
    }

    /**
     * The trees and rocks whose circle comes closer to position than radius, for ORCA. Plants are left
     * out, as they are for A* - see {@link #getDriveTerrainType}.
     * <p>
     * This returned nothing for years (TODO), so ORCA kept units apart from each other only: a group
     * pushing through a wood shoved its units right into trees and rocks. The way point choice in
     * Path does see the trees - their nodes are blocked - and its yes/no answers flip for a unit
     * standing in one: server and client, never a millimetre apart in a crowd, took different way
     * points, and the sync put the client's units back 15-35 m every two seconds (local play test
     * 2026-11-03, six Vipers sent through the wood next to a Spire, [SyncSnap] crowded=true dest=0.0).
     * <p>
     * The radius of the object is the configured one, unscaled, like the blocked nodes. Unlike those,
     * a circle reaching over a tile border counts on the other side too.
     */
    public Set<Obstacle> getObstacles(DecimalPosition position, double radius) {
        List<List<ObstacleTerrainObject>> cells = getObstacleCells();
        if (cells.isEmpty()) {
            return Collections.emptySet();
        }
        int minX = clampObstacleCell((int) Math.floor((position.getX() - radius) / OBSTACLE_CELL_SIZE), obstacleCellXCount);
        int maxX = clampObstacleCell((int) Math.floor((position.getX() + radius) / OBSTACLE_CELL_SIZE), obstacleCellXCount);
        int minY = clampObstacleCell((int) Math.floor((position.getY() - radius) / OBSTACLE_CELL_SIZE), obstacleCellYCount);
        int maxY = clampObstacleCell((int) Math.floor((position.getY() + radius) / OBSTACLE_CELL_SIZE), obstacleCellYCount);
        // Ordered, not hashed: the same obstacles in the same order on the server (JVM) and in the worker (WASM)
        Set<Obstacle> obstacles = new LinkedHashSet<>();
        for (int y = minY; y <= maxY; y++) {
            for (int x = minX; x <= maxX; x++) {
                List<ObstacleTerrainObject> cell = cells.get(y * obstacleCellXCount + x);
                if (cell == null) {
                    continue;
                }
                for (ObstacleTerrainObject obstacle : cell) {
                    if (obstacle.getCircle().getDistance(position) < radius) {
                        obstacles.add(obstacle);
                    }
                }
            }
        }
        return obstacles;
    }

    private static int clampObstacleCell(int cell, int count) {
        return Math.max(0, Math.min(count - 1, cell));
    }

    private List<List<ObstacleTerrainObject>> getObstacleCells() {
        if (obstacleCells != null) {
            return obstacleCells;
        }
        if (terrainShapeManager == null || terrainShapeManager.getTileXCount() <= 0 || terrainShapeManager.getTileYCount() <= 0) {
            // Not loaded yet: nothing cached, asked again next time
            return Collections.emptyList();
        }
        int tileXCount = terrainShapeManager.getTileXCount();
        int tileYCount = terrainShapeManager.getTileYCount();
        obstacleCellXCount = (int) Math.ceil(tileXCount * NODE_X_COUNT * NODE_SIZE / OBSTACLE_CELL_SIZE);
        obstacleCellYCount = (int) Math.ceil(tileYCount * NODE_Y_COUNT * NODE_SIZE / OBSTACLE_CELL_SIZE);
        List<List<ObstacleTerrainObject>> cells = new ArrayList<>(Collections.nCopies(obstacleCellXCount * obstacleCellYCount, null));
        for (int tileX = 0; tileX < tileXCount; tileX++) {
            for (int tileY = 0; tileY < tileYCount; tileY++) {
                TerrainShapeTile terrainShapeTile = terrainShapeManager.getTerrainShapeTile(new Index(tileX, tileY));
                if (terrainShapeTile == null || terrainShapeTile.getNativeTerrainShapeObjectLists() == null) {
                    continue;
                }
                for (NativeTerrainShapeObjectList nativeTerrainShapeObjectList : terrainShapeTile.getNativeTerrainShapeObjectLists()) {
                    double objectRadius = terrainShapeManager.getTerrainTypeService().getTerrainObjectConfig(nativeTerrainShapeObjectList.terrainObjectConfigId).getRadius();
                    if (objectRadius <= 0.0 || ObstacleTerrainObject.isPlant(objectRadius)) {
                        continue;
                    }
                    for (NativeTerrainShapeObjectPosition objectPosition : nativeTerrainShapeObjectList.terrainShapeObjectPositions) {
                        ObstacleTerrainObject obstacle = new ObstacleTerrainObject(new Circle2D(new DecimalPosition(objectPosition.x, objectPosition.y), objectRadius));
                        int minX = clampObstacleCell((int) Math.floor((objectPosition.x - objectRadius) / OBSTACLE_CELL_SIZE), obstacleCellXCount);
                        int maxX = clampObstacleCell((int) Math.floor((objectPosition.x + objectRadius) / OBSTACLE_CELL_SIZE), obstacleCellXCount);
                        int minY = clampObstacleCell((int) Math.floor((objectPosition.y - objectRadius) / OBSTACLE_CELL_SIZE), obstacleCellYCount);
                        int maxY = clampObstacleCell((int) Math.floor((objectPosition.y + objectRadius) / OBSTACLE_CELL_SIZE), obstacleCellYCount);
                        for (int y = minY; y <= maxY; y++) {
                            for (int x = minX; x <= maxX; x++) {
                                int index = y * obstacleCellXCount + x;
                                List<ObstacleTerrainObject> cell = cells.get(index);
                                if (cell == null) {
                                    cell = new ArrayList<>();
                                    cells.set(index, cell);
                                }
                                cell.add(obstacle);
                            }
                        }
                    }
                }
            }
        }
        obstacleCells = cells;
        return cells;
    }

    /** Whether a unit can drive straight to the target, see {@link #getDriveTerrainType}. */
    public boolean isInSight(DecimalPosition start, double radius, DecimalPosition target, TerrainType terrainType) {
        if (start.equals(target)) {
            return true;
        }
        double angel = start.getAngle(target);
        double angel1 = MathHelper.normaliseAngle(angel - MathHelper.QUARTER_RADIANT);
        double angel2 = MathHelper.normaliseAngle(angel + MathHelper.QUARTER_RADIANT);

        Line line = new Line(start, target);
        Line line1 = new Line(start.getPointWithDistance(angel1, radius), target.getPointWithDistance(angel1, radius));
        Line line2 = new Line(start.getPointWithDistance(angel2, radius), target.getPointWithDistance(angel2, radius));

        return !terrainShapeManager.isSightBlocked(line, terrainType) && !terrainShapeManager.isSightBlocked(line1, terrainType) && !terrainShapeManager.isSightBlocked(line2, terrainType);
    }

    public PathingNodeWrapper getPathingNodeWrapper(Index nodeIndex) {
        return new PathingNodeWrapper(nodeIndex, getDriveTerrainType(nodeIndex), this);
    }

    public PathingNodeWrapper getPathingNodeWrapper(DecimalPosition terrainPosition) {
        Index nodeIndex = TerrainUtil.terrainPositionToNodeIndex(terrainPosition);
        return getPathingNodeWrapper(nodeIndex);
    }

    public boolean isNodeInBoundary(Index nodeIndex) {
        if (nodeIndex.getX() < 0 || nodeIndex.getY() < 0) {
            return false;
        }
        int xBoundary = terrainShapeManager.getTileXCount() * NODE_X_COUNT;
        int yBoundary = terrainShapeManager.getTileYCount() * NODE_Y_COUNT;
        return nodeIndex.getX() < xBoundary && nodeIndex.getY() < yBoundary;
    }

    public TerrainShapeManager getTerrainShapeManager() {
        return terrainShapeManager;
    }
}
