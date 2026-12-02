import type { BattlePresentationState } from "../battle/battle-ui-store";
import { findCurrentMatch } from "../network/tournament-projection";
import type { GameState, PlayerPokemon } from "../state/game-state-store";
import { resolvePokeLoungeLocale, type PokeLoungeLocale } from "../../../poke-lounge-copy";
import {
  localizeMoveName,
  localizePokemonName,
  localizeRuntimeText,
  localizeTrainerName,
} from "../i18n/runtime-game-localization";

interface AccessibleSummaryCopy {
  trainerPreparing: string;
  noParty: string;
  solo: string;
  room(connectionStatus: string): string;
  tournament: string;
  waiting(ready: number, total: number): string;
  roundStarting: string;
  exploration: string;
  wildBattle: string;
  tournamentComplete: string;
  roomClosed: string;
  opponent(displayName: string): string;
  waitingForMatch: string;
  spectator: string;
  participant: string;
  scoring: string;
  party(
    partySize: number,
    pokemon: PlayerPokemon,
    hp: string,
    status: string,
    moves: string,
  ): string;
  partyBasic(partySize: number, pokemon: Pick<PlayerPokemon, "name" | "level">): string;
  hp(currentHp: number, maxHp: number): string;
  hpUnknown: string;
  status(status: string): string;
  moves(moves: string): string;
  connection: Record<GameState["session"]["connectionStatus"], string>;
  pokemonStatus: Record<NonNullable<PlayerPokemon["status"]>, string>;
}

