import type {
  CompetitivePartyInput,
  NormalizedCompetitiveParty,
} from "@poke-lounge/battle/competitive-party";
import type {
  PendingMoveLearning,
  PostBattleProgression,
} from "@/features/poke-lounge/application/battle/plan-battle-progression";
import {
  persistTournamentRewardParty,
  resolveLeagueWildMoveLearning,
  settleBattleToWorld,
  settleLeagueWildBattle,
} from "@/features/poke-lounge/application/battle/settle-battle";
import { recordClientBreadcrumb } from "@/lib/client-diagnostics";
import {
  BATTLE_END_CONFIRM_MESSAGE,
  materializeResolvedWildBattleReward,
} from "../battle/battle-logic";
import type { BattleReturnToWorld, BattleScreenState } from "../battle/battle-types";
import {
  formatCaptureSentToBoxMessage,
  MOVE_CHOICE_OVERTAKEN_MESSAGE,
} from "../i18n/runtime-game-localization";
import { createCompetitivePartySnapshot } from "../network/competitive-party-snapshot";
import type { MultiplayerRoom } from "../network/local-preview-room";
import type { GameStateStore } from "../state/game-state-store";
import { dispatchPokeLoungeNotice } from "../ui/poke-lounge-ui-events";
import { FIELD_MAP } from "../world/field-map";
import type { CompetitiveBattleLaunchKey } from "./competitive-battle-launch";

type SavedWildResult = ReturnType<typeof settleLeagueWildBattle>;

interface TournamentProgressionSave {
  party: CompetitivePartyInput;
  saved: Promise<NormalizedCompetitiveParty>;
}

interface BattleSceneSettlementDependencies {
  gameStateStore: GameStateStore;
  multiplayerRoom?: MultiplayerRoom;
  ownerDocument: Document;
  applyMoveLearning(state: BattleScreenState): BattleScreenState;
  /** Replaces the state without rendering it. */
  assignState(nextState: BattleScreenState): void;
  getState(): BattleScreenState;
  isAuthoritative(): boolean;
  needsWildPartySync(): boolean;
  planMoveLearning(state: BattleScreenState): PostBattleProgression | null;
  /** True when a decided wild battle must be saved before its messages finish. */
  savesResolvedWildBattles(): boolean;
}

/** Owns what a finished battle has already saved, so no result is settled or sent twice. */
export class BattleSceneSettlement {
  private localResultSettled = false;
  private savedWildSettlement: SavedWildResult | null = null;
  private plannedWildProgression: PostBattleProgression | null = null;
  private pendingTournamentReturnKey: CompetitiveBattleLaunchKey | undefined;
  private tournamentProgressionSave: TournamentProgressionSave | null = null;

  constructor(private readonly dependencies: BattleSceneSettlementDependencies) {}

  get savedWildResult(): SavedWildResult | null {
    return this.savedWildSettlement;
  }

  get savedWildProgression(): PostBattleProgression | null {
    return this.plannedWildProgression;
  }

  get tournamentReturnKey(): CompetitiveBattleLaunchKey | undefined {
    return this.pendingTournamentReturnKey;
  }

  reset(): void {
    this.localResultSettled = false;
    this.savedWildSettlement = null;
    this.plannedWildProgression = null;
    this.pendingTournamentReturnKey = undefined;
    this.tournamentProgressionSave = null;
  }

  /** Move choices and retries leave without a key, so the first one is kept for them. */
  holdTournamentReturnKey(
    key: CompetitiveBattleLaunchKey | undefined,
  ): CompetitiveBattleLaunchKey | undefined {
    if (key) this.pendingTournamentReturnKey = key;
    return this.pendingTournamentReturnKey;
  }

