import { STRUGGLE_MOVE_ID } from "../competitive-ruleset-config";
import {
  withDirectionParticle,
  withObjectParticle,
  withSubjectParticle,
  withTopicParticle,
} from "../battle-message-text";
import { createDefaultBattleStatStages } from "../battle-stat-stages";
import { hgssPhazingSucceeds } from "./flow";
import { isGen4ActionLegal, isGen4MoveUsable, requiresGen4Continue } from "./request";
import { deserializeGen4Battle, serializeGen4Battle } from "./serialization";
import { isRecord } from "../shared/is-record";
import {
  Battle,
  Dex,
  toID,
  type Pokemon,
  type PokemonSet,
  type Side,
  type ModdedMoveDataTable,
  type ModdedSpeciesDataTable,
} from "@pkmn/sim";
import {
  COMPETITIVE_MOVE_CATALOG,
  COMPETITIVE_SPECIES_CATALOG,
} from "../competitive-catalog.generated";
import { GEN4_ROM_ITEMS, GEN4_ROM_MOVE_NAMES, GEN4_ROM_SPECIES } from "./rom-catalog.generated";
import {
  GEN4_NATURES,
  GEN4_ZERO_EVS,
  type Gen4Action,
  type Gen4ActionRequest,
  type Gen4Frame,
  type Gen4Member,
  type Gen4Party,
  type Gen4Session,
  type Gen4Status,
  type Gen4Step,
  type Gen4StatValues,
} from "./types";

const FORMAT = "pokeloungehgss";
const TYPE_NAMES = [
  "Normal",
  "Fighting",
  "Flying",
  "Poison",
  "Ground",
  "Rock",
  "Bug",
  "Ghost",
  "Steel",
  "???",
  "Fire",
  "Water",
  "Grass",
  "Electric",
  "Psychic",
  "Ice",
  "Dragon",
  "Dark",
];
/** In the order of TYPE_NAMES, as the original names them. */
const TYPE_KO = [
  "노말",
  "격투",
  "비행",
  "독",
  "땅",
  "바위",
  "벌레",
  "고스트",
  "강철",
  "???",
  "불꽃",
  "물",
  "풀",
  "전기",
  "에스퍼",
  "얼음",
  "드래곤",
  "악",
];
const STAT_MAP = {
  hp: "hp",
  attack: "atk",
  defense: "def",
  speed: "spe",
  specialAttack: "spa",
  specialDefense: "spd",
} as const;
const STATUS_TO_SIM: Record<Gen4Status, string> = {
  normal: "",
  poisoned: "psn",
  badlyPoisoned: "tox",
  burned: "brn",
  paralyzed: "par",
  asleep: "slp",
  frozen: "frz",
  fainted: "",
};
const STATUS_FROM_SIM: Record<string, Gen4Status> = {
  "": "normal",
  psn: "poisoned",
  tox: "badlyPoisoned",
  brn: "burned",
  par: "paralyzed",
  slp: "asleep",
  frz: "frozen",
};
const STATUS_KO: Record<string, string> = {
  psn: "독",
  tox: "맹독",
  brn: "화상",
  par: "마비",
  slp: "잠듦",
  frz: "얼음",
  confusion: "혼란",
  flinch: "풀죽음",
  recharge: "반동으로 인한 휴식",
};
const STAT_KO = {
  atk: "공격",
  def: "방어",
  spa: "특수공격",
  spd: "특수방어",
  spe: "스피드",
  accuracy: "명중률",
  evasion: "회피율",
};
// HGSS subscripts 148–152 announce a single limit only when both stats are capped.
const PAIRED_STAT_MOVES = new Set(["tickle", "cosmicpower", "bulkup", "calmmind", "dragondance"]);
const CONDITION_KO: Record<string, string> = {
  leechseed: "씨뿌리기",
  confusion: "혼란",
  taunt: "도발",
  substitute: "대타출동",
  protect: "방어",
  reflect: "리플렉터",
  lightscreen: "빛의장막",
  safeguard: "신비의부적",
  mist: "흰안개",
  spikes: "압정뿌리기",
  stealthrock: "스텔스록",
  toxicspikes: "독압정",
  trickroom: "트릭룸",
  sandstorm: "모래바람",
  raindance: "비",
  sunnyday: "쾌청",
  hail: "싸라기눈",
  none: "날씨 종료",
  encore: "앵콜",
  disable: "사슬묶기",
  perishsong: "멸망의노래",
  focusenergy: "기충전",
  ingrain: "뿌리박기",
  aquaring: "아쿠아링",
};
const baseDex = Dex.forGen(4);
const moveByNum = new Map(
  baseDex.moves
    .all()
    .filter(m => m.num >= 1 && m.num <= 467 && !m.id.startsWith("hiddenpower"))
    .map(m => [m.num, m]),
);
moveByNum.set(237, baseDex.moves.get("hiddenpower"));
const speciesByNum = new Map(
  baseDex.species
    .all()
    .filter(s => s.num >= 1 && s.num <= 493 && !s.forme)
    .map(s => [s.num, s]),
);
const abilitiesByNum = new Map(
  baseDex.abilities
    .all()
    .filter(a => a.num > 0 && a.num <= 123)
    .map(a => [a.num, a]),
);
const itemsByNum = new Map(
  baseDex.items
    .all()
    .filter(i => i.gen <= 4 && i.num > 0)
    // Gen 2 items share some numbers with Gen 4 ones (158 is both Gold Berry and Sitrus Berry).
    // The last entry of a number wins, so the old ones go first.
    .sort((a, b) => Number(b.isNonstandard === "Past") - Number(a.isNonstandard === "Past"))
    .map(i => [i.num, i]),
);
// No terrain on trainer battles or older saved encounters. They retain the simulator default.
type WildTerrain = "Grass" | "Water";
type TaggedSet = PokemonSet & { plMember: Gen4Member; plWild?: boolean; plTerrain?: WildTerrain };
type CartridgeBattle = Battle & { plWild?: boolean; plTerrain?: WildTerrain; plEscapeSide?: 0 | 1 };
const originalRunAction = Battle.prototype.runAction;
let registered = false;

