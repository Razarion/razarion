import {Injectable} from '@angular/core';
import {InfoDialogMode} from '../info-dialog/info-dialog.component';

@Injectable({
  providedIn: 'root'
})
export class CockpitDisplayService {
  showMainCockpit = false;
  showItemCockpit = false;
  showQuestCockpit = false;
  showChatCockpit = false;

  showLoginDialog = false;
  showSaveProgressDialog = false;
  showUserDialog = false;
  showSetUserNameDialog = false;
  showQuestDialog = false;

  showInfoDialog = false;
  infoDialogMode: InfoDialogMode = 'info';

  showSettingsDialog = false;
  showTechTreeDialog = false;
  /**
   * These two used to be fields on GameComponent, which the inventory and unlock dialogs reached
   * into to close themselves - and that import back into the page component closed a module cycle
   * webpack cannot initialise, so no spec that reached GameComponent could load. They belong here
   * anyway, next to every other dialog flag.
   */
  showInventory = false;
  showUnlock = false;

  /** Current player level number, pushed from MainCockpit; used to highlight the tech-tree column. */
  currentLevelNumber?: number;

  /**
   * The quest that was just passed, as one line ("✓ Destroy · Tower 1 of 1"), from the quest cockpit
   * as the server takes it off the strip, for the "Quest passed" splash to name - see
   * QuestCockpitComponent#passedLine. Taken once.
   */
  lastPassedQuest: string | null = null;

  /** Whether the player has a dialog open - nothing else may open over it by itself. */
  get dialogOpen(): boolean {
    return this.showUnlock || this.showInventory || this.showQuestDialog || this.showTechTreeDialog || this.showSettingsDialog
      || this.showInfoDialog || this.showLoginDialog || this.showUserDialog || this.showSetUserNameDialog;
  }

  openInfoDialog(mode: InfoDialogMode = 'info'): void {
    this.infoDialogMode = mode;
    this.showInfoDialog = true;
  }
}