  settleResolvedWildBattleBeforePreemption(): void {
    const { assignState, getState } = this.dependencies;
    const { battleKind, result, returnToWorld } = getState();
    if (
      this.localResultSettled ||
      this.dependencies.isAuthoritative() ||
      battleKind !== "wild" ||
      !result ||
      !returnToWorld
    )
      return;
    // This guard is set before store notifications can re-enter the scene.
    this.localResultSettled = true;
    assignState(materializeResolvedWildBattleReward(getState()));
    assignState(this.dependencies.applyMoveLearning(getState()));
    const settlement = this.settleWithoutLeaving(getState(), getState().returnToWorld!);
    assignState(settlement.state);
    if (this.dependencies.needsWildPartySync()) this.publishWildParty();
    // The battle ends before its result can be confirmed, so only the field can still tell.
    // A capture gives no experience, so no move choice keeps this battle open.
    if (settlement.boxedPokemon)
      dispatchPokeLoungeNotice(this.dependencies.ownerDocument, {
        message: formatCaptureSentToBoxMessage(settlement.boxedPokemon.name),
        tone: "info",
      });
  }

  saveResolvedLeagueWildBattle(): void {
    const state = this.dependencies.getState();
    if (
      !this.dependencies.savesResolvedWildBattles() ||
      this.localResultSettled ||
      state.battleKind !== "wild" ||
      !state.result ||
      !state.returnToWorld
    )
      return;

    // Plan from the pre-battle party, while the visible battle continues through its messages.
    const reward = materializeResolvedWildBattleReward(state);
    const progression = this.dependencies.planMoveLearning({
      ...reward,
      messageQueue: [BATTLE_END_CONFIRM_MESSAGE],
    });
    this.plannedWildProgression = progression;
    this.localResultSettled = true;
    this.savedWildSettlement = settleLeagueWildBattle({
      state: progression?.state ?? reward,
      store: this.dependencies.gameStateStore,
      returnToWorld: state.returnToWorld,
      recoveryPosition: { mapKey: FIELD_MAP.key, ...FIELD_MAP.recoverySpawn },
      pendingMoveLearnings: progression?.pendingMoveLearnings ?? [],
    });
    if (this.savedWildSettlement) recordClientBreadcrumb("league.wild.result.saved");
  }

  /** Adds a move choice to an already saved wild result; other battles save it when they settle. */
  saveWildMoveChoice(pending: PendingMoveLearning, moveIndex: number | null): void {
    if (this.savedWildSettlement)
      resolveLeagueWildMoveLearning(this.dependencies.gameStateStore, pending, moveIndex);
  }

  /** Returns null when the wild result was not saved at the end of the battle. */
  leaveSavedWildBattle(): BattleReturnToWorld | null {
    return this.savedWildSettlement?.destination ?? null;
  }

  settleOnReturn(options: {
    completedCompetitiveBattle: boolean;
    persistPosition: boolean;
    soloChallenge: boolean;
  }): BattleReturnToWorld {
    const settlement = settleBattleToWorld({
      ...options,
      state: this.dependencies.getState(),
      store: this.dependencies.gameStateStore,
      authoritative: this.dependencies.isAuthoritative(),
      recoveryPosition: { mapKey: FIELD_MAP.key, ...FIELD_MAP.recoverySpawn },
      nowMs: Date.now(),
    });
    // No notice for a boxed capture: the result message confirmed before this already told it.
    this.dependencies.assignState(settlement.state);
    this.localResultSettled = true;
    return settlement.destination;
  }

  /** Saves the move choices once, as soon as the last one is made, so slow message reading cannot miss the deadline. */
  saveTournamentProgression(
    completedCompetitiveBattle: CompetitiveBattleLaunchKey,
  ): TournamentProgressionSave {
    if (this.tournamentProgressionSave) return this.tournamentProgressionSave;
    const room = this.dependencies.multiplayerRoom;
    if (!room?.completeTournamentProgression)
      throw new Error("Tournament progression transport is missing");
    const party = this.createTournamentProgressionParty(room.sessionId);
    const progression = {
      party,
      saved: room.completeTournamentProgression(completedCompetitiveBattle.matchId, party),
    };
    // The battle-end confirmation reports a failure and retries with a fresh request.
    progression.saved.catch(() => {
      if (this.tournamentProgressionSave === progression) this.tournamentProgressionSave = null;
    });
    this.tournamentProgressionSave = progression;
    return progression;
  }

