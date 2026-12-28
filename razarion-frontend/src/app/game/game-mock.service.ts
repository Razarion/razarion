import {Injectable} from "@angular/core";
import {
  Alarm,
  AudioItemConfig,
  BabylonDecal,
  BabylonTerrainTile,
  BaseItemType,
  BaseItemUiService,
  BotGround,
  BuilderType,
  Character,
  ColdGameUiContext,
  ComparisonConfig,
  ConditionConfig,
  DecimalPosition,
  Diplomacy,
  GameCommandService,
  GameUiControl,
  GroundConfig,
  HarvesterType,
  I18nString,
  Index,
  InGameQuestVisualizationService,
  FactoryType,
  InputService,
  InventoryArtifact,
  InventoryArtifactCount,
  InventoryItem,
  InventoryTypeService,
  ItemContainerType,
  ItemTypeService,
  NativeSyncBaseItemTickInfo,
  TipItemState,
  PhysicalAreaConfig,
  PlaceConfig,
  PlanetConfig,
  PlayerBaseDto,
  QuestConfig,
  QuestProgressInfo,
  RadarState,
  ResourceItemType,
  StatusProvider,
  TerrainObjectConfig,
  TerrainTile,
  TerrainTileObjectList,
  TerrainType,
  TerrainTypeService,
  TipConfig,
  Vertex,
  WeaponType
} from "src/app/gwtangular/GwtAngularFacade";
import {GwtInstance} from "../gwtangular/GwtInstance";
import {ConditionTrigger} from "src/app/generated/razarion-share";
import {GwtAngularService} from "../gwtangular/GwtAngularService";
import {BabylonRenderServiceAccessImpl} from './renderer/babylon-render-service-access-impl.service';
import {BabylonTerrainTileImpl} from './renderer/babylon-terrain-tile.impl';
import {HttpClient} from '@angular/common/http';
import {BabylonModelService} from './renderer/babylon-model.service';
import {GameComponent} from './game.component';
import {EditorModel} from '../editor/editor-model';
import {TerrainEditorComponent} from '../editor/terrain-editor/terrain-editor.component';
import {CockpitDisplayService} from './cockpit/cockpit-display.service';
import {BabylonBaseItemImpl} from './renderer/babylon-base-item.impl';
import {BabylonImpact} from './renderer/babylon-impact';
import {BabylonEnergyBeam} from './renderer/babylon-energy-beam';
import {Vector3} from '@babylonjs/core/Maths/math.vector';

let staticGameConfigJson: any = {
  terrainObjectConfigs: []
};

let displayMockTerrainTile: BabylonTerrainTile[] = [];

@Injectable({
  providedIn: 'root',
})
export class GameMockService {
  private gameComponent!: GameComponent;

  constructor(private http: HttpClient,
              private gwtAngularService: GwtAngularService,
              private babylonModelService: BabylonModelService,
              private babylonRenderServiceAccessImpl: BabylonRenderServiceAccessImpl,
              private mainCockpitService: CockpitDisplayService) {
  }

  startGame(runGwtMock: boolean, gameComponent: GameComponent) {
    this.gameComponent = gameComponent;
    this.initMocks();

    if (runGwtMock) {
      this.startGwtMock();
    } else {
      this.simulateStartup();
    }
  }

