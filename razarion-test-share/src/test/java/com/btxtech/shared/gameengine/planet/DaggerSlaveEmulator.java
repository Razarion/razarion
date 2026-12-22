package com.btxtech.shared.gameengine.planet;

import com.btxtech.shared.SimpleTestEnvironment;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.gameengine.datatypes.GameEngineMode;
import com.btxtech.shared.gameengine.datatypes.PlayerBase;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.packets.SyncItemDeletedInfo;
import com.btxtech.shared.gameengine.datatypes.packets.TickInfo;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.model.SyncBoxItem;
import com.btxtech.shared.gameengine.planet.model.SyncItem;
import com.btxtech.shared.gameengine.planet.model.SyncResourceItem;

import java.util.PriorityQueue;

/**
 * Created by Beat
 * on 23.08.2017.
 */
public class DaggerSlaveEmulator extends AbstractDaggerIntegrationTest {
    private TestClientWebSocket testClientWebSocket;
    private DaggerMasterBaseTest weldMasterBaseTest;
    /** Tick infos on their way to a slave with a late connection, see {@link #delayTickInfos}. */
    private java.util.List<TickInfo> tickInfosOnTheWay;
    /** Non-null: tick infos go here instead of straight into the slave, see testframework.LinkedGame. */
    private java.util.function.Consumer<TickInfo> tickInfoSink;

    public void connectToMaster(UserContext userContext, DaggerMasterBaseTest weldMasterBaseTest) {
        connectToMaster(userContext, weldMasterBaseTest, terrain -> {
        });
    }

    /**
     * @param terrainSetup gives the slave the terrain the master has beyond the height map, terrain
     *                     objects for instance - the browser worker gets them from the server too
     */
    public void connectToMaster(UserContext userContext, DaggerMasterBaseTest weldMasterBaseTest, java.util.function.Consumer<com.btxtech.shared.mock.TestNativeTerrainShapeAccess> terrainSetup) {
        this.weldMasterBaseTest = weldMasterBaseTest;
        setupEnvironment(weldMasterBaseTest.getStaticGameConfig(), weldMasterBaseTest.getPlanetConfig());
        terrainSetup.accept(getTestNativeTerrainShapeAccess());
        getPlanetService().initialise(getPlanetConfig(), GameEngineMode.SLAVE, null, null, () -> {
            getPlanetService().start();
        }, null);

        testClientWebSocket = new TestClientWebSocket();
        weldMasterBaseTest.getTestGameLogicListener().getTestWebSocket().add(testClientWebSocket);
        weldMasterBaseTest.getTestShareDagger().testSyncService().getTestWebSocket().add(testClientWebSocket);
        getPlanetService().initialSlaveSyncItemInfo(weldMasterBaseTest.getPlanetService().generateSlaveSyncItemInfo(userContext.getUserId()));
    }

    /**
     * What the client does when its game socket comes back: the server sends the full snapshot
     * again on every {@code afterConnectionEstablished}, and the client applies it to a world it
     * already has. Nothing else about the slave is reset - that is precisely the situation this
     * reproduces.
     */
    public void reconnectToMaster(UserContext userContext) {
        getPlanetService().initialSlaveSyncItemInfo(
                weldMasterBaseTest.getPlanetService().generateSlaveSyncItemInfo(userContext.getUserId()));
    }

    public void disconnectFromMaster() {
        weldMasterBaseTest.getTestGameLogicListener().getTestWebSocket().remove(testClientWebSocket);
        weldMasterBaseTest.getTestShareDagger().testSyncService().getTestWebSocket().remove(testClientWebSocket);
    }

    /** From now on tick infos wait until {@link #deliverTickInfos}: a connection that is late. */
    public void delayTickInfos() {
        tickInfosOnTheWay = new java.util.ArrayList<>();
    }

    /** Hands over what the server sent up to this tick, in order. */
    public void deliverTickInfos(double upToServerTick) {
        while (!tickInfosOnTheWay.isEmpty() && tickInfosOnTheWay.get(0).getTickCount() <= upToServerTick) {
            getBaseItemService().onTickInfo(getPlanetService().getTickCount(), tickInfosOnTheWay.remove(0));
        }
    }

    /** From now on the master's tick infos go to this sink, not to the slave. */
    public void setTickInfoSink(java.util.function.Consumer<TickInfo> tickInfoSink) {
        this.tickInfoSink = tickInfoSink;
    }

    /** The slave's own: a command given here goes to the server only, as in the browser. */
    public CommandService getCommandService() {
        return getTestShareDagger().commandService();
    }

    public boolean hasPendingReceivedTickInfos() {
        return !((PriorityQueue<?>) SimpleTestEnvironment.readField("pendingReceivedTickInfos", getBaseItemService())).isEmpty();
    }

    private class TestClientWebSocket extends TestWebSocket {
        @Override
        public void onSyncBoxCreated(SyncBoxItem syncBoxItem) {
            // System.out.println("--- onSyncBoxCreated");
            getBoxService().onSlaveSyncBoxItemChanged(syncBoxItem.getSyncInfo());
        }

        @Override
        public void onBaseCreated(PlayerBaseFull playerBase) {
            // System.out.println("--- onBaseCreated");
            getBaseItemService().createBaseSlave(playerBase.getPlayerBaseInfo());
        }

        @Override
        public void onBaseDeleted(PlayerBase playerBase) {
            // System.out.println("--- onBaseDeleted");
            getBaseItemService().deleteBaseSlave(playerBase.getBaseId());
        }

        @Override
        public void onSyncItemRemoved(SyncItem serverSyncItem, boolean explode) {
            // System.out.println("--- onSyncItemRemoved");
            SyncItem syncItem = getSyncItemContainerService().getSyncItem(serverSyncItem.getId());
            if (syncItem instanceof SyncBaseItem) {
                getBaseItemService().onSlaveSyncBaseItemDeleted((SyncBaseItem) syncItem, new SyncItemDeletedInfo().setExplode(explode));
            } else if (syncItem instanceof SyncResourceItem) {
                getResourceService().removeSyncResourceItem((SyncResourceItem) syncItem);
            } else if (syncItem instanceof SyncBoxItem) {
                getBoxService().removeSyncBoxSlave((SyncBoxItem) syncItem);
            } else {
                throw new IllegalArgumentException("GameEngineWorker.onServerSyncItemDeleted(): unknown type: " + syncItem);
            }
        }

        @Override
        public void onTickInfo(TickInfo tickInfo) {
            if (tickInfoSink != null) {
                tickInfoSink.accept(tickInfo);
                return;
            }
            if (tickInfosOnTheWay != null) {
                tickInfosOnTheWay.add(tickInfo);
                return;
            }
            getBaseItemService().onTickInfo(getPlanetService().getTickCount(), tickInfo);
        }
    }

}