const ACCESSIBLE_SUMMARY_COPY: Record<PokeLoungeLocale, AccessibleSummaryCopy> = {
  "ko-KR": {
    trainerPreparing: "트레이너 정보를 준비하는 중입니다.",
    noParty: "파티 포켓몬을 선택하지 않았습니다.",
    solo: "솔로 플레이.",
    room: connectionStatus => `멀티플레이, ${connectionStatus}.`,
    tournament: "토너먼트.",
    waiting: (ready, total) => `대기실, 준비 ${ready}/${total}.`,
    roundStarting: "탐험 시작 전 준비 중.",
    exploration: "필드 탐색 중.",
    wildBattle: "야생 포켓몬과 전투 중.",
    tournamentComplete: "토너먼트 완료.",
    roomClosed: "방 종료.",
    opponent: displayName => `현재 상대 ${displayName}.`,
    waitingForMatch: "다음 대진 대기 중.",
    spectator: "내 상태 관전.",
    participant: "내 상태 참가.",
    scoring: "현재 게임의 누적 점수입니다.",
    party: (partySize, pokemon, hp, status, moves) =>
      `파티 ${partySize}마리. 선두 ${pokemon.name} 레벨 ${pokemon.level}, ${hp}${status}.${moves}`,
    partyBasic: (partySize, pokemon) =>
      `파티 ${partySize}마리. 선두 ${pokemon.name} 레벨 ${pokemon.level}.`,
    hp: (currentHp, maxHp) => `HP ${currentHp}/${maxHp}`,
    hpUnknown: "HP 정보 없음",
    status: status => `, 상태 ${status}`,
    moves: moves => ` 기술 ${moves}.`,
    connection: {
      online: "연결됨",
      connecting: "연결 중",
      offline: "연결 끊김",
    },
    pokemonStatus: {
      poisoned: "독",
      badlyPoisoned: "맹독",
      asleep: "잠듦",
      frozen: "얼음",
      burned: "화상",
      paralyzed: "마비",
      fainted: "전투불능",
      normal: "정상",
    },
  },
  "en-US": {
    trainerPreparing: "Preparing trainer information.",
    noParty: "No party Pokémon selected.",
    solo: "Solo play.",
    room: connectionStatus => `Multiplayer, ${connectionStatus}.`,
    tournament: "Tournament.",
    waiting: (ready, total) => `Lobby, ${ready} of ${total} ready.`,
    roundStarting: "Preparing to explore.",
    exploration: "Exploring the field.",
    wildBattle: "Battling a wild Pokémon.",
    tournamentComplete: "Tournament complete.",
    roomClosed: "Room closed.",
    opponent: displayName => `Current opponent: ${displayName}.`,
    waitingForMatch: "Waiting for the next match.",
    spectator: "Your role: spectator.",
    participant: "Your role: participant.",
    scoring: "Scores are cumulative within this game.",
    party: (partySize, pokemon, hp, status, moves) =>
      `Party of ${partySize}. Lead ${pokemon.name}, level ${pokemon.level}, ${hp}${status}.${moves}`,
    partyBasic: (partySize, pokemon) =>
      `Party of ${partySize}. Lead ${pokemon.name}, level ${pokemon.level}.`,
    hp: (currentHp, maxHp) => `HP ${currentHp}/${maxHp}`,
    hpUnknown: "HP unavailable",
    status: status => `, status ${status}`,
    moves: moves => ` Moves: ${moves}.`,
    connection: {
      online: "connected",
      connecting: "connecting",
      offline: "disconnected",
    },
    pokemonStatus: {
      poisoned: "poisoned",
      badlyPoisoned: "badly poisoned",
      asleep: "asleep",
      frozen: "frozen",
      burned: "burned",
      paralyzed: "paralyzed",
      fainted: "fainted",
      normal: "normal",
    },
  },
  "ja-JP": {
    trainerPreparing: "トレーナー情報を準備しています。",
    noParty: "パーティのポケモンが選択されていません。",
    solo: "ソロプレイ。",
    room: connectionStatus => `マルチプレイ、${connectionStatus}。`,
    tournament: "トーナメント。",
    waiting: (ready, total) => `ロビー、準備完了 ${ready}/${total}。`,
    roundStarting: "探索開始前の準備中。",
    exploration: "フィールド探索中。",
    wildBattle: "野生のポケモンとバトル中。",
    tournamentComplete: "トーナメント完了。",
    roomClosed: "ルーム終了。",
    opponent: displayName => `現在の相手 ${displayName}。`,
    waitingForMatch: "次の対戦を待っています。",
    spectator: "自分の役割は観戦者です。",
    participant: "自分の役割は参加者です。",
    scoring: "スコアは今回のゲーム内で累計されます。",
    party: (partySize, pokemon, hp, status, moves) =>
      `パーティ ${partySize}匹。先頭 ${pokemon.name}、レベル ${pokemon.level}、${hp}${status}。${moves}`,
    partyBasic: (partySize, pokemon) =>
      `パーティ ${partySize}匹。先頭 ${pokemon.name}、レベル ${pokemon.level}。`,
    hp: (currentHp, maxHp) => `HP ${currentHp}/${maxHp}`,
    hpUnknown: "HP情報なし",
    status: status => `、状態 ${status}`,
    moves: moves => ` わざ: ${moves}。`,
    connection: {
      online: "接続済み",
      connecting: "接続中",
      offline: "切断",
    },
    pokemonStatus: {
      poisoned: "どく",
      badlyPoisoned: "もうどく",
      asleep: "ねむり",
      frozen: "こおり",
      burned: "やけど",
      paralyzed: "まひ",
      fainted: "ひんし",
      normal: "正常",
    },
  },
};

export interface AccessibleGameSummaryOptions {
  omitMutablePartyState?: boolean;
  battleKind?: BattlePresentationState["battleKind"];
  battlePokemon?: Pick<PlayerPokemon, "name" | "level">;
}

