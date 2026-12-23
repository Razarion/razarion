package com.btxtech.shared.gameengine.planet.testframework;

import com.btxtech.shared.gameengine.datatypes.command.BaseCommand;
import com.btxtech.shared.gameengine.datatypes.packets.TickInfo;
import com.btxtech.shared.gameengine.planet.AbstractDaggerIntegrationTest;
import com.btxtech.shared.gameengine.planet.DaggerSlaveEmulator;
import com.btxtech.shared.gameengine.planet.PlanetService;
import com.btxtech.shared.gameengine.planet.TestClientConnection;
import com.btxtech.shared.system.ConnectionMarshaller;
import com.btxtech.shared.gameengine.planet.connection.GameConnectionPacket;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.gameengine.planet.model.SyncPhysicalMovable;

import java.util.PriorityQueue;
import java.util.function.BooleanSupplier;

/**
 * A server and one browser on a shared clock, with a network between them and a worker that does
 * not get every tick - the conditions the stutter of PROD comes from, which the emulator in lock
 * step (master tick, slave tick, tick info handed over at once) could not show.
 * <ul>
 * <li>The master ticks every 100 ms.</li>
 * <li>The worker's timer fires 50 ms later in each 100 ms; {@link WorkerTickProfile} says whether
 * the browser served it.</li>
 * <li>Tick infos travel as text, {@link NetworkProfile} late, and are handled by the client's own
 * connection code ({@link TestClientConnection}): catch-up, queueing ahead of the worker, late
 * application with prediction.</li>
 * <li>A command given to the slave ({@link #slaveCommands()}) goes to the server, as in the browser:
 * the slave does not run it, it waits for the tick info.</li>
 * </ul>
 * {@link #getReport()} counts what the player sees, see {@link SyncReport}.
 */
public class LinkedGame {
    private static final long TICK_MILLIS = PlanetService.TICK_TIME_MILLI_SECONDS;
    private static final long WORKER_PHASE_MILLIS = TICK_MILLIS / 2;
    private final AbstractDaggerIntegrationTest master;
    private final DaggerSlaveEmulator slave;
    private final TestClientConnection connection;
    private final PriorityQueue<Message> toSlave = new PriorityQueue<>();
    private final PriorityQueue<Message> toMaster = new PriorityQueue<>();
    private NetworkProfile down = NetworkProfile.instant();
    private NetworkProfile up = NetworkProfile.instant();
    private WorkerTickProfile worker = WorkerTickProfile.regular();
    private SyncReport report = new SyncReport();
    private long now;
    private long sequence;
    private long frozenUntil = -1;

    private record Message(long arrival, long sequence, Runnable delivery) implements Comparable<Message> {
        @Override
        public int compareTo(Message other) {
            int byTime = Long.compare(arrival, other.arrival);
            return byTime != 0 ? byTime : Long.compare(sequence, other.sequence);
        }
    }

    /** The slave must be connected to this master already ({@link DaggerSlaveEmulator#connectToMaster}). */
    public LinkedGame(AbstractDaggerIntegrationTest master, DaggerSlaveEmulator slave) {
        this.master = master;
        this.slave = slave;
        connection = new TestClientConnection(slave);
        slave.setTickInfoSink(this::sendTickInfo);
        slave.getTestGameLogicListener().setSlaveCommandSink(this::sendCommand);
        // The slave got the world without a network (connectToMaster); the connection does this after it
        slave.getPlanetService().startBehindServer();
    }

    public LinkedGame network(NetworkProfile down, NetworkProfile up) {
        this.down = down;
        this.up = up;
        return this;
    }

    public LinkedGame worker(WorkerTickProfile worker) {
        this.worker = worker;
        return this;
    }

    /** The player's commands: given here they take the browser's way to the server. */
    public com.btxtech.shared.gameengine.planet.CommandService slaveCommands() {
        return slave.getCommandService();
    }

    /** The browser's world: what the player sees and clicks. */
    public DaggerSlaveEmulator getSlave() {
        return slave;
    }

    /**
     * The browser does nothing for this long - a busy main thread, a tab in the background: the worker
     * runs no tick and handles no message; what the server sent meanwhile arrives at once afterwards.
     */
    public void freezeWorker(long millis) {
        frozenUntil = now + millis;
    }

    /**
     * A phone too slow to run the missing ticks: below 0 no catch-up runs a tick, every one jumps
     * (AbstractServerGameConnection#catchUpWithServerTick, the case its 100 ms budget runs out).
     */
    public LinkedGame fastForwardBudget(long millis) {
        connection.setFastForwardMillis(millis);
        return this;
    }

