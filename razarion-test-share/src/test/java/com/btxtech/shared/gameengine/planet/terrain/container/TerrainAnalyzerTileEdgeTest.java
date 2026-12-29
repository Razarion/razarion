package com.btxtech.shared.gameengine.planet.terrain.container;

import com.btxtech.shared.datatypes.Index;
import com.btxtech.shared.gameengine.planet.terrain.TerrainUtil;
import org.junit.Test;

import static org.junit.Assert.assertEquals;

/**
 * The client's analyzer of one tile, whose height map has 161 x 161 values: the first row and column of the next
 * tiles belong to it, the last nodes of the tile are judged with them.
 */
public class TerrainAnalyzerTileEdgeTest {
    private static final int SIDE = TerrainUtil.NODE_X_COUNT + 1;

    private interface Heights {
        double at(int x, int y);
    }

    private static TerrainAnalyzer tile(Heights heights) {
        return new TerrainAnalyzer(i -> TerrainUtil.heightToUnit16(heights.at(i % SIDE, i / SIDE)), null);
    }

    @Test
    public void lastNodesOfATileAreLandOnAGentleSlope() {
        // 8 m between the two edges, 5 cm per node: opposite edges must not be compared
        TerrainAnalyzer analyzer = tile((x, y) -> 1 + 0.025 * x + 0.025 * y);
        for (int i = 0; i < TerrainUtil.NODE_X_COUNT; i++) {
            assertEquals("north edge " + i, TerrainType.LAND, analyzer.getTerrainType(new Index(i, 159)));
            assertEquals("east edge " + i, TerrainType.LAND, analyzer.getTerrainType(new Index(159, i)));
        }
    }

    @Test
    public void aWallRightAtTheEdgeBlocks() {
        TerrainAnalyzer analyzer = tile((x, y) -> y == 160 ? 10 : 1);
        assertEquals(TerrainType.BLOCKED, analyzer.getTerrainType(new Index(80, 159)));
        assertEquals(TerrainType.LAND, analyzer.getTerrainType(new Index(80, 158)));
    }
}