  private startGwtMock() {
    this.gwtAngularService.gwtAngularFacade.inputService = this.inputService;
    this.gwtAngularService.gwtAngularFacade.statusProvider = this.statusProvider;
    this.gwtAngularService.gwtAngularFacade.inGameQuestVisualizationService = this.inGameQuestVisualizationService;
    this.loadMockStaticGameConfig().then(() => {
      this.babylonModelService.init().then(() => {
        this.gwtAngularService.gwtAngularFacade.terrainTypeService = this.mockTerrainTypeService();
        this.mockTerrainTile(this.babylonRenderServiceAccessImpl);
        this.gwtAngularService.gwtAngularFacade.mainCockpit.show()
        this.gwtAngularService.gwtAngularFacade.mainCockpit.showRadar(RadarState.WORKING)
        this.babylonRenderServiceAccessImpl.runRenderer();
        setTimeout(() => {
          // Some very strange babylon behavior, _projectionMatrix is zero matrixd
          this.babylonRenderServiceAccessImpl.setViewFieldCenter(74, 40);
          this.gwtAngularService.gwtAngularFacade.screenCover.removeLoadingCover();
          // this.gameComponent.addEditorModel(new EditorModel("Mock Bot Editor", ServerBotEditorComponent));
          // this.gameComponent.addEditorModel(new EditorModel("Mock Particle System Editor", GeneratedCrudContainerComponent, ParticleSystemEditorComponent));
        }, 100);
        // this.loadingCover!.hide();
        // this.threeJsRendererService.createProjectile(new class implements Vertex {
        //   getX(): number {
        //     return 0;
        //   }
        //
        //   getY(): number {
        //     return 0;
        //   }
        //
        //   getZ(): number {
        //     return 0;
        //   }
        // }, new class implements Vertex {
        //   getX(): number {
        //     return 8;
        //   }
        //
        //   getY(): number {
        //     return 4;
        //   }
        //
        //   getZ(): number {
        //     return 1;
        //   }
        // }, 2);

        // Badger: new energy-beam vehicle. model3DId 200 -> "Badger" node in razarion_post.glb
        // (carries a RAZ_MUZZLE hardpoint, so RenderObject.getBeamOrigin() yields the live muzzle).
        const badgerType = new class implements BaseItemType {
          getName(): string { return "Badger"; }
          getDescription(): string { return "Energy-beam assault vehicle"; }
          getBuilderType(): BuilderType { return null as any; }
          getHarvesterType(): HarvesterType { return null as any; }
          getWeaponType(): WeaponType | null { return null; }
          getItemContainerType(): ItemContainerType | null { return null; }
          getFactoryType(): FactoryType | null { return null; }
          getExplosionParticleId(): number | null { return 5; }
          getExplosionAudioItemConfigId(): number | null { return null; }
          getId(): number { return 60; }
          getInternalName(): string { return "Badger"; }
          getModel3DId(): number | null { return 200; }
          getPhysicalAreaConfig(): PhysicalAreaConfig {
            return new class implements PhysicalAreaConfig {
              getRadius(): number { return 1.8; }
              getTerrainType(): TerrainType { return TerrainType.LAND; }
              fulfilledMovable(): boolean { return true; }
              isFixVerticalNorm(): boolean { return false; }
            };
          }
          getThumbnail(): number | null { return null; }
          getPrice(): number { return 300; }
          getConsumingHouseSpace(): number { return 2; }
          getSpawnAudioId(): number | null { return null; }
          getBuildArmAudioId(): number | null { return null; }
          getDriveAudioId(): number | null { return null; }
          getHarvestAudioId(): number | null { return null; }
          getBuildAudioId(): number | null { return null; }
          getGroundDecalRadius(): number { return 0; }
        };

        const viperType = new class implements BaseItemType {
          getName(): string { return "Viper"; }
          getDescription(): string { return "Viper attack unit"; }
          getBuilderType(): BuilderType { return null as any; }
          getHarvesterType(): HarvesterType { return null as any; }
          getWeaponType(): WeaponType | null { return null; }
          getItemContainerType(): ItemContainerType | null { return null; }
          getFactoryType(): FactoryType | null { return null; }
          getExplosionParticleId(): number | null { return 5; }
          getExplosionAudioItemConfigId(): number | null { return null; }
          getId(): number { return 3; }
          getInternalName(): string { return "Viper"; }
          getModel3DId(): number | null { return 34; }
          getPhysicalAreaConfig(): PhysicalAreaConfig {
            return new class implements PhysicalAreaConfig {
              getRadius(): number { return 1.3; }
              getTerrainType(): TerrainType { return TerrainType.LAND; }
              fulfilledMovable(): boolean { return false; }
              isFixVerticalNorm(): boolean { return false; }
            };
          }
          getThumbnail(): number | null { return null; }
          getPrice(): number { return 100; }
          getConsumingHouseSpace(): number { return 1; }
          getSpawnAudioId(): number | null { return null; }
          getBuildArmAudioId(): number | null { return null; }
          getDriveAudioId(): number | null { return null; }
          getHarvestAudioId(): number | null { return null; }
          getBuildAudioId(): number | null { return null; }
          getGroundDecalRadius(): number { return 0; }
        };

        {
          // ----- Energy-beam weapon dev sandbox -----
          // A Badger fires a sustained energy beam at a Viper target. Iterate on the beam look
          // in babylon-energy-beam.ts; this block just wires the muzzle origin to the target.
          const badgerWorldX = 65, badgerWorldY = 40, groundZ = 0.6;
          const viperWorldX = 80, viperWorldY = 40;

          const badgerItem = <BabylonBaseItemImpl>this.babylonRenderServiceAccessImpl
            .createBabylonBaseItem(999996, badgerType, 1, Diplomacy.OWN, "");
          badgerItem.setPosition(GwtInstance.newVertex(badgerWorldX, badgerWorldY, groundZ));
          badgerItem.setAngle(0);
          badgerItem.setHealth(1);

          const viperItem = <BabylonBaseItemImpl>this.babylonRenderServiceAccessImpl
            .createBabylonBaseItem(999997, viperType, 2, Diplomacy.ENEMY, "");
          viperItem.setPosition(GwtInstance.newVertex(viperWorldX, viperWorldY, groundZ));
          viperItem.setAngle(Math.PI);
          viperItem.setHealth(1);

          // Babylon coords: world (x, y, z=height) → babylon (x, height, y).
          const beamTarget = new Vector3(viperWorldX, groundZ + 1.2, viperWorldY);
          const badgerRenderObject = badgerItem.getRenderObject();
          const beam = new BabylonEnergyBeam(
            this.babylonRenderServiceAccessImpl.getScene(),
            () => badgerRenderObject.getBeamOrigin(),
            () => new Vector3(badgerWorldX, groundZ + 1.0, badgerWorldY)
          );

          // Pulse the beam on/off (1.6s on, 0.7s off) so we can watch start/stop + impact behaviour.
          const fireFor = 1600, idleFor = 700;
          const cycle = () => {
            beam.start(beamTarget);
            BabylonImpact.detonate(this.babylonRenderServiceAccessImpl.getScene(), beamTarget);
            setTimeout(() => {
              beam.dispose();
              setTimeout(cycle, idleFor);
            }, fireFor);
          };
          setTimeout(cycle, 800);
        }
        {
          // let botGround = this.babylonModelService.cloneModel3D(45, null, Diplomacy.OWN);
          // botGround.position.x = 72;
          // botGround.position.y = -0.5;
          // botGround.position.z = 26;
          // botGround.rotationQuaternion = null;
          // botGround.rotation.x = toRadians(-22.5);
          //
          // botGround = this.babylonModelService.cloneModel3D(45, null, Diplomacy.OWN);
          // botGround.position.x = 83.4;
          // botGround.position.y = -1;
          // botGround.position.z = 38;
          // botGround.rotationQuaternion = null;
          // botGround.rotation.z = toRadians(-15);

        }
        this.showQuestionCockpit();
        // {
        //   let babylonBaseItem2 = this.babylonRenderServiceAccessImpl.createBabylonBaseItem(999998, baseItemType1, Diplomacy.ENEMY);
        //   babylonBaseItem2.setPosition(GwtInstance.newVertex(8, 14, 0));
        //   babylonBaseItem2.setAngle(0);
        //
        //   babylonBaseItem2.updatePosition();
        //   babylonBaseItem2.updateAngle();
        //
        //   babylonBaseItem2.select(true);
        //
        //   babylonBaseItem2.setConstructing(0.33);
        //   babylonBaseItem2.setHealth(0.66);
        //
        //   setInterval(() => babylonBaseItem2.setConstructing((Date.now() % 5000) / 5000), 500);
        //   setInterval(() => babylonBaseItem2.setHealth((Date.now() % 10000) / 10000), 2000);
        // }
        // {
        //   let babylonBaseItem3 = this.babylonRenderServiceAccessImpl.createBabylonBaseItem(999997, baseItemType1, Diplomacy.ENEMY);
        //   babylonBaseItem3.setPosition(GwtInstance.newVertex(8, 20, 0));
        //   babylonBaseItem3.setAngle(0);
        //
        //   babylonBaseItem3.updatePosition();
        //   babylonBaseItem3.updateAngle();
        //
        //   babylonBaseItem3.select(true);
        //
        //   babylonBaseItem3.setConstructing(0.99);
        //   babylonBaseItem3.setHealth(0.01);
        //
        //   // setInterval(() => babylonBaseItem3.setConstructing((Date.now() % 5000) / 5000), 500);
        //   // setInterval(() => babylonBaseItem3.setHealth(1.0 - ((Date.now() + 1000) % 10000) / 10000), 2000);
        // }
        // let buildingPosition: NativeVertexDto = new class implements NativeVertexDto {
        //   x = 16;
        //   y = 8;
        //   z = 0;
        // };
        // babylonBaseItem.setBuildingPosition(buildingPosition);

        // babylonBaseItem.onExplode();
        // setInterval(() => babylonBaseItem.onExplode(), 4000)


        // const pbr = new PBRMetallicRoughnessMaterial("pbr", this.threeJsRendererService.getScene());
        // pbr.baseColor = new Color3(1.0, 0.766, 0.336);
        // pbr.metallic = 1.0;
        // pbr.roughness = 0.0;
        //
        // const sphere = MeshBuilder.CreateSphere("TestSphere", {diameter: 4}, this.threeJsRendererService.getScene());
        // sphere.material = pbr;
        // sphere.position. y = 4;
        // sphere.position. x = 8;
        // const plane = MeshBuilder.CreatePlane("TestPlane", {size: 10}, this.threeJsRendererService.getScene());
        // plane.material = pbr;
        // plane.rotation.x = Tools.ToRadians(90);
        // plane.position. y = 0.2;
        // this.threeJsRendererService.getScene().environmentTexture = CubeTexture.CreateFromPrefilteredData("https://playground.babylonjs.com/textures/environment.dds", this.threeJsRendererService.getScene());

        // babylonBaseItem.select(true);
        // let i = 0.1;
        // let move = () => {
        //   babylonBaseItem.updatePosition(271, 290 + i, 0, 0)
        //   i += 0.1
        //   if (i > 2) {
        //     babylonBaseItem.select(false);
        //     return;
        //   }
        //   setTimeout(move, 100)
        // }
        // setTimeout(move, 100)

        let resourceItemType = new class implements ResourceItemType {
          getName(): string {
            return "";
          }

          getDescription(): string {
            return "";
          }

          getRadius(): number {
            return 2;
          }

          isFixVerticalNorm(): boolean {
            return false;
          }

          getAmount(): number {
            return 0;
          }

          getInternalName(): string {
            return "ResourceItemType";
          }

          getId(): number {
            return 999999;
          }

          getModel3DId(): number | null {
            return 42;
          }

          getThumbnail(): number | null {
            return null;
          }
        }

        // let babylonResourceItem1 = this.babylonRenderServiceAccessImpl.createBabylonResourceItem(999999, resourceItemType);
        // // babylonResourceItem1.setPosition(GwtInstance.newDecimalPosition(8, 8));
        // //babylonResourceItem1.setAngle(Tools.ToRadians(45));
        // babylonResourceItem1.select(false);
        // setTimeout(() => {
        //   babylonResourceItem1.setPosition(GwtInstance.newDecimalPosition(8, 8));
        // }, 1000);
        //
        //   this.itemCockpitContainer.displayOwnSingleType(1, new class implements OwnItemCockpit {
        //   buildupItemInfos = null;
        //   imageUrl = "/xxxxx";
        //   itemTypeDescr = "Builds Units";
        //   itemTypeName = "Factory";
        //
        //   sellHandler(): void {
        //   }
        //
        // });

        // this.babylonRenderServiceAccessImpl.showOutOfViewMarker(new class implements MarkerConfig {
        //   radius = 1;
        //  nodesMaterialId = null;
        //  placeNodesMaterialId = null;
        //  outOfViewNodesMaterialId = 1;
        //  outOfViewDistanceFromCamera = 3;
        //  outOfViewSize = 1;
        // }, 0);

        // this.babylonRenderServiceAccessImpl.showPlaceMarker(
        //   new class implements PlaceConfig {
        //     getPolygon2D(): Polygon2D | null {
        //       /*
        //       return new class implements Polygon2D {
        //         toCornersAngular(): DecimalPosition[] {
        //           return [
        //             GwtInstance.newDecimalPosition(10, 10),
        //             GwtInstance.newDecimalPosition(80, 30),
        //             GwtInstance.newDecimalPosition(80, 80),
        //             GwtInstance.newDecimalPosition(20, 80)
        //           ];
        //         }
        //
        //       };
        //       */
        //       return null;
        //     }
        //     getPosition(): DecimalPosition | null {
        //       return GwtInstance.newDecimalPosition(10, 10);
        //     }
        //
        //     toRadiusAngular(): number {
        //       return 10;
        //     }
        //
        //   },
        //   new class implements MarkerConfig {
        //     radius = 1;
        //     nodesMaterialId = null;
        //     placeNodesMaterialId = 1;
        //     outOfViewNodesMaterialId = 1;
        //     outOfViewDistanceFromCamera = 3;
        //     outOfViewSize = 1;
        //   });

      });
    });
  }