    /** Starts counting afresh, e.g. after the units have been built. */
    public void resetReport() {
        report = new SyncReport();
    }

    public SyncReport getReport() {
        return report;
    }

    public long getNow() {
        return now;
    }

    public void runMillis(long millis) {
        long end = now + millis;
        while (now < end) {
            step();
        }
    }

    /** @return true when the condition came true within maxMillis */
    public boolean runUntil(BooleanSupplier condition, long maxMillis) {
        long end = now + maxMillis;
        while (now < end) {
            step();
            if (now % TICK_MILLIS == 0 && condition.getAsBoolean()) {
                return true;
            }
        }
        return condition.getAsBoolean();
    }

    private void step() {
        now++;
        report.setNow(now);
        deliver(toMaster);
        if (now % TICK_MILLIS == 0) {
            master.tickPlanetService();
            measureMaster();
        }
        if (now < frozenUntil) {
            if (now % TICK_MILLIS == WORKER_PHASE_MILLIS) {
                report.onSlot(false);
            }
            return;
        }
        long ticksBefore = slave.getPlanetService().getTickCount();
        deliver(toSlave);
        if (slave.getPlanetService().getTickCount() > ticksBefore + 1) {
            report.onCatchUp();
        }
        if (now % TICK_MILLIS == WORKER_PHASE_MILLIS) {
            boolean runs = worker.runs(now / TICK_MILLIS);
            report.onSlot(runs);
            if (runs) {
                slave.tickPlanetService();
                measureSlave();
            }
        }
    }

    private void deliver(PriorityQueue<Message> queue) {
        while (!queue.isEmpty() && queue.peek().arrival() <= now) {
            queue.poll().delivery().run();
        }
    }

    private void sendTickInfo(TickInfo tickInfo) {
        String text = TestClientConnection.marshall(GameConnectionPacket.TICK_INFO, tickInfo);
        toSlave.add(new Message(down.arrival(now), sequence++, () -> connection.onMessageText(text)));
    }

    private void sendCommand(BaseCommand baseCommand) {
        GameConnectionPacket packet = baseCommand.connectionPackage();
        String text = TestClientConnection.marshall(packet, baseCommand);
        toMaster.add(new Message(up.arrival(now), sequence++, () -> {
            // What ClientGameConnection does with it
            try {
                BaseCommand received = (BaseCommand) TestClientConnection.readPayload(ConnectionMarshaller.deMarshallPayload(text), packet);
                master.getTestShareDagger().commandService().executeCommand(received);
            } catch (Exception e) {
                throw new RuntimeException(e);
            }
        }));
    }

    private void measureMaster() {
        boolean sameTick = slave.getPlanetService().getTickCount() == master.getPlanetService().getTickCount();
        master.getSyncItemContainerService().iterateOverBaseItems(true, false, null, masterItem -> {
            if (masterItem.isContainedIn()) {
                report.onMasterContained(masterItem.getId());
                return null;
            }
            if (!(masterItem.getAbstractSyncPhysical() instanceof SyncPhysicalMovable movable) || movable.getPosition() == null) {
                return null;
            }
            SyncBaseItem slaveItem = sameTick ? slave.getSyncItemContainerService().getSyncBaseItem(masterItem.getId()) : null;
            report.onMasterTick(masterItem.getId(), movable.getPosition(), movable.getMaxSpeed(),
                    movable.getVelocity() != null ? movable.getVelocity().magnitude() : 0,
                    slaveItem != null && !slaveItem.isContainedIn() ? slaveItem.getAbstractSyncPhysical().getPosition() : null);
            return null;
        });
    }

    private long lastSlaveTick = -1;

    private void measureSlave() {
        long slaveTick = slave.getPlanetService().getTickCount();
        long ticksAdvanced = lastSlaveTick < 0 ? 1 : slaveTick - lastSlaveTick;
        lastSlaveTick = slaveTick;
        slave.getSyncItemContainerService().iterateOverBaseItems(true, false, null, slaveItem -> {
            if (slaveItem.isContainedIn()) {
                report.onSlaveContained(slaveItem.getId());
                return null;
            }
            if (!(slaveItem.getAbstractSyncPhysical() instanceof SyncPhysicalMovable movable) || movable.getPosition() == null) {
                return null;
            }
            report.onSlaveTick(slaveItem.getId(), movable.getPosition(), movable.getMaxSpeed(), ticksAdvanced);
            return null;
        });
    }
}