export function createAccessibleGameSummary(
  state: GameState,
  locale?: string | null,
  options: AccessibleGameSummaryOptions = {},
): string {
  const resolvedLocale = resolvePokeLoungeLocale(locale);
  const copy = ACCESSIBLE_SUMMARY_COPY[resolvedLocale];
  const player = state.playersById[state.currentPlayerId];

  if (!player) {
    return copy.trainerPreparing;
  }

  const activePokemon =
    player.party.find(function findItem(slot) {
      return slot.slotIndex === player.activePartySlotIndex;
    })?.pokemon ??
    player.party.find(function findItem(slot) {
      return slot.pokemon;
    })?.pokemon;
  const projection = state.tournament.serverProjection;
  const activeMatch = projection
    ? findCurrentMatch(projection.tournament.bracket, projection.tournament.activeMatchId)
    : null;
  const partySize = player.party.filter(function filterItem(slot) {
    return slot.pokemon;
  }).length;
  const partySummary = activePokemon
    ? options.omitMutablePartyState
      ? copy.partyBasic(partySize, {
          ...activePokemon,
          ...options.battlePokemon,
          name: localizePokemonName(
            options.battlePokemon?.name ?? activePokemon.name,
            resolvedLocale,
          ),
        })
      : createPokemonSummary(activePokemon, partySize, copy, resolvedLocale)
    : copy.noParty;

  if (!projection) {
    const modeSummary =
      state.session.roomId && state.session.roomId !== "local-preview"
        ? copy.room(copy.connection[state.session.connectionStatus])
        : copy.solo;

    return `${modeSummary} ${partySummary}`;
  }

  if (options.battleKind === "wild") return `${copy.wildBattle} ${partySummary}`;
  if (projection.roomStatus === "round-started") {
    const status =
      projection.roomRound.startedAtMs === null ? copy.roundStarting : copy.exploration;
    return `${status} ${partySummary}`;
  }

  const ownParticipant = projection.participants.find(function findItem(participant) {
    return participant.playerId === projection.ownPlayerId;
  });
  const opponent = activeMatch?.participantIds.includes(projection.ownPlayerId)
    ? [activeMatch.participantA, activeMatch.participantB].find(function findItem(participant) {
        return participant.playerId !== projection.ownPlayerId;
      })
    : null;
  const readyParticipants = projection.participants.filter(function filterItem(participant) {
    return participant.role === "participant" && participant.ready;
  }).length;
  const totalParticipants = projection.participants.filter(function filterItem(participant) {
    return participant.role === "participant";
  }).length;
  const stageSummary =
    projection.roomStatus === "waiting"
      ? copy.waiting(readyParticipants, totalParticipants)
      : projection.roomStatus === "completed"
        ? copy.tournamentComplete
        : projection.roomStatus === "closed"
          ? copy.roomClosed
          : opponent
            ? copy.opponent(localizeTrainerName(opponent.displayName, resolvedLocale))
            : copy.waitingForMatch;
  const roleSummary = ownParticipant?.role === "spectator" ? copy.spectator : copy.participant;

  return `${copy.tournament} ${stageSummary} ${roleSummary} ${copy.scoring} ${partySummary}`;
}

interface AccessibleSceneCopy {
  field: string;
  battleHealth(
    playerCurrent: string,
    playerMax: string,
    opponentCurrent: string,
    opponentMax: string,
  ): string;
  spectatorHealth(
    playerName: string,
    playerPokemon: string,
    playerCurrent: string,
    playerMax: string,
    opponentName: string,
    opponentPokemon: string,
    opponentCurrent: string,
    opponentMax: string,
  ): string;
  battleCommand(command: string): string;
  moveSelected(pp: string, maxPp: string): string;
  chooseMove: string;
  moveReplacementSelected: string;
  moveReplacementChecking: string;
  partySelected(currentHp: string, maxHp: string): string;
  chooseParty: string;
  forcedSwitch(selection: string): string;
  bagSelected(quantity: string): string;
  chooseBagItem: string;
  bagTarget(hp: string): string;
  bagEmpty: string;
  battleUpdated: string;
  gameUpdated: string;
  command: Record<string, string>;
}