  private initMocks() {
    this.gwtAngularService.gwtAngularFacade.baseItemUiService = this.mockBaseItemUiService;
    this.gwtAngularService.gwtAngularFacade.itemTypeService = this.mockItemTypeService();
    this.gwtAngularService.gwtAngularFacade.inventoryTypeService = this.mockInventoryTypeService();
    this.gwtAngularService.gwtAngularFacade.gameCommandService = this.mockGameCommandService();
    this.gwtAngularService.gwtAngularFacade.gameUiControl = this.gameUiControl;
  }

  private simulateStartup() {
    // this.showLoading();

    this.showUi();

    // setInterval(() => {
    //   // this.gwtAngularService.gwtAngularFacade.modelDialogPresenter.showLevelUp();
    //   this.gwtAngularService.gwtAngularFacade.modelDialogPresenter.showQuestPassed();
    // }, 3000)
    // this.showUi();

    // this.showEditor();
  }

  private showUserDialog() {
    this.mainCockpitService.showUserDialog = true
  }

  private showLoading() {
    setTimeout(() => {
      this.gwtAngularService.gwtAngularFacade.screenCover.onStartupProgress(25);
    }, 1000);
    setTimeout(() => {
      this.gwtAngularService.gwtAngularFacade.screenCover.onStartupProgress(50);
    }, 2000);
    setTimeout(() => {
      this.gwtAngularService.gwtAngularFacade.screenCover.onStartupProgress(75);
    }, 3000);
    setTimeout(() => {
      this.gwtAngularService.gwtAngularFacade.screenCover.onStartupProgress(100);
      this.fakeRenderImageRemoveLoadingCover();
    }, 4000);
  }

