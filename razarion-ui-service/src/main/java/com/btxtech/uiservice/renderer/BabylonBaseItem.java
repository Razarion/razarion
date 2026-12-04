package com.btxtech.uiservice.renderer;

import com.btxtech.shared.datatypes.DecimalPosition;
import com.btxtech.shared.gameengine.datatypes.itemtype.BaseItemType;
public interface BabylonBaseItem extends BabylonItem {
    BaseItemType getBaseItemType();

    boolean isEnemy();

    void setHealth(double health);

    void setBuildingPosition(DecimalPosition buildingPosition);

    void setHarvestingPosition(DecimalPosition harvestingPosition);

    void setBuildup(double buildup);

    void setConstructing(double progress, int constructingBaseItemTypeId);

    void setFactoryRallyPoint(DecimalPosition rallyPoint);

    void setIdle(boolean idle);

    void onProjectileFired(int tagetSyncBaseItemId, DecimalPosition targetPosition);

    void onExplode();

    void updateUserName(String userName);

    int getBaseId();

    void setTurretAngle(double turretAngle);

    /** The unit went into a transporter: shows it and disposes the item. */
    void enterContainer();

    /** The unit, just created and positioned, came out of a transporter. */
    void leaveContainer();
}
