import { playBattleTransitionSound } from "../battle/battle-audio";
import { getBattleIntroDurationMs } from "../battle/battle-intro";
import type { PlayerFacing } from "../network/local-preview-room";
import type { PlayerPosition } from "../player/player-types";
import {
  calculateOccupiedPartyAverageLevel,
  type GameStateStore,
  type LocalPlayerState,
} from "../state/game-state-store";
import { FIELD_MAP, playerFeet, resolveFieldEncounterAreaId } from "../world/field-map";
import {
  FISHING_BITE_MESSAGE,
  FISHING_BITE_MESSAGE_MS,
  FISHING_BITE_RATE,
  FISHING_CAST_MESSAGE,
  FISHING_MISS_MESSAGE,
  FISHING_MISS_MESSAGE_MS,
  findFishingTile,
  rollFishingWaitMs,
} from "../world/fishing";
import { isTallGrassStep } from "../world/tall-grass";
import {
  consumeCompletedTileSteps,
  createTileStepTracker,
  type CompletedTileStep,
  type TileCoordinate,
  type TileStepTracker,
} from "../world/tile-steps";
import {
  selectWildEncounterConfig,
  type WildEncounterConfig,
} from "../world/wild-encounter-tables";
import {
  createWildEncounterLevelRange,
  rollWildEncounter,
  type WildBattleStartInput,
  type WildEncounterLevelRange,
  type WildEncounterMethod,
  type WildEncounterSlot,
} from "../world/wild-encounters";

export interface WorldSceneEncounters {
  afterMovement(completedSteps?: readonly CompletedTileStep[]): void;
  destroy(): void;
}

export interface WorldSceneEncounterController extends WorldSceneEncounters {
  initialize(position: { x: number; y: number }): void;
  isBattleIntroPlaying(): boolean;
  /** Whether the trainer stands beside water and is free to cast. */
  canFish(): boolean;
  startFishing(): void;
  /** True from the cast until the line comes back empty or the battle starts. */
  isFishing(): boolean;
  cancelForTournament(): void;
  /** Without the animation the callback still runs later, never inside the caller. */
  playBattleIntroTransition(onComplete: () => void, options?: { animate?: boolean }): void;
}

export interface WorldSceneEncountersDependencies {
  gameStateStore: GameStateStore;
  getPlayerPosition(): { x: number; y: number } | null;
  getPlayerFacing(): PlayerFacing;
  hasTallGrassAt(tile: TileCoordinate): boolean;
  hasFishingAt(tile: TileCoordinate): boolean;
  showFieldMessage(text: string | null): void;
  getEncounterTableData(): unknown;
  getPokemonData(): unknown;
  persistPlayerPosition(position: PlayerPosition): void;
  delay(ms: number, onComplete: () => void): void;
  startBattle(data: object): void;
}

export function createWorldSceneEncounters(
  dependencies: WorldSceneEncountersDependencies,
): WorldSceneEncounterController {
  return new DefaultWorldSceneEncounters(dependencies);
}

class DefaultWorldSceneEncounters implements WorldSceneEncounterController {
  private stepTracker: TileStepTracker | null = null;
  private encounterLocked = false;
  private battleIntroPlaying = false;
  private fishing = false;
  private lifecycleGeneration = 0;
  private readonly wildEncounterConfigCache = new Map<string, WildEncounterConfig | undefined>();

  constructor(private readonly dependencies: WorldSceneEncountersDependencies) {}

  initialize(position: { x: number; y: number }): void {
    this.stopFishing();
    this.lifecycleGeneration += 1;
    this.stepTracker = createTileStepTracker(playerFeet(position));
    this.encounterLocked = false;
    this.battleIntroPlaying = false;
    this.wildEncounterConfigCache.clear();
  }

  afterMovement(completedSteps?: readonly CompletedTileStep[]): void {
    const position = this.dependencies.getPlayerPosition();

    if (!position || !this.stepTracker || this.encounterLocked) {
      return;
    }

    const feet = playerFeet(position);
    const steps = completedSteps ?? consumeCompletedTileSteps(this.stepTracker, feet);
    if (completedSteps) this.stepTracker.currentPosition = feet;

    if (!hasBattleCapablePartyPokemon(this.dependencies.gameStateStore.getCurrentLocalPlayer())) {
      return;
    }

    for (const step of steps) {
      if (!isTallGrassStep(step, this.dependencies.hasTallGrassAt)) {
        continue;
      }

      const tileSize = this.stepTracker.tileSize;
      const encounter = rollWildEncounter({
        ...this.getWildEncounterLevelRangeInput(),
        ...this.getWildEncounterConfigInput({
          x: (step.to.x + 0.5) * tileSize,
          y: (step.to.y + 0.5) * tileSize,
        }),
        method: "grass",
        mapKey: FIELD_MAP.key,
        step,
        random: () => Math.random(),
      });

      if (encounter) {
        this.startWildBattle({
          encounter,
          x: Math.round(position.x),
          y: Math.round(position.y),
          facing: this.dependencies.getPlayerFacing(),
        });
        return;
      }
    }
  }

  isBattleIntroPlaying(): boolean {
    return this.battleIntroPlaying;
  }

  canFish(): boolean {
    return (
      !this.encounterLocked &&
      this.findFishingTile() !== null &&
      hasBattleCapablePartyPokemon(this.dependencies.gameStateStore.getCurrentLocalPlayer())
    );
  }

  isFishing(): boolean {
    return this.fishing;
  }