const ACCESSIBLE_SCENE_COPY: Record<Exclude<PokeLoungeLocale, "ko-KR">, AccessibleSceneCopy> = {
  "en-US": {
    field: "Exploring the field",
    battleHealth: (playerCurrent, playerMax, opponentCurrent, opponentMax) =>
      `Your Pokémon HP ${playerCurrent}/${playerMax}. Opponent Pokémon HP ${opponentCurrent}/${opponentMax}.`,
    spectatorHealth: (
      playerName,
      playerPokemon,
      playerCurrent,
      playerMax,
      opponentName,
      opponentPokemon,
      opponentCurrent,
      opponentMax,
    ) =>
      `Spectating. ${playerName}'s ${playerPokemon} HP ${playerCurrent}/${playerMax}. ${opponentName}'s ${opponentPokemon} HP ${opponentCurrent}/${opponentMax}.`,
    battleCommand: command => `Battle command selected: ${command}.`,
    moveSelected: (pp, maxPp) => `Move selected. PP ${pp}/${maxPp}.`,
    chooseMove: "Choose a move.",
    moveReplacementSelected: "Selected the move to forget before learning the new move.",
    moveReplacementChecking: "Confirming move replacement.",
    partySelected: (currentHp, maxHp) =>
      `Pokémon selected for switching. HP ${currentHp}/${maxHp}.`,
    chooseParty: "Choose a Pokémon to switch in.",
    forcedSwitch: selection => `Your lead Pokémon fainted, so you must switch. ${selection}`,
    bagSelected: quantity => `Bag item selected. ${quantity} remaining.`,
    chooseBagItem: "Choose an item to use.",
    bagTarget: hp => `Bag target selected. HP ${hp}.`,
    bagEmpty: "There are no usable items in the bag.",
    battleUpdated: "Battle status updated.",
    gameUpdated: "Game status updated.",
    command: {
      싸운다: "Fight",
      가방: "Bag",
      몬스터볼: "Poké Ball",
      포켓몬: "Pokémon",
      도망: "Run",
    },
  },
  "ja-JP": {
    field: "フィールド探索中",
    battleHealth: (playerCurrent, playerMax, opponentCurrent, opponentMax) =>
      `自分のポケモン HP ${playerCurrent}/${playerMax}。相手のポケモン HP ${opponentCurrent}/${opponentMax}。`,
    spectatorHealth: (
      playerName,
      playerPokemon,
      playerCurrent,
      playerMax,
      opponentName,
      opponentPokemon,
      opponentCurrent,
      opponentMax,
    ) =>
      `観戦中。${playerName}の${playerPokemon} HP ${playerCurrent}/${playerMax}。${opponentName}の${opponentPokemon} HP ${opponentCurrent}/${opponentMax}。`,
    battleCommand: command => `バトルコマンド「${command}」を選択。`,
    moveSelected: (pp, maxPp) => `わざを選択。PP ${pp}/${maxPp}。`,
    chooseMove: "使用するわざを選んでください。",
    moveReplacementSelected: "新しいわざを覚えるため、忘れるわざを選びました。",
    moveReplacementChecking: "わざの入れ替えを確認しています。",
    partySelected: (currentHp, maxHp) => `交代するポケモンを選択。HP ${currentHp}/${maxHp}。`,
    chooseParty: "交代するポケモンを選んでください。",
    forcedSwitch: selection => `先頭のポケモンが倒れたため、交代が必要です。${selection}`,
    bagSelected: quantity => `バッグのどうぐを選択。残り ${quantity}個。`,
    chooseBagItem: "使用するどうぐを選んでください。",
    bagTarget: hp => `バッグの対象を選択。HP ${hp}。`,
    bagEmpty: "バッグに使用できるどうぐがありません。",
    battleUpdated: "バトル状況が更新されました。",
    gameUpdated: "ゲーム状況が更新されました。",
    command: {
      싸운다: "たたかう",
      가방: "バッグ",
      몬스터볼: "モンスターボール",
      포켓몬: "ポケモン",
      도망: "にげる",
    },
  },
};

const HANGUL_PATTERN = /[\u3131-\u318e\uac00-\ud7a3]/;

export function localizePokeLoungeAccessibleSceneStatus(
  rawStatus: string,
  locale?: string | null,
): string {
  const resolvedLocale = resolvePokeLoungeLocale(locale);

  if (resolvedLocale === "ko-KR") {
    return rawStatus;
  }

  const copy = ACCESSIBLE_SCENE_COPY[resolvedLocale];
  if (rawStatus === "필드 탐색") {
    return copy.field;
  }

  const spectatorBattle = rawStatus.match(
    /^관전 중\. (.+?)의 (.+?) HP (\d+)\/(\d+)\. (.+?)의 (.+?) HP (\d+)\/(\d+)\.(?: ([\s\S]*))?$/,
  );
  if (spectatorBattle) {
    const [
      ,
      playerName,
      playerPokemon,
      playerCurrent,
      playerMax,
      opponentName,
      opponentPokemon,
      opponentCurrent,
      opponentMax,
      interaction = "",
    ] = spectatorBattle;
    return `${copy.spectatorHealth(localizeTrainerName(playerName, resolvedLocale), localizePokemonName(playerPokemon, resolvedLocale), playerCurrent, playerMax, localizeTrainerName(opponentName, resolvedLocale), localizePokemonName(opponentPokemon, resolvedLocale), opponentCurrent, opponentMax)} ${localizeBattleInteraction(interaction, copy, resolvedLocale)}`.trim();
  }

  const battle = rawStatus.match(
    /^내 .+ HP (\d+)\/(\d+)\. 상대 .+ HP (\d+)\/(\d+)\.(?: ([\s\S]*))?$/,
  );
  if (battle) {
    const [, playerCurrent, playerMax, opponentCurrent, opponentMax, interaction = ""] = battle;
    return `${copy.battleHealth(playerCurrent, playerMax, opponentCurrent, opponentMax)} ${localizeBattleInteraction(interaction, copy, resolvedLocale)}`.trim();
  }

  const bagTarget = rawStatus.match(/^가방 대상 .+, HP ([^.]+)\./);
  if (bagTarget) {
    return copy.bagTarget(bagTarget[1]);
  }

  const bagItem = rawStatus.match(/^가방 .+, 보유 (\d+)개\./);
  if (bagItem) {
    return copy.bagSelected(bagItem[1]);
  }

  if (rawStatus.startsWith("가방에 사용할 아이템이 없습니다.")) {
    return copy.bagEmpty;
  }

  const localizedRuntimeStatus = localizeRuntimeText(rawStatus, resolvedLocale);
  if (localizedRuntimeStatus !== rawStatus) {
    return localizedRuntimeStatus;
  }

  return HANGUL_PATTERN.test(rawStatus) ? copy.gameUpdated : rawStatus;
}

