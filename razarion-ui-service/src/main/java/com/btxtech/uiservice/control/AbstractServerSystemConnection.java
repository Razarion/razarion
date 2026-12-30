package com.btxtech.uiservice.control;

import com.btxtech.shared.datatypes.ChatMessage;
import com.btxtech.shared.datatypes.LevelUpPacket;
import com.btxtech.shared.datatypes.LifecyclePacket;
import com.btxtech.shared.datatypes.UnlockedItemPacket;
import com.btxtech.shared.gameengine.datatypes.BoxContent;
import com.btxtech.shared.gameengine.datatypes.config.QuestConfig;
import com.btxtech.shared.gameengine.datatypes.packets.QuestProgressInfo;
import com.btxtech.shared.system.ConnectionMarshaller;
import com.btxtech.shared.system.SystemConnectionPacket;
import com.btxtech.uiservice.cockpit.ChatCockpitService;
import com.btxtech.uiservice.inventory.InventoryUiService;
import com.btxtech.uiservice.system.boot.Boot;
import com.btxtech.uiservice.user.UserUiService;

public abstract class AbstractServerSystemConnection {
    private final GameUiControl gameUiControl;
    private final UserUiService userUiService;
    private final InventoryUiService inventoryUiService;
    private final ChatCockpitService chatCockpitService;
    private final Boot boot;

    public AbstractServerSystemConnection(Boot boot, ChatCockpitService chatCockpitService, InventoryUiService inventoryUiService, UserUiService userUiService, GameUiControl gameUiControl) {
        this.boot = boot;
        this.chatCockpitService = chatCockpitService;
        this.inventoryUiService = inventoryUiService;
        this.userUiService = userUiService;
        this.gameUiControl = gameUiControl;
    }

    protected abstract void sendToServer(String text);

    protected abstract void onLifecyclePacket(LifecyclePacket lifecyclePacket);

    protected abstract String toJson(Object param);

    protected abstract Object fromJson(String jsonString, SystemConnectionPacket packet);

    public abstract void init();

    public abstract void close();

    protected void openCallback() {
    }

    public void sendGameSessionUuid() {
        sendToServer(ConnectionMarshaller.marshall(SystemConnectionPacket.SET_GAME_SESSION_UUID, toJson(boot.getGameSessionUuid())));
    }

    public void handleMessage(String text) {
        SystemConnectionPacket packet = ConnectionMarshaller.deMarshallPackage(text, SystemConnectionPacket.class);
        String jsonString = ConnectionMarshaller.deMarshallPayload(text);
        Object param = fromJson(jsonString, packet);
        switch (packet) {
            case QUEST_PROGRESS_CHANGED:
                gameUiControl.onQuestProgress((QuestProgressInfo) param, true);
                break;
            case QUEST_ACTIVATED:
                gameUiControl.onQuestActivatedServer((QuestConfig) param);
                break;
            case QUEST_PASSED:
                gameUiControl.onQuestPassedServer((QuestConfig) param);
                break;
            case ALL_QUESTS_COMPLETED:
                gameUiControl.onAllQuestsCompleted();
                break;
            case LEVEL_UPDATE_SERVER:
                userUiService.onServerLevelChange((LevelUpPacket) param);
                break;
            case XP_CHANGED:
                userUiService.onServerXpChange((Integer) param);
                break;
            case BOX_PICKED:
                inventoryUiService.onOnBoxPicked((BoxContent) param);
                break;
            case BUILD_REJECTED:
                gameUiControl.onBuildRejected((Integer) param);
                break;
            case UNIT_GIVEN:
                gameUiControl.onUnitGiven((Integer) param);
                break;
            case NEW_BASE_OFFER:
                gameUiControl.onNewBaseOffer(param != null && (Integer) param == 1);
                break;
            case UNLOCKED_ITEM_LIMIT:
                userUiService.onUnlockItemLimitChanged((UnlockedItemPacket) param);
                break;
            case PONG:
                // Only proof of life - the wrapper has already noted that something arrived.
                break;
            case LIFECYCLE_CONTROL:
                onLifecyclePacket((LifecyclePacket) param);
                break;
            case CHAT_RECEIVE_MESSAGE:
                chatCockpitService.onMessage((ChatMessage) param);
                break;
            case EMAIL_VERIFIED:
                userUiService.onEmailVerified();
                break;
            case EMOTE:
                chatCockpitService.onEmote((com.btxtech.shared.datatypes.EmotePacket) param);
                break;
            default:
                throw new IllegalArgumentException("Unknown Packet: " + packet);
        }
    }

}
