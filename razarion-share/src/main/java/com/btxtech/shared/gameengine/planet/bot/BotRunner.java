package com.btxtech.shared.gameengine.planet.bot;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.datatypes.Polygon2D;
import com.btxtech.shared.dto.AbstractBotCommandConfig;
import com.btxtech.shared.gameengine.datatypes.PlayerBase;
import com.btxtech.shared.gameengine.datatypes.PlayerBaseFull;
import com.btxtech.shared.gameengine.datatypes.config.bot.BotConfig;
import com.btxtech.shared.gameengine.datatypes.config.bot.BotEnragementStateConfig;
import com.btxtech.shared.gameengine.planet.BaseItemService;
import com.btxtech.shared.gameengine.planet.GameLogicService;
import com.btxtech.shared.gameengine.planet.model.SyncBaseItem;
import com.btxtech.shared.system.SimpleExecutorService;
import com.btxtech.shared.system.SimpleScheduledFuture;

import jakarta.inject.Inject;
import jakarta.inject.Provider;
import java.util.Random;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * User: Razarion contributors
 * Date: 21.05.2010
 * Time: 21:51:58
 */

public class BotRunner {
    private enum IntervalState {
        INACTIVE,
        ACTIVE
    }

    private final Logger log = Logger.getLogger(BotRunner.class.getName());
    private final BaseItemService baseItemService;
    private final GameLogicService gameLogicService;
    private final Provider<BotEnragementState> enragementStateInstance;
    private final Provider<IntruderHandler> intruderHandlerInstance;
    private final SimpleExecutorService simpleExecutorService;
    private BotConfig botConfig;
    private PlayerBaseFull base;
    private BotEnragementState botEnragementState;
    private IntruderHandler intruderHandler;
    private final Object syncObject = new Object();
    private IntervalState intervalState;
    private SimpleScheduledFuture botTimerFuture;
    private SimpleScheduledFuture botTickerFuture;
    private Polygon2D groundPolygon; // lazily built cache of the bot's visible ground footprint
    /**
     * A camp (BotCampSpawner): called once all items are destroyed, instead of building them anew here.
     */
    private Runnable onWiped;

    @Inject
    public BotRunner(SimpleExecutorService simpleExecutorService,
                     Provider<IntruderHandler> intruderHandlerInstance,
                     Provider<BotEnragementState> enragementStateInstance,
                     BaseItemService baseItemService,
                     GameLogicService gameLogicService) {
        this.simpleExecutorService = simpleExecutorService;
        this.intruderHandlerInstance = intruderHandlerInstance;
        this.enragementStateInstance = enragementStateInstance;
        this.baseItemService = baseItemService;
        this.gameLogicService = gameLogicService;
    }

    private class BotTicker implements Runnable {
        @Override
        public void run() {
            try {
                Runnable wiped = null;
                synchronized (syncObject) {
                    if (botEnragementState == null) {
                        return;
                    }
                    if (onWiped != null && base != null && !isBaseAlive()) {
                        // The last item is gone and the base with it. The camp moves on, so this
                        // runner stops; the spawner starts it again elsewhere.
                        killBotThread();
                        botEnragementState = null;
                        intruderHandler = null;
                        base = null;
                        wiped = onWiped;
                    }
                }
                if (wiped != null) {
                    // Outside the lock: the spawner takes its own.
                    wiped.run();
                    return;
                }
                synchronized (syncObject) {
                    if (botEnragementState == null) {
                        return;
                    }
                    createBaseIfNeeded();
                    botEnragementState.work(base);
                    if (intruderHandler != null) {
                        intruderHandler.handleIntruders(base);
                    }
                }
            } catch (Throwable t) {
                log.log(Level.SEVERE, "Exception in BotRunner (BotTicker): " + botConfig.getName(), t);
            }
        }
    }

    private class BotTimer implements Runnable {
        @Override
        public void run() {
            try {
                runBotTimer();
            } catch (Throwable t) {
                log.log(Level.SEVERE, "", t);
            }
        }
    }

    public void start(BotConfig botConfig) {
        this.botConfig = botConfig;
        this.groundPolygon = null;
        if (botConfig.intervalBot()) {
            if (botConfig.intervalValid()) {
                intervalState = IntervalState.INACTIVE;
                scheduleTimer(botConfig.getMinInactiveMs(), botConfig.getMaxInactiveMs());
            } else {
                log.warning("Bot has invalid interval configuration: " + botConfig.getName());
            }
        } else {
            startBot();
        }
    }

    public void setOnWiped(Runnable onWiped) {
        this.onWiped = onWiped;
    }

    public BotConfig getBotConfig() {
        return botConfig;
    }

    private void killBotThread() {
        if (botTickerFuture != null) {
            botTickerFuture.cancel();
            botTickerFuture = null;
        }
    }

    private void createBaseIfNeeded() {
        if (!isBaseAlive()) {
            base = baseItemService.createBotBase(botConfig);
        }
    }

    public boolean isBaseAlive() {
        return base != null && baseItemService.isAlive(base);
    }

    private BotEnragementState.Listener getEnragementStateListener() {
        return new BotEnragementState.Listener() {
            @Override
            public void onEnrageNormal(String botName, BotEnragementStateConfig botEnragementStateConfig) {
                gameLogicService.onBotEnrageNormal(botName, botEnragementStateConfig);
            }

            @Override
            public void onEnrageUp(String botName, BotEnragementStateConfig botEnragementStateConfig, PlayerBase actor) {
                gameLogicService.onBotEnrageUp(botName, botEnragementStateConfig, actor);
            }
        };
    }

