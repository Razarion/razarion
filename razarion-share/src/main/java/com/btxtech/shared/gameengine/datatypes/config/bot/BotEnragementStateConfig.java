package com.btxtech.shared.gameengine.datatypes.config.bot;

import java.util.List;

/**
 * User: Razarion contributors
 * Date: 14.06.12
 * Time: 12:41
 */
public class BotEnragementStateConfig {
    private String name;
    private List<BotItemConfig> botItems;
    private Integer enrageUpKills;

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public List<BotItemConfig> getBotItems() {
        return botItems;
    }

    public void setBotItems(List<BotItemConfig> botItems) {
        this.botItems = botItems;
    }

    public Integer getEnrageUpKills() {
        return enrageUpKills;
    }

    public void setEnrageUpKills(Integer enrageUpKills) {
        this.enrageUpKills = enrageUpKills;
    }

    public BotEnragementStateConfig name(String name) {
        setName(name);
        return this;
    }

    public BotEnragementStateConfig botItems(List<BotItemConfig> botItems) {
        setBotItems(botItems);
        return this;
    }

    public BotEnragementStateConfig enrageUpKills(Integer enrageUpKills) {
        setEnrageUpKills(enrageUpKills);
        return this;
    }

    /**
     * See {@link BotConfig#movedBy}
     */
    public BotEnragementStateConfig movedBy(com.btxtech.shared.datatypes.DecimalPosition delta) {
        return new BotEnragementStateConfig()
                .name(name)
                .enrageUpKills(enrageUpKills)
                .botItems(botItems != null ? botItems.stream().map(item -> item.movedBy(delta)).collect(java.util.stream.Collectors.toList()) : null);
    }
}
