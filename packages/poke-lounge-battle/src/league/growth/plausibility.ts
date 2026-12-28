// league/growth는 리그 엔진 지문 대상이 아니다(scripts/league/checks/engine.mjs가 이 폴더를 건너뛴다).
// 여기를 고쳐도 엔진 리비전은 바뀌지 않고 진행 중인 도전도 무효가 되지 않는다.
import type { LeaguePartyClaim } from "../contract";
import { LeaguePlausibilityError } from "../plausibility";
import {
  LEAGUE_HAPPINESS,
  LEAGUE_GROWTH_GRACE_LEVELS,
  LEAGUE_GROWTH_MS_PER_LEVEL_AT_DEFAULT,
  LEAGUE_DEFAULT_EXP_MULTIPLIER_PERMILLE,
  type LeagueGrowthJudgeOp,
  type LeagueCheckPartyResult,
  type LeagueLessonMonRecord,
} from "./contract";
import type { LeagueGrowthData } from "./data";
import { levelUpEvolutionChain } from "./chain";

export function checkLeagueMonClaim(
  member: Pick<LeaguePartyClaim["members"][number], "speciesId" | "level" | "moveIds">,
  mon: LeagueLessonMonRecord,
  data: LeagueGrowthData,
) {
  const chain = levelUpEvolutionChain(
    data,
    mon,
    member.speciesId,
    member.level,
    mon.lessonMoveIds ?? [],
  );
  const allowed = new Set([
    ...(chain ?? []).flatMap(id => [
      ...(data.levelUpMoves[id] ?? []).filter(m => m.level <= member.level).map(m => m.moveId),
      ...(data.wildMoveSets[id] ?? []),
    ]),
    ...(mon.lessonMoveIds ?? []),
  ]);
  return {
    speciesAllowed: !!chain && !!data.species[member.speciesId],
    levelAllowed:
      Number.isInteger(member.level) && member.level >= mon.level && member.level <= 100,
    movesAllowed:
      member.moveIds.length >= 1 &&
      member.moveIds.length <= 4 &&
      new Set(member.moveIds).size === member.moveIds.length &&
      member.moveIds.every(id => allowed.has(id)),
  };
}

export function checkLeaguePartyContextFree(
  claim: LeaguePartyClaim,
  mons: readonly LeagueLessonMonRecord[],
  data: LeagueGrowthData,
): string[] {
  const reasons: string[] = [];
  const add = (rule: string, slot: number | string) => reasons.push(`${rule}:${slot}`);
  if (
    claim.version !== 1 ||
    claim.members.length < 1 ||
    claim.members.length > 6 ||
    new Set(claim.members.map(m => m.slotIndex)).size !== claim.members.length ||
    new Set(claim.members.map(m => m.monId)).size !== claim.members.length ||
    !claim.members.some(m => m.slotIndex === claim.leadSlot)
  )
    add("R10_PARTY_SIZE", "-");
  for (const member of claim.members) {
    const slot = member.slotIndex;
    if (!Number.isInteger(slot) || slot < 0 || slot > 5) add("R10_PARTY_SIZE", slot);
    const mon = mons.find(m => m.monId === member.monId);
    if (!mon) {
      add("R1_OWNERSHIP", slot);
      continue;
    }
    const { speciesAllowed, levelAllowed, movesAllowed } = checkLeagueMonClaim(member, mon, data);
    if (!speciesAllowed) add("R2_SPECIES_CHAIN", slot);
    if (!levelAllowed) add("R3_LEVEL_RANGE", slot);
    const table = data.growthTable[data.species[member.speciesId]?.growthRate ?? -1];
    if (
      !table ||
      !Number.isSafeInteger(member.experience) ||
      member.experience < (table[member.level] ?? Infinity) ||
      (member.level === 100
        ? member.experience !== table[100]
        : member.experience >= (table[member.level + 1] ?? -1))
    )
      add("R4_EXPERIENCE", slot);
    const evs = Object.values(member.effortValues);
    if (
      evs.length !== 6 ||
      evs.some(v => !Number.isInteger(v) || v < 0 || v > 255) ||
      evs.reduce((a, b) => a + b, 0) > 510
    )
      add("R5_EFFORT", slot);
    if (member.happiness !== LEAGUE_HAPPINESS) add("R6_HAPPINESS", slot);
    if (!movesAllowed) add("R7_MOVES", slot);
  }
  return reasons.slice(0, 24);
}
export function growthMsPerLevel(multiplier: number): number {
  return (
    (LEAGUE_GROWTH_MS_PER_LEVEL_AT_DEFAULT * LEAGUE_DEFAULT_EXP_MULTIPLIER_PERMILLE) / multiplier
  );
}
/** 기준 시점의 레벨에서 nowMs까지 오를 수 있는 최고 레벨. */
export function maxLeagueGrowthLevel(
  base: { level: number; atMs: number },
  nowMs: number,
  expMultiplierPermille: number,
): number {
  return Math.min(
    100,
    base.level +
      LEAGUE_GROWTH_GRACE_LEVELS +
      Math.floor(Math.max(0, nowMs - base.atMs) / growthMsPerLevel(expMultiplierPermille)),
  );
}
export function checkLeagueParty(
  input: Extract<LeagueGrowthJudgeOp, { kind: "check-party" }>,
  data: LeagueGrowthData,
): LeagueCheckPartyResult {
  const reasons = checkLeaguePartyContextFree(input.claim, input.mons, data);
  if (input.purpose === "entry" && input.claim.members.length !== 6)
    reasons.push("R10_PARTY_SIZE:-");
  const checkpoint = structuredClone(input.checkpoint);
  for (const member of input.claim.members) {
    const previous = input.checkpoint.mons[member.monId];
    const mon = input.mons.find(m => m.monId === member.monId);
    if (!mon) continue;
    if (
      previous &&
      (member.level < previous.level ||
        member.experience < previous.experience ||
        Object.entries(previous.effortValues).some(
          ([key, value]) => member.effortValues[key as keyof typeof member.effortValues] < value,
        ) ||
        !levelUpEvolutionChain(
          data,
          previous,
          member.speciesId,
          member.level,
          mon.lessonMoveIds ?? [],
        ))
    )
      reasons.push(`R8_REGRESSION:${member.slotIndex}`);
    const base = previous ?? { level: mon.level, atMs: mon.mintedAtMs };
    if (
      member.level >
      maxLeagueGrowthLevel(base, input.nowMs, checkpoint.growth.expMultiplierPermille)
    )
      reasons.push(`R9_GROWTH_SPEED:${member.slotIndex}`);
    checkpoint.mons[member.monId] = {
      speciesId: member.speciesId,
      level: member.level,
      experience: member.experience,
      effortValues: { ...member.effortValues },
      atMs: input.nowMs,
    };
  }
  if (reasons.length) throw new LeaguePlausibilityError(reasons.slice(0, 24));
  return { checkpoint };
}
