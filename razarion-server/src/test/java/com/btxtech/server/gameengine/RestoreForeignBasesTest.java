package com.btxtech.server.gameengine;

import com.btxtech.shared.gameengine.datatypes.BackupPlanetInfo;
import com.btxtech.shared.gameengine.datatypes.packets.PlayerBaseInfo;
import com.btxtech.shared.gameengine.datatypes.packets.SyncBaseItemInfo;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * The day the old big planet becomes planet 2, its backup still holds the bases of the L1-L11
 * players. Planet 2's server leaves them out; bots and its own players come back as before.
 */
class RestoreForeignBasesTest {
    private static PlayerBaseInfo base(int baseId, String userId) {
        PlayerBaseInfo base = new PlayerBaseInfo();
        base.setBaseId(baseId);
        base.setUserId(userId);
        return base;
    }

    private static SyncBaseItemInfo item(int id, int baseId) {
        SyncBaseItemInfo item = new SyncBaseItemInfo();
        item.setId(id);
        item.setBaseId(baseId);
        return item;
    }

    @Test
    void basesOfPlayersOfTheOtherPlanetAreLeftOutWithTheirUnits() {
        BackupPlanetInfo info = new BackupPlanetInfo();
        info.setPlayerBaseInfos(new ArrayList<>(List.of(base(1, "veteran"), base(2, "newcomer"), base(3, null))));
        info.setSyncBaseItemInfos(new ArrayList<>(List.of(item(10, 1), item(20, 2), item(21, 2), item(30, 3))));

        int dropped = ServerGameEngineControl.dropBasesOf(info, "newcomer"::equals);

        assertEquals(1, dropped);
        assertEquals(List.of(1, 3), info.getPlayerBaseInfos().stream().map(PlayerBaseInfo::getBaseId).toList());
        assertEquals(List.of(10, 30), info.getSyncBaseItemInfos().stream().map(SyncBaseItemInfo::getId).toList());
    }
}
