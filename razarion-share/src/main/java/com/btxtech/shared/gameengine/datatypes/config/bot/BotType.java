package com.btxtech.shared.gameengine.datatypes.config.bot;

/**
 * OUTPOST: one bot at a fixed place - realm and item places are map coordinates.
 * REGION: camps spread over a region (BotConfig.campRegion, campCount) - realm and item places are
 * relative to the camp centre (0/0), and each camp is placed by BotCampSpawner.
 */
public enum BotType {
    OUTPOST,
    REGION
}
