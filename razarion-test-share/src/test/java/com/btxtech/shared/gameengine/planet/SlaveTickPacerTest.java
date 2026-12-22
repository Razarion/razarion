package com.btxtech.shared.gameengine.planet;

import org.junit.Assert;
import org.junit.Test;

/**
 * The rules of {@link SlaveTickPacer}; what they do to the picture is measured in SyncStutterTest
 * and WorkerPacingTest.
 */
public class SlaveTickPacerTest {

    @Test
    public void withoutTickInfosTheWorkerKeepsItsPace() {
        SlaveTickPacer pacer = new SlaveTickPacer();
        for (int run = 0; run < 100; run++) {
            Assert.assertEquals("run " + run, 1, pacer.ticksForThisRun());
        }
    }

    @Test
    public void aTickInfoOnTimeChangesNothing() {
        SlaveTickPacer pacer = new SlaveTickPacer();
        for (int run = 0; run < 100; run++) {
            pacer.onTickInfo(1000 + run, 1000 + run); // margin 0: taken over exactly
            Assert.assertEquals("run " + run, 1, pacer.ticksForThisRun());
        }
    }

    @Test
    public void aLateTickInfoHoldsTheWorkerByItsDelay() {
        SlaveTickPacer pacer = new SlaveTickPacer();
        pacer.onTickInfo(100, 102);
        Assert.assertEquals(0, pacer.ticksForThisRun());
        Assert.assertEquals(0, pacer.ticksForThisRun());
        Assert.assertEquals(1, pacer.ticksForThisRun());
    }

    @Test
    public void aHoldIsLimited() {
        SlaveTickPacer pacer = new SlaveTickPacer();
        pacer.onTickInfo(100, 150);
        for (int run = 0; run < SlaveTickPacer.MAX_HOLD; run++) {
            Assert.assertEquals(0, pacer.ticksForThisRun());
        }
        Assert.assertEquals(1, pacer.ticksForThisRun());
    }

    @Test
    public void lateTickInfosInARowDoNotAddUp() {
        SlaveTickPacer pacer = new SlaveTickPacer();
        pacer.onTickInfo(100, 101);
        pacer.onTickInfo(101, 102);
        Assert.assertEquals(0, pacer.ticksForThisRun());
        Assert.assertEquals(1, pacer.ticksForThisRun());
    }

    @Test
    public void aWorkerFurtherBehindThanNeededRunsAnExtraTick() {
        SlaveTickPacer pacer = new SlaveTickPacer();
        long worker = 100;
        int ticks = 0;
        for (int run = 0; run < SlaveTickPacer.WINDOW_RUNS; run++) {
            pacer.onTickInfo(worker + 3, worker); // every info 3 ticks ahead of the worker
            int now = pacer.ticksForThisRun();
            worker += now;
            ticks += now;
        }
        Assert.assertEquals(SlaveTickPacer.WINDOW_RUNS + 1, ticks);
    }

    /** One early tick info every 2 s - a unit driving straight - is no measure of the jitter */
    @Test
    public void fewTickInfosDoNotSpeedTheWorkerUp() {
        SlaveTickPacer pacer = new SlaveTickPacer();
        int ticks = 0;
        for (int run = 0; run < 3 * SlaveTickPacer.WINDOW_RUNS; run++) {
            if (run % SlaveTickPacer.WINDOW_RUNS == 0) {
                pacer.onTickInfo(105, 100);
            }
            ticks += pacer.ticksForThisRun();
        }
        Assert.assertEquals(3 * SlaveTickPacer.WINDOW_RUNS, ticks);
    }

    @Test
    public void oneTightTickInfoInTheWindowKeepsThePace() {
        SlaveTickPacer pacer = new SlaveTickPacer();
        int ticks = 0;
        for (int run = 0; run < SlaveTickPacer.WINDOW_RUNS; run++) {
            pacer.onTickInfo(run == 7 ? 101 : 103, 100);
            ticks += pacer.ticksForThisRun();
        }
        Assert.assertEquals(SlaveTickPacer.WINDOW_RUNS, ticks);
    }

    @Test
    public void startsTwoTicksBehindAfterTheWorldArrived() {
        SlaveTickPacer pacer = new SlaveTickPacer();
        pacer.startBehind();
        Assert.assertEquals(0, pacer.ticksForThisRun());
        Assert.assertEquals(0, pacer.ticksForThisRun());
        Assert.assertEquals(1, pacer.ticksForThisRun());
    }

    @Test
    public void aResetForgetsTheHold() {
        SlaveTickPacer pacer = new SlaveTickPacer();
        pacer.onTickInfo(100, 103);
        pacer.reset();
        Assert.assertEquals(1, pacer.ticksForThisRun());
    }
}