  persistTournamentReward(party: CompetitivePartyInput, saved: NormalizedCompetitiveParty): void {
    if (
      party.members.some(
        member =>
          saved.members
            .find(slot => slot.slotIndex === member.slotIndex)
            ?.moves.map(move => move.moveId)
            .join(",") !== member.moves.map(move => move.moveId).join(","),
      )
    ) {
      dispatchPokeLoungeNotice(this.dependencies.ownerDocument, {
        message: MOVE_CHOICE_OVERTAKEN_MESSAGE,
        tone: "info",
      });
    }
    persistTournamentRewardParty(this.dependencies.gameStateStore, saved);
  }

  synchronizeWildMoveChoices(): void {
    const state = this.dependencies.getState();
    if (state.battleKind !== "wild" || !state.returnToWorld || this.savedWildSettlement) return;
    // Gathering can settle the battle before a move is chosen. In that case the field resumes
    // without settleOnReturn, even in a room that has no party publication method.
    if (
      !this.localResultSettled &&
      !this.dependencies.multiplayerRoom?.synchronizePartyForTournament
    )
      return;
    this.dependencies.assignState(this.settleWithoutLeaving(state, state.returnToWorld).state);
    this.publishWildParty();
  }

  private publishWildParty(): void {
    void this.synchronizeParty()?.catch(() => {
      /* The room retains and retries the latest publication. */
    });
  }

  /** Returns null when the room does not keep a party for the tournament. */
  synchronizeParty(): Promise<void> | null {
    const { gameStateStore, multiplayerRoom } = this.dependencies;
    if (!multiplayerRoom?.synchronizePartyForTournament) return null;
    const player = gameStateStore.getCurrentLocalPlayer();
    return multiplayerRoom.synchronizePartyForTournament({
      sessionId: multiplayerRoom.sessionId,
      playerId: player.playerId,
      displayName: player.displayName,
      map: player.position.mapKey,
      ...player.position,
      activePartySlotIndex: player.activePartySlotIndex,
      party: player.party,
    });
  }

  private settleWithoutLeaving(state: BattleScreenState, recoveryPosition: BattleReturnToWorld) {
    return settleBattleToWorld({
      state,
      store: this.dependencies.gameStateStore,
      completedCompetitiveBattle: false,
      authoritative: false,
      persistPosition: false,
      soloChallenge: false,
      recoveryPosition,
      nowMs: Date.now(),
    });
  }

  private createTournamentProgressionParty(sessionId: string): CompetitivePartyInput {
    const player = this.dependencies.gameStateStore.getCurrentLocalPlayer();
    const battleParty = this.dependencies.getState().player.party;
    const party = createCompetitivePartySnapshot({
      sessionId,
      playerId: player.playerId,
      map: player.position.mapKey,
      ...player.position,
      activePartySlotIndex: player.activePartySlotIndex,
      // A capture at the cutoff can settle locally after this match's party was locked.
      party: player.party.filter(slot =>
        battleParty.some(
          battleSlot => battleSlot.slotIndex === slot.slotIndex && battleSlot.pokemon,
        ),
      ),
    });
    party.members = party.members.map(member => {
      const pokemon = battleParty.find(slot => slot.slotIndex === member.slotIndex)?.pokemon;
      if (!pokemon) throw new Error("Tournament reward slot is missing");
      return {
        ...member,
        level: pokemon.level,
        experience: pokemon.experience,
        moves: pokemon.moves.map(move => ({ moveId: move.id, pp: move.maxPp })),
      };
    });
    return party;
  }
}