  private showUi() {
    setTimeout(() => {
      this.fakeRenderImageRemoveLoadingCover();
      this.showMainCockpit();

      this.showQuestionCockpit();

      this.showUserDialog();
    }, 10);
  }

  private fakeRenderImageRemoveLoadingCover() {
    const element = document.querySelector('.game-main') as HTMLElement;
    if (element) {
      element.style.backgroundImage = `url(${"cockpit/MockGameBackground.jpg"})`;
      element.style.backgroundSize = 'cover';
      element.style.backgroundPosition = 'center';
    }
    this.gwtAngularService.gwtAngularFacade.screenCover.removeLoadingCover();
  }

  private showMainCockpit() {
    this.gwtAngularService.gwtAngularFacade.mainCockpit.showRadar(RadarState.NO_POWER);
    this.gwtAngularService.gwtAngularFacade.mainCockpit.displayXps(5, 20);
    this.gwtAngularService.gwtAngularFacade.mainCockpit.displayLevel(1)
    this.gwtAngularService.gwtAngularFacade.mainCockpit.displayEnergy(0, 1);
    this.gwtAngularService.gwtAngularFacade.mainCockpit.show()
  }

  private showQuestionCockpit() {
    this.gwtAngularService.gwtAngularFacade.questCockpit.showQuestSideBar(new class implements QuestConfig {
      getId(): number {
        return 0;
      }

      getInternalName(): string {
        return '';
      }

      getTipConfig(): TipConfig | null {
        // return new class implements TipConfig {
        //   getTipString(): Tip {
        //     return Tip.BUILD;
        //   }
        //
        //   getActorItemTypeId(): number {
        //     return 12;
        //   }
        //
        // };
        return null;
      }

      getConditionConfig(): ConditionConfig {
        return new class implements ConditionConfig {
          getComparisonConfig(): ComparisonConfig {
            return new class implements ComparisonConfig {
              getPlaceConfig(): PlaceConfig | null {
                throw new Error("Method not implemented.");
              }

              getCount(): number | null {
                return 10;
              }

              toTypeCountAngular(): number[][] {
                return [[1, 2]]
              }

              getTimeSeconds(): number | null {
                return null;
              }
            };
          }

          getConditionTrigger(): ConditionTrigger {
            return ConditionTrigger.SYNC_ITEM_CREATED;
          }
        }
      }

      // getConditionConfig(): ConditionConfig {
      //   return new class implements ConditionConfig {
      //     getComparisonConfig(): ComparisonConfig {
      //       return new class implements ComparisonConfig {
      //         getCount(): number | null {
      //           return 10;
      //         }
      //
      //         toTypeCountAngular(): number[][] {
      //           return [[1, 2]]
      //         }
      //
      //         getTimeSeconds(): number | null {
      //           return null;
      //         }
      //       };
      //     }
      //
      //     getConditionTrigger(): ConditionTrigger {
      //       return ConditionTrigger.HARVEST;
      //     }
      //   }
      // }
    }, true)

    this.gwtAngularService.gwtAngularFacade.questCockpit.onQuestProgress(new class implements QuestProgressInfo {
      getBotBasesInformation(): string | null {
        return null;
      }

      getCount(): number | null {
        return 2;
      }

      getSecondsRemaining(): number | null {
        return 25;
      }

      toTypeCountAngular(): number[][] {
        return [[1, 2], [2, 2]];
      }
    });
  }