    void kill() {
        try {
            killTimer();
            killBot();
        } catch (Throwable t) {
            log.log(Level.SEVERE, "Exception in BotRunner.kill(): " + botConfig.getName(), t);
        }
    }

    private void killTimer() {
        if (botTimerFuture != null) {
            botTimerFuture.cancel();
            botTimerFuture = null;
        }
    }


    public PlayerBaseFull getBase() {
        return base;
    }

    boolean isInRealm(DecimalPosition position) {
        return botConfig.getRealm() != null && botConfig.getRealm().checkInside(position);
    }

    boolean isInGround(DecimalPosition position) {
        Polygon2D polygon = getGroundPolygon();
        return polygon != null && polygon.isInside(position);
    }

    private Polygon2D getGroundPolygon() {
        if (groundPolygon == null) {
            if (!botConfig.isGroundBoxEnabled()
                    || botConfig.getGroundBoxPositions() == null
                    || botConfig.getGroundBoxPositions().size() < 3) {
                return null;
            }
            groundPolygon = new Polygon2D(botConfig.getGroundBoxPositions());
        }
        return groundPolygon;
    }

    void enrageOnKill(SyncBaseItem syncBaseItem, PlayerBase actor) {
        if (botEnragementState != null) {
            // Timer bot is may inactive
            if (botEnragementState.enrageOnKill(syncBaseItem, actor) && isBaseAlive()) {
                // The new state's units go up in the same moment the bot enrages, not on the next
                // pass of the ticker. That pass is actionDelay away - three seconds for the six
                // passive "RazCore Extractor" bots - and in those seconds the player who forced
                // the enragement kills the freshly respawned item again and keeps the spawn to
                // himself. Measured on PROD 22.09.2026, 19:09-19:27: one level 8 player held all
                // six extractor spawns with about seven vipers, 19 kills in 18 minutes, while
                // twelve players on level 1 and 2 were online, for whom those extractors are the
                // first target the game gives them.
                botEnragementState.work(base);
            }
        }
    }

    public boolean onSyncBaseItemCreated(SyncBaseItem syncBaseItem, SyncBaseItem createdBy) {
        if (botEnragementState != null) {
            if (base != null && base.equals(syncBaseItem.getBase())) {
                botEnragementState.onSyncBaseItemCreated(syncBaseItem, createdBy);
                return true;
            }
        }
        return false;
    }

    public void executeCommand(AbstractBotCommandConfig<?> botCommandConfig) {
        botEnragementState.executeCommand(botCommandConfig, base);
    }

    public void attack(SyncBaseItem target) {
        botEnragementState.attack(target);
    }

    private void killBot() {
        synchronized (syncObject) {
            killBotThread();
            if (botEnragementState != null) {
                botEnragementState.killAllItems(base);
            }
            botEnragementState = null;
            intruderHandler = null;
        }
    }

    private void startBot() {
        synchronized (syncObject) {
            botEnragementState = enragementStateInstance.get();
            botEnragementState.init(botConfig.getBotEnragementStateConfigs(), botConfig.getRealm(), botConfig.getName(), botConfig.getInternalName(), botConfig.isGroundBoxEnabled(), getEnragementStateListener());
            // The intruder handler is needed even for non-auto-attack bots: it is the only place that
            // de-enrages the bot back to normal once its realm is clear of enemies. Enrage-up happens for
            // every bot (BotService.onKill), so without this a passive bot would rage up and never return.
            // The actual attacking of intruders stays gated behind autoAttack inside the handler.
            if (botConfig.getRealm() != null) {
                intruderHandler = intruderHandlerInstance.get();
                intruderHandler.init(botEnragementState, botConfig.getRealm(), botConfig.isAutoAttack());
            }
        }
        killBotThread();
        BotTicker botTicker = new BotTicker();
        botTicker.run();
        botTickerFuture = simpleExecutorService.scheduleAtFixedRate(botConfig.getActionDelay(), true, botTicker, SimpleExecutorService.Type.BOT_TICKER);
    }

    private void runBotTimer() {
        try {
            switch (intervalState) {
                case INACTIVE:
                    startBot();
                    intervalState = IntervalState.ACTIVE;
                    scheduleTimer(botConfig.getMinActiveMs(), botConfig.getMaxActiveMs());
                    break;
                case ACTIVE:
                    killBot();
                    intervalState = IntervalState.INACTIVE;
                    scheduleTimer(botConfig.getMinInactiveMs(), botConfig.getMaxInactiveMs());
                    break;
                default:
                    throw new IllegalArgumentException("Unknown intervalState: " + intervalState);
            }
        } catch (Throwable t) {
            log.log(Level.SEVERE, "Exception in BotRunner (runBotTimer): " + botConfig.getName(), t);
        }
    }

    private void scheduleTimer(long min, long max) {
        Random random = new Random();
        long delay = min + (long) (random.nextDouble() * (double) (max - min));
        killTimer();
        botTimerFuture = simpleExecutorService.schedule(delay, new BotTimer(), SimpleExecutorService.Type.BOT_TIMER);
    }
}