  startFishing(): void {
    const position = this.dependencies.getPlayerPosition();
    const water = this.findFishingTile();
    if (!position || !water || !this.stepTracker || !this.canFish()) {
      return;
    }

    const lifecycleGeneration = this.lifecycleGeneration;
    const current = () => this.lifecycleGeneration === lifecycleGeneration && this.fishing;
    const tileSize = this.stepTracker.tileSize;
    this.encounterLocked = true;
    this.fishing = true;
    this.dependencies.showFieldMessage(FISHING_CAST_MESSAGE);
    this.dependencies.delay(rollFishingWaitMs(Math.random), () => {
      if (!current()) return;
      const shore = {
        x: Math.floor(position.x / tileSize),
        y: Math.floor(position.y / tileSize),
      };
      // Only the fishing table: without one, nothing lives in this water.
      const slots = this.getWildEncounterConfigInput(position, "fishing").slots ?? [];
      const encounter =
        slots.length > 0 && Math.random() < FISHING_BITE_RATE
          ? rollWildEncounter({
              ...this.getWildEncounterLevelRangeInput(),
              slots,
              rate: 1,
              method: "fishing",
              mapKey: FIELD_MAP.key,
              step: { from: shore, to: water },
              random: () => Math.random(),
            })
          : null;
      this.dependencies.showFieldMessage(encounter ? FISHING_BITE_MESSAGE : FISHING_MISS_MESSAGE);
      this.dependencies.delay(encounter ? FISHING_BITE_MESSAGE_MS : FISHING_MISS_MESSAGE_MS, () => {
        if (!current()) return;
        this.fishing = false;
        this.encounterLocked = false;
        this.dependencies.showFieldMessage(null);
        if (encounter) {
          this.startWildBattle({
            encounter,
            x: Math.round(position.x),
            y: Math.round(position.y),
            facing: this.dependencies.getPlayerFacing(),
          });
        }
      });
    });
  }

  private findFishingTile(): TileCoordinate | null {
    const position = this.dependencies.getPlayerPosition();
    if (!position || !this.stepTracker) return null;
    return findFishingTile(
      position,
      this.dependencies.getPlayerFacing(),
      this.stepTracker.tileSize,
      this.dependencies.hasFishingAt,
    );
  }

  private stopFishing(): void {
    if (!this.fishing) return;
    this.fishing = false;
    this.dependencies.showFieldMessage(null);
  }

  playBattleIntroTransition(onComplete: () => void, { animate = true } = {}): void {
    const lifecycleGeneration = this.lifecycleGeneration;

    this.battleIntroPlaying = true;
    if (animate) playBattleTransitionSound();
    this.dependencies.delay(
      animate ? getBattleIntroDurationMs() : 0,
      function callback(this: DefaultWorldSceneEncounters): void {
        if (this.lifecycleGeneration !== lifecycleGeneration || !this.battleIntroPlaying) {
          return;
        }

        onComplete();
      }.bind(this),
    );
  }

  cancelForTournament(): void {
    this.stopFishing();
    this.lifecycleGeneration += 1;
    this.battleIntroPlaying = false;
    this.encounterLocked = true;
  }

  destroy(): void {
    this.stopFishing();
    this.lifecycleGeneration += 1;
    this.stepTracker = null;
    this.encounterLocked = false;
    this.battleIntroPlaying = false;
    this.wildEncounterConfigCache.clear();
  }

  private getWildEncounterLevelRangeInput(): { levelRange?: WildEncounterLevelRange } {
    const averageLevel = calculateOccupiedPartyAverageLevel(
      this.dependencies.gameStateStore.getCurrentLocalPlayer().party,
    );

    return averageLevel === null ? {} : { levelRange: createWildEncounterLevelRange(averageLevel) };
  }

  private getWildEncounterConfigInput(
    position: { x: number; y: number },
    method: WildEncounterMethod = "grass",
  ): {
    rate?: number;
    slots?: ReadonlyArray<WildEncounterSlot>;
  } {
    const areaId = resolveFieldEncounterAreaId(position);
    const configCacheKey = `${method}:${areaId ?? ""}`;
    let config = this.wildEncounterConfigCache.get(configCacheKey);

    if (!this.wildEncounterConfigCache.has(configCacheKey)) {
      config = selectWildEncounterConfig(
        this.dependencies.getEncounterTableData(),
        FIELD_MAP.key,
        areaId,
        this.dependencies.getPokemonData(),
        method,
      );
      this.wildEncounterConfigCache.set(configCacheKey, config);
    }

    return {
      ...(config?.encounterRate !== undefined ? { rate: config.encounterRate } : {}),
      ...(config?.slots ? { slots: config.slots } : {}),
    };
  }

  private startWildBattle({ encounter, facing, x, y }: WildBattleStartInput): void {
    if (!hasBattleCapablePartyPokemon(this.dependencies.gameStateStore.getCurrentLocalPlayer())) {
      return;
    }

    this.encounterLocked = true;
    this.dependencies.persistPlayerPosition({
      mapKey: FIELD_MAP.key,
      x,
      y,
      facing,
    });
    const battleData = {
      battleKind: "wild",
      encounter,
      returnToWorld: {
        mapKey: FIELD_MAP.key,
        x,
        y,
        facing,
      },
    } as const;

    this.playBattleIntroTransition(
      function callback(this: DefaultWorldSceneEncounters): void {
        this.dependencies.startBattle(battleData);
      }.bind(this),
    );
  }
}

function hasBattleCapablePartyPokemon(player: LocalPlayerState): boolean {
  return player.party.some(function testItem(slot) {
    const pokemon = slot.pokemon;

    if (!pokemon || pokemon.status === "fainted") {
      return false;
    }

    if (typeof pokemon.currentHp === "number" && pokemon.currentHp <= 0) {
      return false;
    }

    return true;
  });
}