  // --------------------------------------- old ---------------------------------------

  gameUiControl: GameUiControl = new class implements GameUiControl {
    getColdGameUiContext(): ColdGameUiContext {
        return {
          getAudioConfig() { return null; },
          getInGameQuestVisualConfig() { return null as any; }
        };
    }
    getPlanetConfig(): PlanetConfig {
      return new class implements PlanetConfig {
        getSize(): DecimalPosition {
          return GwtInstance.newDecimalPosition(320, 320);
        }

        getId(): number {
          return 117;
        }

        getHouseSpace(): number {
          return 10;
        }

        getMaxRazarion(): number {
          return 100000;
        }

        getInternalName(): string {
          return 'Planet 1';
        }

        isPvp(): boolean {
          return false;
        }

        imitation4ItemType(itemTypeId: number): number {
          return 5;
        }
      };
    }

    getMyLimitation4ItemType(itemTypeId: number): number {
      return 5;
    }

    isSellSuppressed(): boolean {
      return false;
    }
  };

  inputService: InputService = new class implements InputService {
    onViewFieldChanged(bottomLeftX: number, bottomLeftY: number, bottomRightX: number, bottomRightY: number, topRightX: number, topRightY: number, topLeftX: number, topLeftY: number): void {
      // console.info("onViewFieldChanged()");
    }
  };

  statusProvider: StatusProvider = new class implements StatusProvider {

    getClientAlarms(): Alarm[] {
      return [];
    }

    requestServerAlarms(): Promise<Alarm[]> {
      throw new Error("Method not implemented.");
    }
  };

  inGameQuestVisualizationService: InGameQuestVisualizationService = new class implements InGameQuestVisualizationService {
    setVisible(visible: boolean): void {
    }
    getActiveQuestPlaceConfig(): PlaceConfig | null {
      return null;
    }
  };

