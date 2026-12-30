import {
  BATON_PASS_MOVE_ID,
  CHATTER_MOVE_ID,
  getBrokenSubstituteOwner,
  SUBSTITUTE_MOVE_ID,
  TRANSFORM_MOVE_ID,
  type BattleAnimationCue,
  type BattlerForm,
} from "@poke-lounge/battle/battle-presentation";
import { readBattlerForms } from "@poke-lounge/battle/battler-forms";
import type { Gen4Session } from "@poke-lounge/battle/gen4/types";
import { ROM_BATTLE_DESIGN_ASSETS } from "./battle-design";
import {
  BATTLE_POKEMON_FRAME_SIZE,
  getBattlePokemonAlphaBounds,
  getBattlePokemonAssets,
  type BattlePokemonAlphaBounds,
} from "./battle-pokemon-assets";
import type { BattleSpriteRef } from "./battle-types";
import { getBattleEffectTiming, type ActiveBattleEffect } from "./move-animation-model";

type Side = BattleAnimationCue["source"];
const SIDES = ["player", "opponent"] as const satisfies readonly Side[];

export interface BattlerFormChange {
  side: Side;
  before: BattlerForm;
  /** The share of the animation at which the picture changes. */
  at: number;
}

const OWN_FORM: BattlerForm = { substitute: false, speciesId: null };
/**
 * Substitute slides the user out until frame 20 of 40 and the doll in from there. Transform blurs
 * the user first and clears it again in the second half.
 */
const FORM_CHANGE_AT = 0.5;

/** Follows Substitute and Transform through a battle. Display only. */
export function createBattlerFormTracker() {
  let forms: Record<Side, BattlerForm> = { player: OWN_FORM, opponent: OWN_FORM };
  let lastMove: BattleAnimationCue | null = null;
  let settledSession: Gen4Session | undefined;

  return {
    reset(): void {
      forms = { player: OWN_FORM, opponent: OWN_FORM };
      lastMove = null;
      settledSession = undefined;
    },
    /** `speciesIds` are the Pokémon on screen. Returns the change to show during this effect. */
    startEffect(
      cue: BattleAnimationCue,
      speciesIds: Record<Side, number>,
    ): BattlerFormChange | null {
      if (cue.kind !== "move") return null;
      lastMove = cue;
      if (!cue.hit) return null;
      const change = (side: Side, next: Partial<BattlerForm>, at: number): BattlerFormChange => {
        const before = forms[side];
        forms = { ...forms, [side]: { ...before, ...next } };
        return { side, before, at };
      };
      if (cue.moveId === SUBSTITUTE_MOVE_ID)
        return change(cue.source, { substitute: true }, FORM_CHANGE_AT);
      if (cue.moveId === TRANSFORM_MOVE_ID && cue.source !== cue.target)
        return change(
          cue.source,
          { speciesId: forms[cue.target].speciesId ?? speciesIds[cue.target] },
          FORM_CHANGE_AT,
        );
      // While it stands, the doll takes all the damage: this attack has broken it on the way.
      if (
        cue.source !== cue.target &&
        cue.damage > 0 &&
        cue.moveId !== CHATTER_MOVE_ID &&
        forms[cue.target].substitute
      )
        return change(cue.target, { substitute: false }, getBattleEffectTiming(cue).impact);
      return null;
    },
    /** Takes a broken doll away together with its sentence. */
    announce(message: string | undefined, names: Record<Side, string>): void {
      const owner = message ? getBrokenSubstituteOwner(message) : null;
      if (owner === null) return;
      const sides = SIDES.filter(side => forms[side].substitute && names[side] === owner);
      const side = sides.find(candidate => candidate === lastMove?.target) ?? sides[0];
      if (side) forms = { ...forms, [side]: { ...forms[side], substitute: false } };
    },
    /** Baton Pass hands the doll on; every other switch leaves it behind. */
    switchIn(side: Side): void {
      const passed =
        lastMove?.moveId === BATON_PASS_MOVE_ID && lastMove.hit && lastMove.source === side;
      forms = {
        ...forms,
        [side]: { substitute: passed && forms[side].substitute, speciesId: null },
      };
      if (passed) lastMove = null;
    },
    /** Takes over the state at the end of a turn, which also covers what was not shown of it. */
    settle(actual: Record<Side, BattlerForm>): void {
      forms = actual;
    },
    /** The same for a battle run in this browser. A picture changed after its end stays changed. */
    settleSession(session: Gen4Session | undefined): void {
      if (!session || session === settledSession) return;
      const actual = readBattlerForms(session);
      if (!actual) return;
      settledSession = session;
      forms = { player: actual[0], opponent: actual[1] };
    },
    getShown(side: Side, effect: ActiveBattleEffect | null): BattlerForm {
      const change = effect?.formChange;
      const form =
        effect && change?.side === side && effect.progress < change.at
          ? change.before
          : forms[side];
      const isOwnMove =
        effect?.cue.kind === "move" &&
        effect.cue.source === side &&
        effect.cue.moveId !== SUBSTITUTE_MOVE_ID &&
        effect.progress < 1;
      return isOwnMove && form.substitute ? { ...form, substitute: false } : form;
    },
  };
}
export type BattlerFormTracker = ReturnType<typeof createBattlerFormTracker>;

const SUBSTITUTE_SPRITES = {
  player: {
    sprite: createSubstituteSprite(ROM_BATTLE_DESIGN_ASSETS.substituteBack),
    bounds: { x: 19, y: 19, width: 40, height: 45 },
  },
  opponent: {
    sprite: createSubstituteSprite(ROM_BATTLE_DESIGN_ASSETS.substituteFront),
    bounds: { x: 25, y: 25, width: 29, height: 31 },
  },
} as const satisfies Record<Side, { sprite: BattleSpriteRef; bounds: BattlePokemonAlphaBounds }>;

/** The picture to draw and its opaque part, which places it on the ground. */
export function getBattlerFormSprite(
  side: Side,
  ownSprite: BattleSpriteRef,
  form: BattlerForm,
): { sprite: BattleSpriteRef; bounds: BattlePokemonAlphaBounds } {
  if (form.substitute) return SUBSTITUTE_SPRITES[side];
  const sprite =
    form.speciesId === null
      ? ownSprite
      : getBattlePokemonAssets(form.speciesId)[side === "player" ? "back" : "front"];
  return { sprite, bounds: getBattlePokemonAlphaBounds(sprite) };
}

function createSubstituteSprite({ key, path }: { key: string; path: string }): BattleSpriteRef {
  return { assetKey: key, path, frame: 0, columns: 1, rows: 1, ...BATTLE_POKEMON_FRAME_SIZE };
}
