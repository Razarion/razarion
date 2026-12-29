import {HttpClient} from '@angular/common/http';
import {Component, OnInit} from '@angular/core';
import {MessageService} from 'primeng/api';
import {TypescriptGenerator} from 'src/app/backend/typescript-generator';
import {ConditionTrigger, QuestConfig, QuestControllerClient} from 'src/app/generated/razarion-share';
import {GwtAngularService} from 'src/app/gwtangular/GwtAngularService';
import {QuestCockpitComponent} from "../quest-cockpit.component";
import {ButtonModule} from 'primeng/button';

import {DataViewModule} from 'primeng/dataview';
import {CommonModule} from '@angular/common';
import {CockpitDisplayService} from '../../cockpit-display.service';

@Component({
  selector: 'quest-dialog',
  imports: [
    CommonModule,
    DataViewModule,
    ButtonModule
  ],
  templateUrl: './quest-dialog.component.html'
})
export class QuestDialogComponent implements OnInit {
  quests: { title: string, description: string, rewards: string[], questId: number }[] = [];
  private questControllerClient: QuestControllerClient;

  constructor(httpClient: HttpClient,
              private messageService: MessageService,
              private gwtAngularService: GwtAngularService,
              private cockpitDisplayService: CockpitDisplayService) {
    this.questControllerClient = new QuestControllerClient(TypescriptGenerator.generateHttpClientAdapter(httpClient));
  }

  ngOnInit(): void {
    this.questControllerClient.readMyOpenQuests()
      .then(questConfigs => {
        this.quests = [];
        questConfigs.forEach(questConfig => {
          this.quests.push({
            title: QuestCockpitComponent.conditionTriggerToTitle(questConfig.conditionConfig.conditionTrigger!)!,
            description: this.setupDescription(questConfig),
            rewards: this.setupRewards(questConfig),
            questId: questConfig.id!
          });
        });
      }).catch(reason => {
      console.error(reason);
      this.messageService.add({
        severity: 'error',
        summary: "Loading quests failed",
        detail: reason.message,
        sticky: true
      });
    });
  }

  onActivate(questId: number): void {
    this.questControllerClient.activateQuest(questId)
      .then(value => {
        this.cockpitDisplayService.showQuestDialog = false;
      })
      .catch(reason => {
        this.messageService.add({
          severity: 'error',
          summary: "Activate quest failed",
          detail: reason.message,
          sticky: true
        });
      });
  }

  private setupRewards(questConfig: QuestConfig): string[] {
    let rewards: string[] = [];
    if (questConfig.crystal > 0) {
      rewards.push(`Crystal: ${questConfig.crystal}`);
    }
    if (questConfig.xp > 0) {
      rewards.push(`XP: ${questConfig.xp}`);
    }
    if (questConfig.razarion > 0) {
      rewards.push(`Razarion: ${questConfig.razarion}`);
    }
    return rewards;
  }

  private setupDescription(questConfig: QuestConfig): string {
    let description = this.setupConditionDescription(questConfig);
    const timeSeconds = questConfig.conditionConfig.comparisonConfig.timeSeconds;
    if (timeSeconds) {
      description += ` for ${timeSeconds} seconds`;
    }
    return description;
  }

  private setupConditionDescription(questConfig: QuestConfig): string {
    switch (questConfig.conditionConfig.conditionTrigger!) {
      case ConditionTrigger.SYNC_ITEM_KILLED: {
        return questConfig.conditionConfig.comparisonConfig.playersOnly
          ? this.specificOrCount("units or buildings of other players destroyed", "of other players destroyed", questConfig)
          : this.specificOrCount("units or buildings destroyed", "destroyed", questConfig);
      }
      case ConditionTrigger.HARVEST: {
        return `Razarion harvested ${questConfig.conditionConfig.comparisonConfig.count}`;
      }
      case ConditionTrigger.SYNC_ITEM_CREATED: {
        return this.specificOrCount("units or buildings created", "created", questConfig);
      }
      case ConditionTrigger.BASE_KILLED: {
        return `Bases killed ${questConfig.conditionConfig.comparisonConfig.count}`;
      }
      case ConditionTrigger.SYNC_ITEM_POSITION: {
        return this.specificOrCount("units or buildings on position", "on region", questConfig);
      }
      case ConditionTrigger.SYNC_ITEM_LOADED: {
        return this.specificOrCount("units loaded", "loaded", questConfig);
      }
      case ConditionTrigger.LOADED_CONTAINER_POSITION: {
        return this.specificOrCount("loaded transporters on position", "loaded on region", questConfig);
      }
      case ConditionTrigger.BOX_PICKED: {
        return `Boxes picked ${questConfig.conditionConfig.comparisonConfig.count}`;
      }
      case ConditionTrigger.INVENTORY_ITEM_PLACED: {
        return `Inventory item placed ${questConfig.conditionConfig.comparisonConfig.count}`;
      }
      case ConditionTrigger.UNLOCKED: {
        return `Item unlocked ${questConfig.conditionConfig.comparisonConfig.count}`;
      }
      case ConditionTrigger.SELL: {
        return this.specificOrCount("units or buildings sold", "sold", questConfig);
      }
      default: {
        console.warn(`Unknown ConditionTrigger ${questConfig.conditionConfig.conditionTrigger}`);
        return "";
      }
    }
  }

  private specificOrCount(textCount: string, textSpecific: string, questConfig: QuestConfig): string {
    if (questConfig.conditionConfig.comparisonConfig.count) {
      return `${questConfig.conditionConfig.comparisonConfig.count} ${textCount}`;
    } else if (questConfig.conditionConfig.comparisonConfig.typeCount) {
      let result: string[] = []
      for (const key in questConfig.conditionConfig.comparisonConfig.typeCount) {
        const count = questConfig.conditionConfig.comparisonConfig.typeCount[key];
        let itemTypeName = this.gwtAngularService.gwtAngularFacade.itemTypeService.getBaseItemTypeAngular(parseInt(key)).getName();
        result.push(`${count} ${itemTypeName} ${textSpecific}`);
      }
      return result.join(", ");
    } else {
      return "";
    }
  }

}