function syncRemainingPokemon(battle: Battle): void {
  for (const side of battle.sides) {
    // On restore a queued faint still counts until sim decrements pokemonLeft.
    side.pokemonLeft = side.pokemon.filter(
      pokemon => pokemon.hp > 0 || (pokemon.faintQueued && !pokemon.fainted),
    ).length;
  }
}

/** The pinned engine supplies Gen4 execution, while Korean-ROM numeric records are authoritative. */
function registerFormat(): void {
  if (registered) return;
  const moves: ModdedMoveDataTable = {};
  for (const [key, record] of Object.entries(COMPETITIVE_MOVE_CATALOG)) {
    const template = moveByNum.get(+key);
    if (!template) throw Error(`Missing Gen4 move implementation ${key}`);
    moves[template.id] = {
      inherit: true,
      // HGSS effect 26 uses power 1 as a placeholder. Bide targets the user on
      // startup, then its Gen4 condition deals twice the damage stored afterward. Present (effect
      // 122) has the same placeholder and sets its power only when it does not heal.
      basePower: ["bide", "present"].includes(template.id) ? template.basePower : record.power,
      accuracy: record.accuracy || true,
      pp: record.maxPp,
      priority: record.priority,
      category: (record.category[0]!.toUpperCase() + record.category.slice(1)) as
        "Physical" | "Special" | "Status",
      type: TYPE_NAMES[record.typeId]!,
    };
  }
  moves.teleport = {
    ...moves.teleport,
    inherit: true,
    onTry(_target, source) {
      return (
        (this as CartridgeBattle).plWild &&
        (source.hasAbility("runaway") || source.hasItem("smokeball") || !source.trapped)
      );
    },
    onHit(_target, source) {
      finishWildEscape(this, source);
    },
    selfSwitch: false,
  };
  moves.camouflage = {
    ...moves.camouflage,
    inherit: true,
    onHit(target) {
      // HGSS BtlCmd_TryCamouflage fails if either existing type already matches the terrain.
      const type = (this as CartridgeBattle).plTerrain ?? "Normal";
      if (target.hasType(type) || !target.setType(type)) return false;
      this.add("-start", target, "typechange", type);
    },
  };
  for (const id of ["roar", "whirlwind"] as const)
    moves[id] = {
      ...moves[id],
      inherit: true,
      onTryHit(target, source, move) {
        if (!(this as CartridgeBattle).plWild && !this.canSwitch(target.side)) return false;
        if (
          !hgssPhazingSucceeds(
            source.level,
            target.level,
            source.level >= target.level ? 0 : this.random(256),
          )
        )
          return false;
        if ((this as CartridgeBattle).plWild && !this.runEvent("DragOut", target, source, move))
          return false;
      },
      onHit(target, _source, move) {
        if ((this as CartridgeBattle).plWild) {
          move.forceSwitch = false;
          finishWildEscape(this, target, "날려가 버렸다!");
        }
      },
    };
  const species: ModdedSpeciesDataTable = {};
  for (const [key, record] of Object.entries(COMPETITIVE_SPECIES_CATALOG)) {
    const template = speciesByNum.get(+key),
      rom = GEN4_ROM_SPECIES[+key]!;
    if (!template) throw Error(`Missing Gen4 species ${key}`);
    species[template.id] = {
      inherit: true,
      baseStats: toSimStats(record.baseStats),
      types: record.typeIds.map(id => TYPE_NAMES[id]!),
      abilities: {
        0: abilitiesByNum.get(rom.abilities[0]!)?.name ?? template.abilities[0],
        ...(rom.abilities[1] ? { 1: abilitiesByNum.get(rom.abilities[1])!.name } : {}),
      },
    };
  }
  Dex.mod(FORMAT, {
    Scripts: { inherit: "gen4", gen: 4 },
    Moves: moves as NonNullable<Parameters<typeof Dex.mod>[1]>["Moves"],
    Pokedex: species as NonNullable<Parameters<typeof Dex.mod>[1]>["Pokedex"],
  });
  Dex.formats.extend([
    {
      name: "Poke Lounge HGSS",
      mod: FORMAT,
      gameType: "singles",
      ruleset: [],
      debug: true,
      onBegin() {
        const origin = this.p1.pokemon[0]!.set as TaggedSet;
        (this as CartridgeBattle).plWild = Boolean(origin.plWild);
        if (origin.plTerrain) (this as CartridgeBattle).plTerrain = origin.plTerrain;
        for (const side of this.sides) {
          for (const pokemon of side.pokemon) initializePokemon(this, pokemon);
        }
      },
      onBattleStart() {
        // sim 0.10.11 resets pokemonLeft to team size after onBegin, before the first switch-in.
        syncRemainingPokemon(this);
      },
      battle: {
        runAction(this: Battle, action: Parameters<Battle["runAction"]>[0]) {
          if (action.choice === "event" && action.event === "PokeLoungeBag") {
            const tagged = action as typeof action & { plItemId: number; plTargetSlot: number };
            applyBagItem(this, action.pokemon.side, tagged.plItemId, tagged.plTargetSlot);
            return;
          }
          return originalRunAction.call(this, action);
        },
      },
    },
  ]);
  registered = true;
}
function toSimStats(stats: Gen4StatValues) {
  return {
    hp: stats.hp,
    atk: stats.attack,
    def: stats.defense,
    spe: stats.speed,
    spa: stats.specialAttack,
    spd: stats.specialDefense,
  };
}
function slot(p: Pokemon): number {
  return (p.set as TaggedSet).plMember.slotIndex;
}
function status(p: Pokemon): Gen4Status {
  return p.hp <= 0 ? "fainted" : (STATUS_FROM_SIM[p.status] ?? "normal");
}
function initializePokemon(battle: Battle, p: Pokemon): void {
  const member = (p.set as TaggedSet).plMember;
  if (!member) throw Error("Missing original party slot");
  // Stored stats are needed by pre-existing saves and deterministic canonical snapshots.
  if (member.maxHp !== undefined) p.maxhp = member.speciesId === 292 ? 1 : member.maxHp;
  p.baseMaxhp = p.maxhp;
  p.baseStoredStats.hp = p.maxhp;
  for (const key of ["attack", "defense", "speed", "specialAttack", "specialDefense"] as const) {
    const value = member[key];
    if (value !== undefined) {
      p.storedStats[STAT_MAP[key]] = value;
      p.baseStoredStats[STAT_MAP[key]] = value;
    }
  }
  p.hp = Math.max(0, Math.min(p.maxhp, member.currentHp ?? p.maxhp));
  p.fainted = p.hp === 0;
  p.status = toID(STATUS_TO_SIM[member.status ?? "normal"]);
  p.statusState = battle.initEffectState({
    id: p.status,
    target: p,
    ...(p.status === "slp"
      ? { time: member.statusTurns ?? battle.random(2, 6), startTime: member.statusTurns ?? 3 }
      : {}),
    ...(p.status === "tox" ? { stage: 0 } : {}),
  });
  for (const move of p.moveSlots) {
    const input = member.moves.find(m => m.moveId === battle.dex.moves.get(move.id).num);
    const maxPp = input?.maxPp ?? battle.dex.moves.get(move.id).pp;
    move.maxpp = maxPp;
    move.pp = Math.min(maxPp, input?.pp ?? maxPp);
    const base = p.baseMoveSlots.find(m => m.id === move.id);
    if (base) {
      base.pp = move.pp;
      base.maxpp = maxPp;
    }
  }
  if (member.statStages)
    p.boosts = {
      atk: member.statStages.attack,
      def: member.statStages.defense,
      spa: member.statStages.specialAttack,
      spd: member.statStages.specialDefense,
      spe: member.statStages.speed,
      accuracy: member.statStages.accuracy,
      evasion: member.statStages.evasion,
    };
}
function toSet(member: Gen4Member, wild = false, terrain?: WildTerrain): TaggedSet {
  const species = speciesByNum.get(member.speciesId),
    rom = GEN4_ROM_SPECIES[member.speciesId];
  if (!species || !rom) throw Error("Unsupported ROM species");
  const ability = abilitiesByNum.get(member.abilityId ?? rom.abilities[0]!);
  const evs = member.effortValues ?? GEN4_ZERO_EVS;
  return {
    name: `slot${member.slotIndex}`,
    species: species.name,
    level: member.level,
    ability: ability?.name ?? species.abilities[0],
    item: itemsByNum.get(member.heldItemId ?? 0)?.name ?? "",
    nature: GEN4_NATURES[member.natureId ?? 0] ?? "Hardy",
    gender:
      member.gender === "male"
        ? "M"
        : member.gender === "female"
          ? "F"
          : member.gender === "genderless"
            ? "N"
            : undefined,
    ivs: toSimStats(
      member.individualValues ?? {
        hp: 31,
        attack: 31,
        defense: 31,
        speed: 31,
        specialAttack: 31,
        specialDefense: 31,
      },
    ),
    evs: toSimStats(evs),
    happiness: member.happiness ?? 70,
    moves: member.moves.map(m => {
      const move = moveByNum.get(m.moveId);
      if (!move) throw Error("Unsupported ROM move");
      return move.id;
    }),
    plMember: structuredClone(member),
    plWild: wild,
    ...(wild && terrain ? { plTerrain: terrain } : {}),
  } as TaggedSet;
}
function orderedTeam(party: Gen4Party, wild = false, terrain?: WildTerrain): TaggedSet[] {
  if (
    party.members.length < 1 ||
    party.members.length > 6 ||
    new Set(party.members.map(m => m.slotIndex)).size !== party.members.length
  )
    throw Error("Invalid Gen4 team");
  const active =
    party.members.find(
      m => m.slotIndex === party.activeSlotIndex && m.currentHp !== 0 && m.status !== "fainted",
    ) ?? party.members.find(m => m.currentHp !== 0 && m.status !== "fainted");
  if (!active) throw Error("No battle-ready Pokémon");
  return [active, ...party.members.filter(m => m !== active)].map(m => toSet(m, wild, terrain));
}
function save(b: Battle): Gen4Session {
  // Showdown includes wall-clock log markers. They are not gameplay and must not change replay hashes.
  for (let i = 0; i < b.log.length; i++) if (b.log[i]!.startsWith("|t:|")) b.log[i] = "|t:|0";
  const object = serializeGen4Battle(b);
  return { version: 1, snapshot: JSON.stringify(object) };
}
function restore(s: Gen4Session): Battle {
  registerFormat();
  if (s.version !== 1 || s.snapshot.length > 8_000_000) throw Error("Invalid Gen4 session");
  const data: unknown = JSON.parse(s.snapshot);
  if (!isRecord(data) || data.formatid !== FORMAT) throw Error("Unrecognized battle format");
  const battle: CartridgeBattle = deserializeGen4Battle(data);
  // A running room can restore an AI encounter saved before the onBattleStart correction.
  if (battle.plWild && !battle.ended) syncRemainingPokemon(battle);
  return battle;
}
export function createGen4Battle(
  parties: [Gen4Party, Gen4Party],
  random: () => number = Math.random,
  options: { wild?: boolean; terrain?: WildTerrain } = {},
): Gen4Frame {
  registerFormat();
  const seed = [0, 1, 2, 3]
    .map(() => {
      const r = random();
      if (!Number.isFinite(r) || r < 0 || r >= 1) throw Error("Invalid battle RNG");
      return Math.floor(r * 65536);
    })
    .join(",") as `${number},${string}`;
  const b = new Battle({
    formatid: toID(FORMAT),
    seed,
    p1: { name: "P1", team: orderedTeam(parties[0], options.wild, options.terrain) },
    p2: { name: "P2", team: orderedTeam(parties[1], options.wild, options.terrain) },
    strictChoices: true,
  });
  return frame(b, parseLogs(b, b.log, parties));
}
export function readGen4Battle(session: Gen4Session): Gen4Frame {
  return frame(restore(session), []);
}
function request(b: Battle, side: Side): Gen4ActionRequest {
  const raw = side.activeRequest;
  const empty: Gen4ActionRequest = {
    kind: b.ended ? "ended" : "wait",
    moves: [],
    switchSlots: [],
    trapped: false,
    forcedMoveId: null,
    recharge: false,
  };
  if (!raw || raw.wait || b.ended) return empty;
  const switches = side.pokemon.filter(p => p.hp > 0 && !side.active.includes(p)).map(slot);
  if (raw.forceSwitch?.[0]) return { ...empty, kind: "switch", switchSlots: switches };
  if (!("active" in raw)) return empty;
  const active = raw.active[0]!;
  const recharge = active.moves.some(m => m.id === "recharge");
  const forced =
    active.moves.length === 1 &&
    active.moves[0]!.pp === undefined &&
    active.moves[0]!.id !== "struggle";
  const pokemon = side.active[0]!;
  const trapped = Boolean(pokemon.trapped);
  // Public requests hide ability traps and Imprison; choices must use the actual legal moves.
  const moves = recharge || forced ? active.moves : pokemon.getMoves();
  return {
    kind: "move",
    trapped,
    switchSlots: trapped ? [] : switches,
    recharge,
    forcedMoveId: forced && !recharge ? b.dex.moves.get(active.moves[0]!.id).num : null,
    moves: moves.length
      ? moves.map(m => ({
          moveId: m.id === "recharge" ? 0 : b.dex.moves.get(m.id).num,
          pp: m.pp ?? 1,
          maxPp: m.maxpp ?? 1,
          disabled: Boolean(m.disabled),
        }))
      : [{ moveId: STRUGGLE_MOVE_ID, pp: 1, maxPp: 1, disabled: false }],
  };
}
function exportParty(b: Battle, s: Side): Gen4Party {
  return {
    activeSlotIndex: slot(s.active[0]!),
    members: s.pokemon
      .map(p => {
        const input = (p.set as TaggedSet).plMember;
        return {
          ...input,
          currentHp: p.hp,
          maxHp: p.maxhp,
          status: status(p),
          statusTurns: p.status === "slp" ? Math.max(1, Number(p.statusState.time) || 1) : 0,
          heldItemId: p.getItem().num || 0,
          attack: p.baseStoredStats.atk,
          defense: p.baseStoredStats.def,
          specialAttack: p.baseStoredStats.spa,
          specialDefense: p.baseStoredStats.spd,
          speed: p.baseStoredStats.spe,
          statStages: {
            attack: p.boosts.atk,
            defense: p.boosts.def,
            specialAttack: p.boosts.spa,
            specialDefense: p.boosts.spd,
            speed: p.boosts.spe,
            accuracy: p.boosts.accuracy,
            evasion: p.boosts.evasion,
          },
          moves: (b.ended ? p.baseMoveSlots : p.moveSlots).map(m => ({
            moveId: b.dex.moves.get(m.id).num,
            pp: m.pp,
            maxPp: m.maxpp,
          })),
        };
      })
      .sort((a, c) => a.slotIndex - c.slotIndex),
  };
}
function frame(b: Battle, steps: Gen4Step[]): Gen4Frame {
  return {
    ...((b as CartridgeBattle).plEscapeSide !== undefined
      ? { escapedBy: (b as CartridgeBattle).plEscapeSide }
      : {}),
    session: save(b),
    parties: [exportParty(b, b.p1), exportParty(b, b.p2)],
    requests: [request(b, b.p1), request(b, b.p2)],
    steps,
    turn: b.turn,
    ended: b.ended,
    winner: !b.ended || !b.winner ? null : b.winner === b.p1.name ? 0 : 1,
    weather: b.field.weather,
  };
}
export function defaultGen4Action(r: Gen4ActionRequest): Gen4Action | undefined {
  if (r.kind === "switch")
    return r.switchSlots[0] !== undefined
      ? { kind: "switch", slotIndex: r.switchSlots[0] }
      : undefined;
  if (r.kind !== "move") return undefined;
  if (requiresGen4Continue(r)) return { kind: "continue" };
  const m = r.moves.find(isGen4MoveUsable);
  return { kind: "move", moveId: m?.moveId ?? "struggle" };
}
export function validateGen4Action(r: Gen4ActionRequest, a: Gen4Action): void {
  if (r.kind === "wait" || r.kind === "ended") throw Error("This side is not being asked to act");
  if (a.kind === "switch") {
    if (!isGen4ActionLegal(r, a)) throw Error("Cannot switch to this slot");
    return;
  }
  if (r.kind === "switch") throw Error("A replacement is required");
  if (a.kind === "continue") {
    if (!isGen4ActionLegal(r, a)) throw Error("No forced continuation");
    return;
  }
  if (a.kind === "move") {
    if (!isGen4ActionLegal(r, a)) throw Error("This move is unavailable");
    return;
  }
  if (a.kind !== "item" && a.kind !== "wait") throw Error("Unsupported battle action");
  if (requiresGen4Continue(r)) throw Error("A multi-turn action is in progress");
}
export function advanceGen4Battle(
  session: Gen4Session,
  actions: [Gen4Action | undefined, Gen4Action | undefined],
): Gen4Frame {
  const b = restore(session),
    before: [Gen4Party, Gen4Party] = [exportParty(b, b.p1), exportParty(b, b.p2)],
    start = b.log.length;
  if (b.ended) throw Error("Battle already ended");
  // Validate both choices before mutation; a failed choice cannot spend PP or an item.
  for (const index of [0, 1] as const) {
    const a = actions[index];
    if (a) {
      validateGen4Action(request(b, b.sides[index]!), a);
      if (a.kind === "item" && !canUseGen4BagItem(b.sides[index]!, a.itemId, a.slotIndex))
        throw Error("The item has no effect on this Pokémon");
    }
  }
  for (const index of [0, 1] as const) {
    const a = actions[index];
    if (!a) continue;
    const side = b.sides[index]!;
    if (a.kind === "item" || a.kind === "wait") {
      if (a.kind === "item" && !canUseGen4BagItem(side, a.itemId, a.slotIndex))
        throw Error("The item has no effect on this Pokémon");
      // A real bag action, not a fake Pokémon move. Priority is before attacks, like HGSS's controller.
      const queued = {
        choice: "event",
        event: a.kind === "item" ? "PokeLoungeBag" : "PokeLoungeWait",
        pokemon: side.active[0]!,
        order: 102,
        priority: 0,
        speed: side.active[0]!.speed,
        ...(a.kind === "item" ? { plItemId: a.itemId, plTargetSlot: a.slotIndex } : {}),
      };
      side.choice.actions = [queued as unknown as (typeof side.choice.actions)[number]];
      if (b.sides.every(s => s.isChoiceDone())) b.commitChoices();
    } else {
      // Imprison can hide Struggle from the public move names. After validation, let sim
      // choose it from the actual empty move list instead of looking it up by name.
      let choice = "default";
      if (a.kind === "switch") {
        choice = `switch ${side.pokemon.findIndex(p => slot(p) === a.slotIndex) + 1}`;
      } else if (a.kind === "move") {
        const id = a.moveId === "struggle" ? STRUGGLE_MOVE_ID : a.moveId;
        if (id !== STRUGGLE_MOVE_ID || side.active[0]!.getMoves().length > 0)
          choice = `move ${moveByNum.get(id)!.id}`;
      }
      if (!b.choose(side.id, choice)) throw Error("Battle choice was rejected");
    }
  }
  return frame(b, parseLogs(b, b.log.slice(start), before));
}
export function canUseGen4ItemOnMember(
  itemId: number,
  member: Pick<Gen4Member, "currentHp" | "maxHp" | "status">,
): boolean {
  const item = GEN4_ROM_ITEMS[itemId]?.partyUseEffects;
  if (!item) return false;
  const hp = member.currentHp ?? 0,
    max = member.maxHp ?? 0,
    st = member.status ?? "normal";
  if (item.revive || item.reviveAll) return hp === 0;
  if (hp <= 0) return false;
  return Boolean(
    (item.hpRestore && hp < max) ||
    (item.poisonHeal && (st === "poisoned" || st === "badlyPoisoned")) ||
    (item.burnHeal && st === "burned") ||
    (item.paralysisHeal && st === "paralyzed") ||
    (item.sleepHeal && st === "asleep") ||
    (item.freezeHeal && st === "frozen"),
  );
}
function canUseGen4BagItem(s: Side, itemId: number, targetSlot: number): boolean {
  const p = s.pokemon.find(p => slot(p) === targetSlot);
  return Boolean(
    p && canUseGen4ItemOnMember(itemId, { currentHp: p.hp, maxHp: p.maxhp, status: status(p) }),
  );
}
function applyBagItem(b: Battle, s: Side, itemId: number, targetSlot: number): void {
  const p = s.pokemon.find(p => slot(p) === targetSlot)!;
  const item = GEN4_ROM_ITEMS[itemId]!,
    effects = item.partyUseEffects!;
  b.add(
    "message",
    `${(p.set as TaggedSet).plMember.name}에게 ${withObjectParticle(item.name)} 사용했다!`,
  );
  if (effects.revive || effects.reviveAll) {
    p.hp = Number(effects.hpRestoreParam) === 255 ? p.maxhp : Math.max(1, Math.floor(p.maxhp / 2));
    p.fainted = false;
    p.faintQueued = false;
    s.pokemonLeft++;
    p.status = toID("");
    p.statusState = b.initEffectState({ id: "", target: p });
  } else {
    if (effects.hpRestore) {
      const amount = Number(effects.hpRestoreParam);
      p.hp = Math.min(p.maxhp, p.hp + (amount >= 255 ? p.maxhp : amount));
    }
    if (
      (effects.poisonHeal && ["psn", "tox"].includes(p.status)) ||
      (effects.burnHeal && p.status === "brn") ||
      (effects.paralysisHeal && p.status === "par") ||
      (effects.sleepHeal && p.status === "slp") ||
      (effects.freezeHeal && p.status === "frz")
    )
      p.cureStatus();
  }
  b.add("-heal", p, `${p.hp}/${p.maxhp}${p.status ? ` ${p.status}` : ""}`, "[from] item");
}
function parseLogs(b: Battle, logs: readonly string[], before: [Gen4Party, Gen4Party]): Gen4Step[] {
  const state = before.map(p => {
    const m = p.members.find(m => m.slotIndex === p.activeSlotIndex)!;
    return { slot: m.slotIndex, hp: m.currentHp ?? m.maxHp ?? 1, status: m.status ?? "normal" };
  });
  const result: Gen4Step[] = [];
  let move: Gen4Step | undefined;
  let moveIndex = -1;
  const sideOf = (v: string | undefined): 0 | 1 => (v?.startsWith("p2") ? 1 : 0);
  const nameOf = (v: string | undefined): string => {
    const side = sideOf(v);
    const number = Number(v?.match(/slot(\d+)/)?.[1]);
    return (
      before[side].members.find(
        m => m.slotIndex === (Number.isFinite(number) ? number : state[side]!.slot),
      )?.name ?? "포켓몬"
    );
  };
  const push = (
    text: string,
    actor: 0 | 1,
    target: 0 | 1,
    kind: Gen4Step["kind"] = "message",
    moveId = 0,
    damage = 0,
  ): Gen4Step => {
    const step: Gen4Step = {
      text,
      playerSlotIndex: state[0]!.slot,
      opponentSlotIndex: state[1]!.slot,
      actorSide: actor,
      targetSide: target,
      actorSlotIndex: state[actor]!.slot,
      targetSlotIndex: state[target]!.slot,
      playerHp: state[0]!.hp,
      opponentHp: state[1]!.hp,
      playerStatus: state[0]!.status,
      opponentStatus: state[1]!.status,
      kind,
      moveId,
      hit: true,
      damage,
    };
    // Callers fill in event, hit and damage on the recorded step itself.
    result.push(step);
    return step;
  };
  const updateMove = () => {
    if (move && moveIndex >= 0) {
      for (const step of result.slice(moveIndex)) {
        step.playerHp = state[0]!.hp;
        step.opponentHp = state[1]!.hp;
        step.playerStatus = state[0]!.status;
        step.opponentStatus = state[1]!.status;
      }
    }
  };
  for (let i = 0; i < logs.length; i++) {
    const line = logs[i]!;
    if (line.startsWith("|split|")) {
      i++;
      continue;
    } // Exact-health format has duplicate public/private lines.
    const [, code, a = "", arg = "", detail = "", extra = ""] = line.split("|"),
      who = sideOf(a),
      other = who === 0 ? 1 : 0;
    const mon = nameOf(a);
    if (code === "move") {
      updateMove();
      const m = b.dex.moves.get(arg);
      const target = detail ? sideOf(detail) : other;
      moveIndex = result.length;
      move = push(`${mon}의 ${GEN4_ROM_MOVE_NAMES[m.num] ?? "기술"}!`, who, target, "move", m.num);
      continue;
    }
    if (code === "-damage" || code === "-heal" || code === "-sethp") {
      const match = arg.match(/^(\d+)(?:\/(\d+))?(?:\s+(\w+))?/);
      if (!match) continue;
      const referencedSlot = Number(a.match(/slot(\d+)/)?.[1]);
      if (Number.isFinite(referencedSlot) && referencedSlot !== state[who]!.slot) {
        if (code === "-sethp") continue;
        updateMove();
        move = undefined;
        push(code === "-heal" ? `${mon}의 HP가 회복되었다!` : `${mon}에게 추가 데미지!`, who, who);
        continue;
      }
      if (code === "-sethp") {
        // Pain Split emits one absolute HP value per side. Both belong to the
        // same move snapshot, with no attack damage or separate healing step.
        state[who]!.hp = Number(match[1]);
        updateMove();
        continue;
      }
      if (code === "-heal" || line.includes("[from]")) {
        updateMove();
        move = undefined;
      }
      const old = state[who]!.hp;
      state[who]!.hp = +match[1]!;
      state[who]!.status =
        +match[1] === 0 ? "fainted" : (STATUS_FROM_SIM[match[3] ?? ""] ?? "normal");
      if (code === "-damage" && move && !line.includes("[from]")) {
        move.damage += Math.max(0, old - state[who]!.hp);
        updateMove();
        // sim reports -ohko after fainting and even for a broken substitute. Announce it
        // on the actual knockout so it precedes the faint in both the room and local queues.
        if (
          old > 0 &&
          state[who]!.hp === 0 &&
          move.targetSide === who &&
          moveByNum.get(move.moveId)?.ohko
        )
          push("일격필살!", move.actorSide, who);
      } else {
        updateMove();
        move = undefined;
        const trap =
          line.endsWith("|[partiallytrapped]") && detail.startsWith("[from] move: ")
            ? GEN4_ROM_MOVE_NAMES[b.dex.moves.get(detail.slice("[from] move: ".length)).num]
            : undefined;
        const cause =
          trap ??
          STATUS_KO[detail.replace("[from] ", "")] ??
          CONDITION_KO[toID(detail.replace("[from] ", ""))] ??
          "추가";
        const step = push(
          code === "-heal" ? `${mon}의 HP가 회복되었다!` : `${mon}에게 ${cause} 데미지!`,
          who,
          who,
          "status",
          0,
          Math.max(0, old - state[who]!.hp),
        );
        if (trap) step.event = "binding-damage";
      }
      continue;
    }
    if (code === "-miss" || code === "-immune" || code === "-fail") {
      if (move) move.hit = false;
      const step = push(
        code === "-miss"
          ? "공격이 빗나갔다!"
          : code === "-immune"
            ? "효과가 없다!"
            : "하지만 실패했다!",
        who,
        other,
      );
      if (code === "-miss") step.event = "miss";
      continue;
    }
    if (code === "faint") {
      updateMove();
      state[who]!.hp = 0;
      state[who]!.status = "fainted";
      push(`${withTopicParticle(mon)} 쓰러졌다!`, who, who);
      move = undefined;
      continue;
    }
    if (code === "switch" || code === "drag") {
      updateMove();
      move = undefined;
      const n = Number(a.match(/slot(\d+)/)?.[1]);
      if (Number.isFinite(n)) state[who]!.slot = n;
      const hp = detail.match(/^(\d+)\/(\d+)(?:\s+(\w+))?/);
      if (hp) {
        state[who]!.hp = +hp[1]!;
        state[who]!.status = STATUS_FROM_SIM[hp[3] ?? ""] ?? "normal";
      }
      push(`${nameOf(a)}, 부탁해!`, who, who).event = "switch-in";
      continue;
    }
    if (code === "-status") {
      state[who]!.status = STATUS_FROM_SIM[arg] ?? "normal";
      updateMove();
      push(`${withTopicParticle(mon)} ${STATUS_KO[arg] ?? "상태이상"} 상태가 되었다!`, who, who);
      continue;
    }
    if (code === "-curestatus") {
      const n = Number(a.match(/slot(\d+)/)?.[1]);
      // The log does not say what ended the sleep, so the sentence names no cause.
      const woke = arg === "slp" && !line.includes("[silent]");
      const text = woke
        ? `${withTopicParticle(mon)} 눈을 떴다!`
        : `${mon}의 상태이상이 회복되었다!`;
      if (Number.isFinite(n) && n !== state[who]!.slot) {
        push(text, who, who);
        continue;
      }
      // Wake-Up Slap cures on hit. Keep that cure and later contact effects on the attack.
      const separateWake = woke && !(move?.moveId === 358 && move.targetSide === who);
      if (separateWake) {
        updateMove();
        move = undefined;
      }
      state[who]!.status = "normal";
      updateMove();
      const cure = push(text, who, who);
      if (separateWake) cure.event = "wake-up";
      continue;
    }
    if (code === "cant") {
      updateMove();
      move = undefined;
      push(
        arg === "recharge"
          ? `${withTopicParticle(mon)} 반동으로 움직일 수 없다!`
          : `${withTopicParticle(mon)} ${STATUS_KO[arg] ?? CONDITION_KO[arg] ?? "기술 효과"} 때문에 행동할 수 없다!`,
        who,
        who,
        "status",
      );
      continue;
    }
    if (code === "-prepare") {
      if (move) move.damage = 0;
      push(
        `${withTopicParticle(mon)} ${withObjectParticle(GEN4_ROM_MOVE_NAMES[b.dex.moves.get(arg).num] ?? "공격")} 준비하고 있다!`,
        who,
        who,
      );
      continue;
    }
    if (code === "-mustrecharge") {
      push(`${withTopicParticle(mon)} 다음 턴에 쉬어야 한다!`, who, who);
      continue;
    }
    if (code === "-crit") {
      push("급소에 맞았다!", who, who).event = "critical";
      continue;
    }
    if (code === "-supereffective" || code === "-resisted") {
      push(code === "-supereffective" ? "효과가 굉장했다!" : "효과가 별로인 듯하다...", who, who);
      continue;
    }
    if (code === "-boost" || code === "-unboost") {
      const stages = Number(detail);
      if (!detail || !Number.isInteger(stages) || stages < 0 || !Object.hasOwn(STAT_KO, arg))
        continue;
      const stat = arg as keyof typeof STAT_KO;
      const rising = code === "-boost";
      const source = move && !line.includes("[from]") ? moveByNum.get(move.moveId) : undefined;
      if (stages === 0) {
        // Gen4 Intimidate can still log a zero drop after its ability announcement.
        if (!rising && stat === "atk" && logs[i - 1]?.endsWith("|Intimidate|boost")) continue;
        let name = STAT_KO[stat];
        if (source && PAIRED_STAT_MOVES.has(source.id)) {
          const next = logs[i + 1]?.split("|");
          if (next?.[1] !== code || next[2] !== a || next[4] !== "0") continue;
          name = "능력";
          i++;
        }
        push(
          `${mon}의 ${withTopicParticle(name)} 더 ${rising ? "올라가지" : "떨어지지"} 않는다!`,
          who,
          who,
        );
        continue;
      }
      // HGSS chooses the wording before clamping a two-stage move at +6 or -6.
      const boosts =
        move?.targetSide === who
          ? (source?.boosts ?? source?.secondary?.boosts)
          : source?.self?.boosts;
      const intended = source?.id === "acupressure" ? 2 : boosts?.[stat];
      const sharply = stages >= 2 || intended === (rising ? 2 : -2);
      push(
        `${mon}의 ${withSubjectParticle(STAT_KO[stat])} ${sharply ? "크게 " : ""}${rising ? "올라갔다!" : "떨어졌다!"}`,
        who,
        who,
      );
      continue;
    }
    if (code === "-start" && arg === "typechange") {
      const typeName = TYPE_KO[TYPE_NAMES.indexOf(detail)] ?? detail;
      push(
        extra === "[from] ability: Color Change"
          ? `${withTopicParticle(mon)} 변색 때문에 ${typeName}타입이 되었다!`
          : `${withTopicParticle(mon)} ${typeName}타입이 됐다!`,
        who,
        who,
      );
      continue;
    }
    if (code === "-start" && arg.startsWith("perish")) {
      // The song itself speaks for the first count, which the simulator marks as silent.
      if (detail === "[silent]") continue;
      const count = arg.slice("perish".length);
      const text = `${mon}의 멸망의 카운트가 ${withSubjectParticle(count)} 되었다!`;
      push(text, who, who).event = "announcement";
      continue;
    }
    if (code === "-fieldactivate" && a === "move: Perish Song") {
      push("멸망의노래를 들은 포켓몬은 3턴 후에 쓰러져 버린다!", 0, 1);
      continue;
    }
    if (code === "-start" && arg === "confusion" && detail === "[fatigue]") {
      push(`${withTopicParticle(mon)} 몹시 지쳐서 혼란에 빠졌다!`, who, who).event = "announcement";
      continue;
    }
    if (code === "-activate" && arg === "confusion") {
      push(`${withTopicParticle(mon)} 혼란에 빠져 있다!`, who, who).event = "announcement";
      continue;
    }
    if (code === "-activate" && arg === "Substitute") {
      push(`${withObjectParticle(mon)} 대신하여 분신이 공격을 받았다!`, who, who);
      continue;
    }
    if (code === "-clearallboost") {
      push("모든 상태가 원래대로 되돌아왔다!", 0, 1);
      continue;
    }
    if (code === "-copyboost") {
      push(`${withTopicParticle(mon)} ${nameOf(arg)}의 능력 변화를 복사했다!`, who, who);
      continue;
    }
    if (code === "-endability") {
      push(`${withTopicParticle(mon)} 특성이 없어졌다!`, who, who);
      continue;
    }
    if (code === "-singlemove" && arg === "Grudge") {
      push(`${withTopicParticle(mon)} 상대에게 원념을 걸려 하고 있다!`, who, who);
      continue;
    }
    if (code === "-singlemove" && arg === "Destiny Bond") {
      push(`${withTopicParticle(mon)} 상대를 길동무로 삼으려 하고 있다!`, who, who);
      continue;
    }
    if (code === "-activate" && (arg === "move: Grudge" || arg === "move: Spite")) {
      const drained = GEN4_ROM_MOVE_NAMES[b.dex.moves.get(detail).num] ?? "기술";
      if (arg === "move: Grudge") {
        const text = `${mon}의 ${withTopicParticle(drained)} 원념으로 PP가 0이 되었다!`;
        push(text, who, who).event = "announcement";
      } else push(`${mon}의 ${withObjectParticle(drained)} ${extra} 깎았다!`, who, who);
      continue;
    }
    if (code === "-weather") {
      move = undefined;
      // The simulator puts [upkeep] immediately after the weather, not after the source.
      const weather = CONDITION_KO[toID(a)] ?? "날씨";
      push(
        arg === "[upkeep]"
          ? `${withSubjectParticle(weather)} 계속되고 있다!`
          : `${weather}로 날씨가 바뀌었다!`,
        0,
        1,
      );
      continue;
    }
    if (
      code === "-start" ||
      code === "-end" ||
      code === "-sidestart" ||
      code === "-sideend" ||
      code === "-fieldstart" ||
      code === "-fieldend" ||
      code === "-singleturn"
    ) {
      const cond =
        CONDITION_KO[toID(arg || a)] ??
        GEN4_ROM_MOVE_NAMES[b.dex.moves.get(arg.replace("move: ", "")).num] ??
        "기술 효과";
      push(
        `${mon}: ${cond}${code.includes("end") ? " 효과가 끝났다!" : " 효과가 적용되었다!"}`,
        who,
        who,
      );
      continue;
    }
    // Gen 4 writes "Protect" without the "move: " prefix, and Detect logs the same line. The
    // blocked move did not hit, so it must not play a hit.
    if (code === "-activate" && arg === "Protect") {
      if (move) move.hit = false;
      push(`${withTopicParticle(mon)} 공격으로부터 몸을 지켰다!`, who, other);
      continue;
    }
    if (code === "-activate" && arg.startsWith("move: ") && detail.startsWith("[of] ")) {
      // The Gen 4 simulator activates a partial trap once. Residual damage is a separate log.
      const source = nameOf(detail.slice(5));
      const target = withTopicParticle(mon);
      switch (toID(arg.slice(6))) {
        // These two name their user first.
        case "lockon":
        case "mindreader":
          push(`${target} 목표를 ${withDirectionParticle(source)} 결정했다!`, who, who);
          break;
        case "bind":
          push(`${target} ${source}에게 조이기를 당했다!`, who, who);
          break;
        case "wrap":
          push(`${target} ${source}에게 휘감겼다!`, who, who);
          break;
        case "clamp":
          push(`${target} ${source}의 껍질에 꼈다!`, who, who);
          break;
        case "whirlpool":
        case "firespin":
          push(`${target} 소용돌이 속에 갇혔다!`, who, who);
          break;
        case "sandtomb":
          push(`${target} 모래지옥에 붙잡혔다!`, who, who);
          break;
        case "magmastorm":
          push(`${target} 마그마의 소용돌이에 갇혔다!`, who, who);
          break;
      }
      continue;
    }
    if (code === "-ability") {
      push(
        line.includes("|[from] move: Worry Seed")
          ? `${withTopicParticle(mon)} 불면이 되었다!`
          : `${mon}의 특성이 발동했다!`,
        who,
        who,
      );
      continue;
    }
    if (code === "-item" || code === "-enditem") {
      const item = b.dex.items.get(arg);
      push(
        `${mon}: ${GEN4_ROM_ITEMS[item.num]?.name ?? "지닌 도구"}${code === "-enditem" ? "를 사용했다!" : "의 효과!"}`,
        who,
        who,
      );
      continue;
    }
    if (code === "-hitcount") {
      push(`${arg}번 맞았다!`, who, who);
      continue;
    }
    if (code === "-nothing") {
      push("그러나 아무 일도 일어나지 않았다!", 0, 1);
      continue;
    }
    if (code === "message" && !a.startsWith("You are using")) push(a, 0, 1);
  }
  updateMove();
  return result;
}

