export type Gen4MoveCategory = "physical" | "special" | "status";

export interface Gen4DamageInput {
  level: number;
  power: number;
  attack: number;
  defense: number;
  moveTypeId: number;
  attackerTypeIds: readonly number[];
  typeEffectiveness: number;
  randomFactor: number;
  critical: boolean;
  category: Gen4MoveCategory;
}

export const GEN4_FIXED_DAMAGE_BY_EFFECT_CODE: Readonly<Record<number, number>> = Object.freeze({
  41: 40,
  130: 20,
});

export function getGen4FixedDamage(effectCode: number): number | null {
  return GEN4_FIXED_DAMAGE_BY_EFFECT_CODE[effectCode] ?? null;
}

export function calculateGen4Damage(input: Gen4DamageInput): number {
  if (input.category === "status" || input.power <= 0 || input.typeEffectiveness <= 0) {
    return 0;
  }

  const levelFactor = Math.floor((2 * input.level) / 5 + 2);
  const base = Math.floor(
    Math.floor(Math.floor((levelFactor * input.power * input.attack) / input.defense) / 50) + 2,
  );
  const critical = input.critical ? 2 : 1;
  const random = input.randomFactor / 100;
  const stab = input.attackerTypeIds.includes(input.moveTypeId) ? 1.5 : 1;
  const modified = Math.floor(base * critical * random * stab * input.typeEffectiveness);

  return Math.max(1, modified);
}
