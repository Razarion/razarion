package com.btxtech.shared.gameengine.planet.terrain.container;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Index;
import com.btxtech.shared.dto.TerrainObjectConfig;
import com.btxtech.shared.dto.TerrainObjectPosition;
import com.btxtech.shared.gameengine.planet.gui.userobject.MouseMoveCallback;
import com.btxtech.shared.gameengine.planet.gui.userobject.PositionMarker;
import com.btxtech.shared.gameengine.planet.pathing.AStarContext;
import com.btxtech.shared.gameengine.planet.terrain.DaggerTerrainServiceTestBase;
import javafx.scene.paint.Color;
import org.junit.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/**
 * Created by Beat
 * on 12.07.2017.
 */
public class ProvideSouthSuccessors extends DaggerTerrainServiceTestBase {

    private void setup() {
        List<TerrainObjectConfig> terrainObjectConfigs = new ArrayList<>();
        terrainObjectConfigs.add(new TerrainObjectConfig().id(1).radius(1));
        terrainObjectConfigs.add(new TerrainObjectConfig().id(2).radius(10));
        terrainObjectConfigs.add(new TerrainObjectConfig().id(3).radius(20));

        List<TerrainObjectPosition> terrainObjectPositions = Arrays.asList(
                new TerrainObjectPosition().terrainObjectConfigId(3).position(new DecimalPosition(50, 51)),
                new TerrainObjectPosition().terrainObjectConfigId(3).position(new DecimalPosition(70, 82))
        );

        setupTerrainTypeService(null, terrainObjectConfigs, null, terrainObjectPositions, null, null);
    }

    /**
     * Open land: the one node south. The sub nodes this test expected (depth 2 round two terrain objects)
     * are gone from the terrain shape; nodes are 1 m (2026-12-23 test map).
     */
    @Test
    public void testProvideSouthSuccessors() {
        setup();

        PathingNodeWrapper pathingNodeWrapper = getTerrainService().getTerrainAnalyzer().getPathingNodeWrapper(new DecimalPosition(100.5, 86.5));
        NodeHandlerHelper nodeHandlerHelper = new NodeHandlerHelper();
        nodeHandlerHelper.addExpectedNode(new Index(100, 85));
        pathingNodeWrapper.provideSouthSuccessors(new AStarContext(TerrainType.LAND), nodeHandlerHelper::addActual);

        nodeHandlerHelper.doAssert();
    }

    /** North of the blocked ring around (160, 42): nothing south for a land unit. */
    @Test
    public void noSouthSuccessorIntoBlocked() {
        setup();

        Index blocked = findBlockedBelowLand(160);
        PathingNodeWrapper pathingNodeWrapper = getTerrainService().getTerrainAnalyzer().getPathingNodeWrapper(new DecimalPosition(blocked.getX() + 0.5, blocked.getY() + 1.5));
        NodeHandlerHelper nodeHandlerHelper = new NodeHandlerHelper();
        pathingNodeWrapper.provideSouthSuccessors(new AStarContext(TerrainType.LAND), nodeHandlerHelper::addActual);

        nodeHandlerHelper.doAssert();
    }

    /** Walking south from y 90 at x: the first BLOCKED node whose northern neighbour is LAND. */
    private Index findBlockedBelowLand(int x) {
        TerrainAnalyzer terrainAnalyzer = getTerrainService().getTerrainAnalyzer();
        for (int y = 90; y > 0; y--) {
            if (terrainAnalyzer.getDriveTerrainType(new Index(x, y)) == TerrainType.BLOCKED && terrainAnalyzer.getDriveTerrainType(new Index(x, y + 1)) == TerrainType.LAND) {
                return new Index(x, y);
            }
        }
        throw new AssertionError("no blocked node south of y 90 at x " + x);
    }

    // @Test
    public void display() {
        setup();

        showDisplay(new MouseMoveCallback().setCallback(position -> {
            // System.out.println("-----------------------------------------------");
            PathingNodeWrapper movePathingNodeWrapper = getTerrainService().getTerrainAnalyzer().getPathingNodeWrapper(position);
            PositionMarker positionMarker = new PositionMarker();
            displayPathingNodeWrapper(movePathingNodeWrapper, positionMarker, Color.GRAY);
            calculateSubSuccessors(movePathingNodeWrapper, positionMarker);
            return new Object[]{positionMarker};
        }));
    }

    private void calculateSubSuccessors(PathingNodeWrapper pathingNodeWrapper, PositionMarker positionMarker) {
        pathingNodeWrapper.provideEastSuccessors(new AStarContext(TerrainType.LAND), pathingNodeWrapperSuccessor -> {
            displayPathingNodeWrapper(pathingNodeWrapperSuccessor, positionMarker, Color.BLUE);
        });
    }

    private void displayPathingNodeWrapper(PathingNodeWrapper pathingNodeWrapper, PositionMarker positionMarker, Color color) {
//        if (pathingNodeWrapper.getNodeIndex() != null) {
//            Rectangle2D currentNode = TerrainUtil.toAbsoluteNodeRectangle(pathingNodeWrapper.getNodeIndex());
//            positionMarker.addRectangle2D(currentNode, color);
//        } else if (pathingNodeWrapper.getSubNodePosition() != null) {
//            double length = TerrainUtil.calculateSubNodeLength(pathingNodeWrapper.getTerrainShapeSubNode().getDepth());
//            positionMarker.addRectangle2D(new Rectangle2D(pathingNodeWrapper.getSubNodePosition().getX(), pathingNodeWrapper.getSubNodePosition().getY(), length, length), color);
//        }
    }
}