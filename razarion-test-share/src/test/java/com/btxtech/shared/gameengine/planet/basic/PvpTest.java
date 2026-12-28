package com.btxtech.shared.gameengine.planet.basic;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.dto.FallbackConfig;
import com.btxtech.shared.gameengine.datatypes.Character;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.config.PlaceConfig;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import org.junit.Assert;
import org.junit.Test;

/**
 * The PvP switch of a planet (PlanetConfig#isPvp, docs/game-design/planet-split.md): on a PvE
 * planet only bots are enemies, on a PvP planet the players are enemies of each other too.
 */
public class PvpTest extends BaseBasicTest {

    @Test
    public void characterMatrix() {
        for (boolean pvp : new boolean[]{false, true}) {
            Assert.assertEquals(pvp, Character.HUMAN.isEnemy(Character.HUMAN, pvp));
            Assert.assertTrue(Character.HUMAN.isEnemy(Character.BOT, pvp));
            Assert.assertTrue(Character.BOT.isEnemy(Character.HUMAN, pvp));
            Assert.assertFalse(Character.BOT.isEnemy(Character.BOT, pvp));
            Assert.assertTrue(Character.BOT.isEnemy(Character.BOT_NCP, pvp));
            Assert.assertTrue(Character.BOT_NCP.isEnemy(Character.BOT, pvp));
            Assert.assertFalse(Character.BOT_NCP.isEnemy(Character.HUMAN, pvp));
            Assert.assertFalse(Character.HUMAN.isEnemy(Character.BOT_NCP, pvp));
            Assert.assertFalse(Character.BOT_NCP.isEnemy(Character.BOT_NCP, pvp));
        }
    }

    @Test
    public void pvePlayersAreNoEnemies() {
        setupPlanet(false);
        TwoPlayers twoPlayers = setupTwoPlayers();

        Assert.assertFalse(twoPlayers.attacker.isEnemy(twoPlayers.target));
        Assert.assertFalse(twoPlayers.target.isEnemy(twoPlayers.attacker));
        Assert.assertTrue(getSyncItemContainerService().findEnemyBaseItemWithPlace(null, twoPlayers.attacker.getBase(), allPlanet()).isEmpty());
        Assert.assertTrue(getSyncItemContainerService().findEnemyBaseItemWithPlace(null, twoPlayers.target.getBase(), allPlanet()).isEmpty());
    }

    @Test
    public void pvpPlayersAreEnemies() {
        setupPlanet(true);
        TwoPlayers twoPlayers = setupTwoPlayers();

        Assert.assertTrue(twoPlayers.attacker.isEnemy(twoPlayers.target));
        Assert.assertTrue(twoPlayers.target.isEnemy(twoPlayers.attacker));
        Assert.assertFalse(getSyncItemContainerService().findEnemyBaseItemWithPlace(null, twoPlayers.attacker.getBase(), allPlanet()).isEmpty());
        // The own base is never an enemy
        Assert.assertFalse(twoPlayers.attacker.isEnemy(twoPlayers.attacker.getBase()));

        // The attacker destroys the other player's builder
        assertSyncItemCount(4, 0, 0);
        getCommandService().attack(twoPlayers.attacker, twoPlayers.target, true);
        tickPlanetServiceBaseServiceActive();
        assertSyncItemCount(3, 0, 0);
    }

    @Test
    public void botsStayEnemiesOnPvp() {
        setupPlanet(true);
        SyncBaseItem botItem = setupBot("Kenny", FallbackConfig.HARVESTER_ITEM_TYPE_ID, new DecimalPosition(230, 90), 1);
        TwoPlayers twoPlayers = setupTwoPlayers();

        Assert.assertTrue(twoPlayers.attacker.isEnemy(botItem));
        Assert.assertTrue(botItem.isEnemy(twoPlayers.target));
    }

    private void setupPlanet(boolean pvp) {
        setupMasterEnvironment(FallbackConfig.setupStaticGameConfig(), FallbackConfig.setupPlanetConfig().pvp(pvp));
    }

    /**
     * Player 1: builder, factory and an attacker. Player 2: a builder.
     */
    private TwoPlayers setupTwoPlayers() {
        UserContext userContext1 = createLevel1UserContext("00001");
        PlayerBaseFull playerBase1 = createHumanBaseWithBaseItem(new DecimalPosition(167, 136), userContext1);
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem builder = findSyncBaseItem(playerBase1, FallbackConfig.BUILDER_ITEM_TYPE_ID);
        getCommandService().build(builder, new DecimalPosition(104, 144), getBaseItemType(FallbackConfig.FACTORY_ITEM_TYPE_ID));
        tickPlanetServiceBaseServiceActive();
        SyncBaseItem factory = findSyncBaseItem(playerBase1, FallbackConfig.FACTORY_ITEM_TYPE_ID);
        getCommandService().fabricate(factory, getBaseItemType(FallbackConfig.ATTACKER_ITEM_TYPE_ID));
        tickPlanetServiceBaseServiceActive();

        UserContext userContext2 = createLevel1UserContext("00002");
        PlayerBaseFull playerBase2 = createHumanBaseWithBaseItem(new DecimalPosition(230, 90), userContext2);
        tickPlanetServiceBaseServiceActive();

        TwoPlayers twoPlayers = new TwoPlayers();
        twoPlayers.attacker = findSyncBaseItem(playerBase1, FallbackConfig.ATTACKER_ITEM_TYPE_ID);
        twoPlayers.target = findSyncBaseItem(playerBase2, FallbackConfig.BUILDER_ITEM_TYPE_ID);
        return twoPlayers;
    }

    private PlaceConfig allPlanet() {
        return new PlaceConfig().position(new DecimalPosition(0, 0)).radius(100000.0);
    }

    private static class TwoPlayers {
        SyncBaseItem attacker;
        SyncBaseItem target;
    }
}
