import { getBattlePokemonAssets } from "./battle-pokemon-assets";
import type { BattleSpriteRef } from "./battle-types";
import type { BattleAnimationCue, EffectSide } from "./move-animation-model";

const TRANSFORM_MOVE_ID = 144;

/** Keep the appearance copied at impact even if the target later switches out. */
export class BattleTransformSprites {
  private readonly sprites = new Map<EffectSide, BattleSpriteRef>();

  onImpact(cue: BattleAnimationCue, targetSpeciesId: number): void {
    if (
      cue.kind !== "move" ||
      cue.moveId !== TRANSFORM_MOVE_ID ||
      !cue.hit ||
      cue.source === cue.target
    )
      return;

    const assets = getBattlePokemonAssets(targetSpeciesId);
    this.sprites.set(cue.source, cue.source === "player" ? assets.back : assets.front);
  }

  get(side: EffectSide): BattleSpriteRef | undefined {
    return this.sprites.get(side);
  }

  clear(side?: EffectSide): void {
    if (side) this.sprites.delete(side);
    else this.sprites.clear();
  }
}