/** `pokemon` is the one that leaves, by its own move or blown away by the other's. */
function finishWildEscape(battle: Battle, pokemon: Pokemon, ending = "전투에서 벗어났다!"): void {
  const cartridge = battle as CartridgeBattle;
  if (!cartridge.plWild) throw Error("Only wild encounters can end with escape");
  cartridge.plEscapeSide = pokemon.side.n as 0 | 1;
  battle.add("message", `${withTopicParticle((pokemon.set as TaggedSet).plMember.name)} ${ending}`);
  battle.win();
}
export function getGen4EscapeInfo(session: Gen4Session, sideIndex: 0 | 1 = 0) {
  const b = restore(session),
    p = b.sides[sideIndex]!.active[0]!;
  return {
    guaranteed: p.hasAbility("runaway") || p.hasItem("smokeball"),
    trapped: Boolean(p.trapped),
  };
}

/** Capture/field persistence must never save Transform, Mimic, stat stages or a temporary ability. */
export function getGen4PokemonOutsideBattle(
  session: Gen4Session,
  sideIndex: 0 | 1,
  slotIndex?: number,
): Gen4Member {
  const battle = restore(session),
    side = battle.sides[sideIndex]!;
  const pokemon =
    slotIndex === undefined ? side.active[0]! : side.pokemon.find(p => slot(p) === slotIndex);
  if (!pokemon) throw Error("Missing persistent party member");
  const input = (pokemon.set as TaggedSet).plMember;
  return {
    ...input,
    currentHp: pokemon.hp,
    maxHp: pokemon.baseMaxhp,
    status: status(pokemon),
    statusTurns: pokemon.status === "slp" ? Math.max(1, Number(pokemon.statusState.time) || 1) : 0,
    heldItemId: pokemon.getItem().num || 0,
    statStages: createDefaultBattleStatStages(),
    moves: pokemon.baseMoveSlots.map(m => ({
      moveId: battle.dex.moves.get(m.id).num,
      pp: m.pp,
      maxPp: m.maxpp,
    })),
  };
}
