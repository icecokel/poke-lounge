import { GEN4_FIXED_DAMAGE_BY_EFFECT_CODE, getGen4FixedDamage } from "./gen4-battle-math";

export const COMPETITIVE_RULESET_VERSION = 3;
export const COMPETITIVE_STRUGGLE_MOVE_ID = "struggle" as const;
// 4세대 기술 번호 165 = 발버둥. COMPETITIVE_STRUGGLE_MOVE_ID는 경쟁 프로토콜용 문자열.
export const STRUGGLE_MOVE_ID = 165 as const;
export const COMPETITIVE_MAX_DRAW_REMATCHES = 3;

function deepFreeze<T>(value: T): Readonly<T> {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

export const COMPETITIVE_RULESET_V2 = deepFreeze({
  version: 2,
  participantCount: 2,
  partySize: { minimum: 1, maximum: 6 },
  moveCountMaximum: 4,
  forcedReplacement: { separatePhase: true, residualDamage: false, timeout: "first-healthy-slot" },
  scores: { win: 100, loss: 50 },
  paralysisNoActionChance: 0.25,
  poisonDamageDivisor: 8,
  burnDamageDivisor: 8,
  burnPhysicalAttackDivisor: 2,
  damageRangePercent: { minimum: 85, maximum: 100 },
  criticalHitChance: 1 / 16,
  fixedDamageByEffectCode: GEN4_FIXED_DAMAGE_BY_EFFECT_CODE,
  struggle: {
    moveId: COMPETITIVE_STRUGGLE_MOVE_ID,
    typeId: 0,
    category: "physical",
    power: 50,
    accuracy: 100,
    effectCode: 0,
    effectChance: 0,
    priority: 0,
    maxPp: 0,
    recoilMaxHpDivisor: 4,
  },
  supportedPrimaryStatusEffectCodes: [18, 19, 20, 23, 60, 66, 67, 156],
  supportedSecondaryEffectCodes: [4, 6],
  priorityEffectCodes: [103],
  randomConsumptionOrder: [
    "speed-tie",
    "paralysis",
    "accuracy",
    "critical-hit",
    "damage-range",
    "secondary-effect",
  ],
} as const);

export interface CompetitiveMoveEffectDescriptor {
  category: "physical" | "special" | "status";
  effectCode: number;
  power: number;
}

export function isLegacyCompetitiveMoveEffectSelectable(
  move: CompetitiveMoveEffectDescriptor,
): boolean {
  if (move.category === "status") {
    return COMPETITIVE_RULESET_V2.supportedPrimaryStatusEffectCodes.includes(
      move.effectCode as (typeof COMPETITIVE_RULESET_V2.supportedPrimaryStatusEffectCodes)[number],
    );
  }

  // HGSS 기술표의 위력 1은 별도 대미지 공식이 필요한 센티널이다.
  return move.power !== 1 || getGen4FixedDamage(move.effectCode) !== null;
}

// 경쟁 엔진 리비전의 SHA-256 라벨. 실제 실행 입력은 engine-version.lock.json으로 잠근다.
export const COMPETITIVE_RULESET_HASH =
  "45cb067649ece0bb8dcf6401c64baa93dacfaf17d45617ad6869e5ce483f55f3";
export const LEGACY_COMPETITIVE_RULESET_HASH =
  "caa92057632c9a8d0767cf517d250181ab97b57cad4227cfe73e67966277f065";

export function isCompetitiveMoveEffectSelectable(move: CompetitiveMoveEffectDescriptor): boolean {
  return Number.isInteger(move.effectCode) && move.effectCode >= 0 && move.effectCode <= 276;
}

// 엔진 행동 요청이 없을 때만 쓰는 기술 선택 규칙이다. 요청이 있으면 gen4/request.ts를 따른다.
// 효과 지원 여부는 기술 데이터마다 출처가 달라 호출자가 넘긴다.
export function isMoveUsableWithoutRequest<T extends { pp: number }>(
  move: T,
  isEffectSelectable: (move: T) => boolean,
): boolean {
  return move.pp > 0 && isEffectSelectable(move);
}

/** 쓸 수 있는 기술이 하나도 없으면(빈 목록 포함) 발버둥만 고를 수 있다. 엔진 요청과 같은 기준이다. */
export function needsStruggleWithoutRequest<T extends { pp: number }>(
  moves: readonly T[],
  isEffectSelectable: (move: T) => boolean,
): boolean {
  return !moves.some(move => isMoveUsableWithoutRequest(move, isEffectSelectable));
}