function localizeBattleInteraction(
  interaction: string,
  copy: AccessibleSceneCopy,
  locale: PokeLoungeLocale,
): string {
  if (!interaction) {
    return copy.battleUpdated;
  }

  const command = interaction.match(/^전투 명령 (싸운다|몬스터볼|가방|포켓몬|도망) 선택\.$/);
  if (command) {
    return copy.battleCommand(copy.command[command[1]] ?? command[1]);
  }

  const move = interaction.match(/^기술 .+ 선택\. PP (\d+)\/(\d+)\.$/);
  if (move) {
    return copy.moveSelected(move[1], move[2]);
  }

  if (interaction === "사용할 기술을 선택하세요.") {
    return copy.chooseMove;
  }

  if (
    /^.+(?:을\(를\)|[을를]) 배우기 위해 .+(?:을\(를\)|[을를]) 잊도록 선택했습니다\.$/.test(
      interaction,
    )
  ) {
    return copy.moveReplacementSelected;
  }

  if (interaction === "기술 교체를 확인하는 중입니다.") {
    return copy.moveReplacementChecking;
  }

  const party = interaction.match(/^교체 대상 .+, HP (\d+)\/(\d+)\.$/);
  if (party) {
    return copy.partySelected(party[1], party[2]);
  }

  if (interaction === "교체할 포켓몬을 선택하세요.") {
    return copy.chooseParty;
  }

  const forcedSwitch = interaction.match(/^선두 포켓몬이 쓰러져 반드시 교체해야 합니다\. (.+)$/);
  if (forcedSwitch) {
    return copy.forcedSwitch(localizeBattleInteraction(forcedSwitch[1], copy, locale));
  }

  const bag = interaction.match(/^가방 .+ 선택\. 보유 (\d+)개\.$/);
  if (bag) {
    return copy.bagSelected(bag[1]);
  }

  if (interaction === "사용할 아이템을 선택하세요.") {
    return copy.chooseBagItem;
  }

  const localized = localizeRuntimeText(interaction, locale);
  return HANGUL_PATTERN.test(localized) ? copy.battleUpdated : localized;
}

function createPokemonSummary(
  pokemon: PlayerPokemon,
  partySize: number,
  copy: AccessibleSummaryCopy,
  locale: PokeLoungeLocale,
): string {
  const hp =
    typeof pokemon.currentHp === "number" && typeof pokemon.maxHp === "number"
      ? copy.hp(Math.max(0, pokemon.currentHp), Math.max(0, pokemon.maxHp))
      : copy.hpUnknown;
  const status =
    pokemon.status && pokemon.status !== "normal"
      ? copy.status(copy.pokemonStatus[pokemon.status])
      : "";
  const moves = pokemon.moves?.length
    ? copy.moves(
        pokemon.moves
          .slice(0, 4)
          .map(function mapItem(move) {
            return `${localizeMoveName(move.name, locale)} PP ${move.pp}/${move.maxPp}`;
          })
          .join(", "),
      )
    : "";

  return copy.party(
    partySize,
    { ...pokemon, name: localizePokemonName(pokemon.name, locale) },
    hp,
    status,
    moves,
  );
}
