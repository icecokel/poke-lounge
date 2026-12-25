import type { BattleUiStore } from "@/components/poke-lounge/runtime/game/battle/battle-ui-store";
import type { GameStateStore } from "@/features/poke-lounge/contracts/game-state";
import type { LeagueSaveStorage } from "./league-save";

export interface GrowthSession {
  storage: LeagueSaveStorage;
  store: GameStateStore;
  battle: BattleUiStore;
  initialSaveTrigger: "checkpoint" | "resolve";
}