  loadMockStaticGameConfig(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.http.get<TerrainTile[]>("/gwt-mock/static-game-config").subscribe((value: any) => {
        staticGameConfigJson = value;
        resolve(value);
      });
    });
  }

  mockTerrainTypeService(): TerrainTypeService {
    return new class implements TerrainTypeService {
      calculateGroundHeight(slopeConfigId: number): number {
        return 1;
      }

      getTerrainObjectConfig(terrainObjectConfigId: number): TerrainObjectConfig {
        let terrainObjectConfig: TerrainObjectConfig | null = null;
        staticGameConfigJson.terrainObjectConfigs.forEach((terrainObjectConfigJson: any) => {
          if (terrainObjectConfigJson.id != terrainObjectConfigId) {
            return;
          }
          terrainObjectConfig = new class implements TerrainObjectConfig {
            getModel3DId(): number {
              return terrainObjectConfigJson.model3DId;
            }

            toString(): string {
              return `${terrainObjectConfigJson.internalName} '${terrainObjectConfigJson.id}'`;
            }

            getId(): number {
              return terrainObjectConfigJson.id;
            }

            getInternalName(): string {
              return terrainObjectConfigJson.internalName;
            }

            getRadius(): number {
              return terrainObjectConfigJson.radius;
            }

            setRadius(radius: number): void {
            }

          }
          return
        });
        if (terrainObjectConfig !== null) {
          return terrainObjectConfig;
        } else {
          throw new Error(`No TerrainObjectConfig for id ${terrainObjectConfigId}`);
        }
      }

      getGroundConfig(groundConfigId: number): GroundConfig {
        let groundConfig: GroundConfig | null = null;
        staticGameConfigJson.groundConfigs.forEach((groundConfigJson: any) => {
          if (groundConfigJson.id != groundConfigId) {
            return;
          }
          groundConfig = new class implements GroundConfig {
            _groundConfigJson: any = groundConfigJson;

            getId(): number {
              return this._groundConfigJson.id
            }

            getInternalName(): string {
              return this._groundConfigJson.internalName
            }

            getGroundBabylonMaterialId(): number {
              return this._groundConfigJson.groundBabylonMaterialId;
            }

            getWaterBabylonMaterialId(): number {
              return this._groundConfigJson.waterBabylonMaterialId;
            }

            getUnderWaterBabylonMaterialId(): number {
              return this._groundConfigJson.underWaterBabylonMaterialId;
            }

            getAsphaltBabylonMaterialId(): number {
              return this._groundConfigJson.asphaltBabylonMaterialId;
            }

          }
          return
        });
        if (groundConfig !== null) {
          return groundConfig;
        } else {
          throw new Error(`No GroundConfig for id ${groundConfigId}`);
        }
      }
    }
  };

  mockItemTypeService(): ItemTypeService {
    return new class implements ItemTypeService {
      getBaseItemTypeAngular(baseItemTypeId: number): BaseItemType {
        return new class implements BaseItemType {
          getName(): string {
            return `BaseItemType '${baseItemTypeId}'`;
          }

          getDescription(): string {
            return "";
          }

          getBuilderType(): BuilderType | null {
            return null;
          }

          getHarvesterType(): HarvesterType | null {
            return null;
          }

          getId(): number {
            return baseItemTypeId;
          }

          getInternalName(): string {
            return this.getName();
          }

          getModel3DId(): number | null {
            return null;
          }

          getExplosionParticleId(): number | null {
            throw new Error('Method not implemented.');
          }

          getExplosionAudioItemConfigId(): number | null {
            return null;
          }

          getPhysicalAreaConfig(): PhysicalAreaConfig {
            return new class implements PhysicalAreaConfig {
              getRadius(): number {
                return 3;
              }

              getTerrainType(): TerrainType {
                return TerrainType.LAND;
              }

              fulfilledMovable(): boolean {
                return true;
              }

              isFixVerticalNorm(): boolean {
                return false;
              }
            };
          }

          getWeaponType(): WeaponType | null {
            return null;
          }

          getItemContainerType(): ItemContainerType | null {
            return null;
          }

          getFactoryType(): FactoryType | null {
            return null;
          }

          getThumbnail(): number | null {
            return null;
          }

          getPrice(): number {
            return 100;
          }

          getConsumingHouseSpace(): number {
            return 1;
          }

          getSpawnAudioId(): number | null {
            return null;
          }

          getBuildArmAudioId(): number | null {
            return null;
          }

          getDriveAudioId(): number | null {
            return null;
          }

          getHarvestAudioId(): number | null {
            return null;
          }

          getGroundDecalRadius(): number {
            return 0;
          }

          getBuildAudioId(): number | null {
            return null;
          }
        }
      }

      getResourceItemTypeAngular(resourceItemTypeId: number): ResourceItemType {
        return new class implements ResourceItemType {
          getId(): number {
            return 0;
          }

          getInternalName(): string {
            return "";
          }

          getName(): string {
            return "";
          }

          getDescription(): string {
            return "";
          }

          getModel3DId(): number | null {
            return null;
          }

          getRadius(): number {
            return 0;
          }

          isFixVerticalNorm(): boolean {
            return false;
          }

          getAmount(): number {
            return 0;
          }

          getThumbnail(): number | null {
            return null;
          }
        }
      }

      getAllBaseItemTypes(): BaseItemType[] {
        return [];
      }
    }
  }

  mockInventoryTypeService(): InventoryTypeService {
    const mockI18n = (text: string): I18nString => new class implements I18nString {
      getString(): string {
        return text;
      }
    };
    const mockInventoryItem = (id: number): InventoryItem => new class implements InventoryItem {
      getId(): number {
        return id;
      }

      getInternalName(): string {
        return "Viper Pack";
      }

      getI18nName(): I18nString {
        return mockI18n("Viper Pack");
      }

      getRazarion(): number | null {
        return null;
      }

      getBaseItemTypeId(): number | null {
        return 1;
      }

      getBaseItemTypeCount(): number {
        return 2;
      }

      getImageId(): number | null {
        return 36;
      }

      getCrystalCost(): number | null {
        return 5;
      }

      getInventoryArtifactCosts(): InventoryArtifactCount[] {
        return [];
      }
    };
    const mockInventoryArtifact = (id: number): InventoryArtifact => new class implements InventoryArtifact {
      getId(): number {
        return id;
      }

      getInternalName(): string {
        return "Crystal Shard";
      }

      getI18nName(): I18nString {
        return mockI18n("Crystal Shard");
      }

      getImageId(): number | null {
        return 36;
      }

      getRareness(): string | null {
        return "RARE";
      }

      getHtmlColor(): string {
        return "#1273d2";
      }

      getCrystalCost(): number | null {
        return 3;
      }
    };
    return new class implements InventoryTypeService {
      getInventoryItem(id: number): InventoryItem {
        return mockInventoryItem(id);
      }

      getInventoryArtifact(id: number): InventoryArtifact {
        return mockInventoryArtifact(id);
      }

      getInventoryItems(): InventoryItem[] {
        return [mockInventoryItem(1)];
      }

      getInventoryArtifacts(): InventoryArtifact[] {
        return [mockInventoryArtifact(1)];
      }
    }
  };

  mockBaseItemUiService: BaseItemUiService = new class implements BaseItemUiService {
    getNearestEnemyPosition(fromX: number, fromY: number, enemyItemTypeId: number, enemyItemTypeIdUsed: boolean): Vertex | null {
        throw new Error("Method not implemented.");
    }

    getVisibleNativeSyncBaseItemTickInfos(bottomLeft: DecimalPosition, topRight: DecimalPosition): NativeSyncBaseItemTickInfo[] {
      return [
        {
          id: 1,
          itemTypeId: 1,
          x: 50,
          y: 60,
          baseId: 1
        }
      ];
    }

    getMyOwnSyncItemTickInfos(): NativeSyncBaseItemTickInfo[] {
      return [];
    }

    getTipItemStates(_enemyItemTypeId: number): TipItemState[] {
      return [];
    }

    getNearestForeignBuildingPosition(_x: number, _y: number): DecimalPosition | null {
      return null;
    }

    diplomacy4SyncBaseItem(nativeSyncBaseItemTickInfo: NativeSyncBaseItemTickInfo): Diplomacy {
      return Diplomacy.OWN;
    }

    getBases(): PlayerBaseDto[] {
      return [
        {
          getName() {
            return "Base 1"
          },

          getBaseId(): number {
            return 1;
          },

          getCharacter(): Character {
            return Character.HUMAN
          },

          /** Two days old, so the age column in the base management shows something to look at. */
          getCreatedMillis(): number {
            return Date.now() - 2 * 24 * 60 * 60 * 1000;
          }

        }
      ];
    }

    getMyItemCount(itemTypeId: number): number {
      return 0;
    }

    /** Non-zero, so the unit column in the base management shows something to look at. */
    getBaseItemCount(baseId: number): number {
      return 7;
    }

    getResources(): number {
      return 500;
    }

    getUsedHouseSpace(): number {
      return 3;
    }

    getHouseSpace(): number {
      return 5;
    }
  }

  readonly TILE_X_COUNT = 2;
  readonly TILE_Y_COUNT = 2;

  mockTerrainTile(rendererService: BabylonRenderServiceAccessImpl) {
    fetch('/rest/terrainHeightMap/117', {
      headers: {
        'Content-Type': 'application/octet-stream'
      }
    }).then(response => response.arrayBuffer())
      .then(buffer => {
        const uint16Array = new Uint16Array(buffer);
        for (let x = 0; x < this.TILE_X_COUNT; x++) {
          for (let y = 0; y < this.TILE_Y_COUNT; y++) {
            let terrainTileIndex: Index = GwtInstance.newIndex(x, y)
            let heightMap = this.setupHeightMap(terrainTileIndex, uint16Array);

            const terrainTile = new class implements TerrainTile {
              getGroundHeightMap(): Uint16Array {
                return heightMap;
              }

              getGroundRelief(): Uint16Array | null {
                return null;
              }

              getGroundConfigId(): number {
                return 252;
              }

              getTerrainTileObjectLists(): TerrainTileObjectList[] {
                if (x == 0 && y == 0) {
                  return [
                    {
                      terrainObjectConfigId: 114,
                      terrainObjectModels: [
                        {
                          terrainObjectId: 1,
                          position: GwtInstance.newVertex(58, 18, 2),
                          scale: null,
                          rotation: null,
                        }
                      ]
                    },
                    {
                      terrainObjectConfigId: 110,
                      terrainObjectModels: [
                        {
                          terrainObjectId: 2,
                          position: GwtInstance.newVertex(58, 28, 2),
                          scale: null,
                          rotation: null,
                        }
                      ]
                    }
                  ];
                } else {
                  return [];
                }
              }

              getBabylonDecals(): BabylonDecal[] {
                return [{
                  babylonMaterialId: 11,
                  xPos: 28,
                  yPos: 19,
                  xSize: 21,
                  ySize: 21
                }];
              }

              getBotGrounds(): BotGround[] {
                const positions = [];
                for (let x = 0; x < 5; x++) {
                  for (let y = 0; y < 5; y++) {
                    positions.push(GwtInstance.newDecimalPosition(64 + x * 4, 30 + y * 4))
                  }
                }
                const botGround = {
                  height: 0.6,
                  positions: positions,
                  botGroundSlopeBoxes: []
                }

                return [botGround];
              }

              getIndex(): Index {
                return new class implements Index {
                  add(deltaX: number, deltaY: number): Index {
                    throw GwtInstance.newIndex(this.getX() + deltaX, this.getY() + deltaY);
                  }

                  getX(): number {
                    return x;
                  }

                  getY(): number {
                    return y;
                  }

                  toString(): string {
                    return `${x}:${y}`;
                  }
                }
              }
            }
            const babylonTerrainTile: BabylonTerrainTile = rendererService.createTerrainTile(terrainTile);
            displayMockTerrainTile.push(babylonTerrainTile);
            babylonTerrainTile.addToScene();
          }
        }
      })
      .catch(error => console.error('Error:', error));
  }

  // Copied from com.btxtech.common.ClientNativeTerrainShapeAccess.createTileGroundHeightMap()
  private setupHeightMap(terrainTileIndex: Index, terrainHeightMap: Uint16Array): Uint16Array {
    let tileHeightMapStart = this.getTileHeightMapStart(terrainTileIndex);
    let nextXTileHeightMapStart = this.getTileHeightMapStart(terrainTileIndex.add(1, 0));
    let nextYTileHeightMapStart = this.getTileHeightMapStart(terrainTileIndex.add(0, 1));
    let nextXYTileHeightMapStart = this.getTileHeightMapStart(terrainTileIndex.add(1, 1));

    let resultArray = new Uint16Array((BabylonTerrainTileImpl.NODE_X_COUNT + 1) * (BabylonTerrainTileImpl.NODE_Y_COUNT + 1));

    for (let i = 0; i < BabylonTerrainTileImpl.NODE_Y_COUNT; i++) {
      let sourceYOffset = i * BabylonTerrainTileImpl.NODE_X_COUNT;
      let sourceHeightMapStart = tileHeightMapStart + sourceYOffset;
      let sourceHeightMapEnd = sourceHeightMapStart + BabylonTerrainTileImpl.NODE_X_COUNT;
      let destHeightMapStart = i * (BabylonTerrainTileImpl.NODE_X_COUNT + 1);
      try {
        let arrayBufferView = terrainHeightMap.slice(sourceHeightMapStart, sourceHeightMapEnd);
        resultArray.set(arrayBufferView, destHeightMapStart);
        // Add from next X tile
        let sourceNextTileHeightMapStart;
        if (terrainTileIndex.getX() + 1 < this.TILE_X_COUNT) {
          // Inside
          sourceNextTileHeightMapStart = nextXTileHeightMapStart + sourceYOffset;
        } else {
          // Outside
          sourceNextTileHeightMapStart = sourceHeightMapEnd + 1;
        }
        let arrayBufferViewEast = terrainHeightMap.slice(sourceNextTileHeightMapStart, sourceNextTileHeightMapStart + 1);
        resultArray.set(arrayBufferViewEast, destHeightMapStart + BabylonTerrainTileImpl.NODE_X_COUNT);

        // Add last north row with next values
        if (i == BabylonTerrainTileImpl.NODE_Y_COUNT - 1) {
          if (terrainTileIndex.getY() + 1 < this.TILE_Y_COUNT) {
            let arrayBufferViewEastNorth = terrainHeightMap.slice(nextYTileHeightMapStart, nextYTileHeightMapStart + BabylonTerrainTileImpl.NODE_X_COUNT);
            resultArray.set(arrayBufferViewEastNorth, destHeightMapStart + BabylonTerrainTileImpl.NODE_X_COUNT + 1);
            // Add from next X tile
            if (terrainTileIndex.getX() + 1 < this.TILE_X_COUNT) {
              // Inside
              sourceNextTileHeightMapStart = nextXYTileHeightMapStart;
            } else {
              // Outside
              sourceNextTileHeightMapStart = nextYTileHeightMapStart + BabylonTerrainTileImpl.NODE_X_COUNT + 1;
            }
            let arrayBufferViewNorthEast = terrainHeightMap.slice(sourceNextTileHeightMapStart, sourceNextTileHeightMapStart + 1);
            resultArray.set(arrayBufferViewNorthEast, destHeightMapStart + BabylonTerrainTileImpl.NODE_X_COUNT + 1 + BabylonTerrainTileImpl.NODE_X_COUNT);
          } else {
            resultArray.set(arrayBufferView, destHeightMapStart + BabylonTerrainTileImpl.NODE_X_COUNT + 1);
            // Add from next X tile
            if (terrainTileIndex.getX() + 1 < this.TILE_X_COUNT) {
              // Inside
              sourceNextTileHeightMapStart = nextXTileHeightMapStart + sourceYOffset;
            } else {
              // Outside
              sourceNextTileHeightMapStart = sourceHeightMapEnd;
            }
            let arrayBufferViewNorthEast = terrainHeightMap.slice(sourceNextTileHeightMapStart, sourceNextTileHeightMapStart + 1);
            resultArray.set(arrayBufferViewNorthEast, destHeightMapStart + BabylonTerrainTileImpl.NODE_X_COUNT + 1 + BabylonTerrainTileImpl.NODE_X_COUNT);
          }
        }
      } catch (error) {
        console.warn(error)
      }
    }
    return resultArray;
  }

  private getTileHeightMapStart(terrainTileIndex: Index): number {
    return terrainTileIndex.getY() * (this.TILE_X_COUNT * BabylonTerrainTileImpl.TILE_NODE_SIZE) + terrainTileIndex.getX() * BabylonTerrainTileImpl.TILE_NODE_SIZE;
  }

  mockGameCommandService(): GameCommandService {
    return new class implements GameCommandService {
      moveCmd(itemIds: number[], x: number, y: number): void {
        console.info("GameCommandService.moveCmd", itemIds, x, y);
      }

      attackCmd(itemIds: number[], targetId: number): void {
        console.info("GameCommandService.attackCmd", itemIds, targetId);
      }

      harvestCmd(itemIds: number[], resourceId: number): void {
        console.info("GameCommandService.harvestCmd", itemIds, resourceId);
      }

      pickBoxCmd(itemIds: number[], boxId: number): void {
        console.info("GameCommandService.pickBoxCmd", itemIds, boxId);
      }

      loadContainerCmd(itemIds: number[], containerId: number): void {
        console.info("GameCommandService.loadContainerCmd", itemIds, containerId);
      }

      finalizeBuildCmd(itemIds: number[], toBeFinalizedId: number): void {
        console.info("GameCommandService.finalizeBuildCmd", itemIds, toBeFinalizedId);
      }

      setMoveCommandAckCallback(callback: () => void): void {
        console.info("GameCommandService.setMoveCommandAckCallback");
      }
    }
  }

  private showEditor() {
    setTimeout(() => {
      this.fakeRenderImageRemoveLoadingCover();
      // this.gameComponent.addEditorModel(new EditorModel("Level editor", LevelEditorComponent));
      // this.gameComponent.addEditorModel(new EditorModel("Start region editor", ServerStartRegionComponent));
      // this.gameComponent.addEditorModel(new EditorModel("???", GeneratedCrudContainerComponent, GltfEditorComponent));
      this.gameComponent.addEditorModel(new EditorModel("Terrain Editor", TerrainEditorComponent));
    }, 100);
  }
}

