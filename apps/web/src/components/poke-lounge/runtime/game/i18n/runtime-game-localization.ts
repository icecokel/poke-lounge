import {
  CAPTURE_FAILURE_MESSAGES,
  HIDDEN_TARGET_BALL_MESSAGE,
  NO_PP_MESSAGE,
  RUN_FAILURE_MESSAGE,
  TRAINER_BATTLE_BALL_MESSAGES,
  TRAINER_BATTLE_RUN_MESSAGE,
} from "@poke-lounge/battle/adventure/battle/battle-texts";
import {
  withObjectParticle,
  withSubjectParticle,
  withTopicParticle,
} from "@poke-lounge/battle/battle-message-text";
import { FISHING_ACTION_LABEL } from "@poke-lounge/battle/adventure/world/fishing";
import { splitBattleCueMessage } from "@poke-lounge/battle/battle-presentation";
import {
  getPokeLoungeCopy,
  resolvePokeLoungeLocale,
  type PokeLoungeLocale,
} from "../../../poke-lounge-copy";
import type { BattlePokemonStatus } from "../battle/battle-types";
import type { BattlePresentationState } from "../battle/battle-ui-store";
import type { MobileBattleUiState } from "../ui/mobile-battle-ui";
import type { MobileWorldUiState } from "../ui/mobile-world-ui";
import {
  isBattleEngineSentence,
  rewordBattleSentence,
  type BattleSideNames,
} from "./battle-message-wording";
import {
  BALL_WILD_ONLY_MESSAGE,
  DEFERRED_MOVE_MESSAGE,
  EFFECT_UNSUPPORTED_LABEL,
  ELIMINATED_WAITING_MESSAGE,
  EXPLORATION_GUIDE_MESSAGE,
  FIELD_CONTROLS_TITLE,
  FIELD_EXPLORATION_STATUS,
  GROWTH_SAVE_FAILED_MESSAGE,
  HEAL_PARTY_LABEL,
  MOVE_REPLACEMENT_TITLE,
  OPPONENT_CHOICE_WAITING_MESSAGE,
  OTHER_PLAYERS_PREPARING_MESSAGE,
  PARTY_HEALED_MESSAGE,
  PARTY_LABEL,
  PARTY_SAVE_FAILED_MESSAGE,
  PC_BOX_LABEL,
  PLAZA_FIELD_AREA_LABEL,
  PREPARATION_OVER_MESSAGE,
  SECONDARY_EFFECT_UNSUPPORTED_LABEL,
  SERVER_BATTLE_UNAVAILABLE_MESSAGE,
  SOLO_CHALLENGE_LABEL,
  SOUTH_FIELD_AREA_LABEL,
  STARTER_SELECTION_WAITING_MESSAGE,
  TOURNAMENT_WAITING_MESSAGE,
  WEST_FIELD_AREA_LABEL,
} from "./scene-texts";
import catalogJson from "./runtime-game-terms.generated.json";

type RuntimeTranslationLocale = Exclude<PokeLoungeLocale, "ko-KR">;
type LocalizedTerm = Record<RuntimeTranslationLocale, string>;
type LocalizedItem = Record<
  RuntimeTranslationLocale,
  { readonly description: string; readonly name: string }
>;

interface RuntimeTermCatalog {
  readonly pokemon: Record<string, LocalizedTerm>;
  readonly moves: Record<string, LocalizedTerm>;
  readonly types: Record<string, LocalizedTerm>;
  readonly items: Record<string, LocalizedItem>;
  readonly battleItems: Record<string, LocalizedTerm>;
}

const catalog = catalogJson as RuntimeTermCatalog;

const BATTLE_STATUS_MESSAGES: Record<string, LocalizedTerm> = {
  독: { "en-US": "was poisoned!", "ja-JP": "はどく状態になった！" },
  맹독: { "en-US": "was badly poisoned!", "ja-JP": "はもうどく状態になった！" },
  화상: { "en-US": "was burned!", "ja-JP": "はやけどを負った！" },
  마비: { "en-US": "was paralyzed!", "ja-JP": "はまひしてしまった！" },
  잠듦: { "en-US": "fell asleep!", "ja-JP": "は眠ってしまった！" },
  얼음: { "en-US": "was frozen solid!", "ja-JP": "は凍ってしまった！" },
  혼란: { "en-US": "became confused!", "ja-JP": "は混乱した！" },
  상태이상: { "en-US": "got a status condition!", "ja-JP": "は状態異常になった！" },
};

const BATTLE_EFFECT_NAMES: Record<string, LocalizedTerm> = {
  독: { "en-US": "poison", "ja-JP": "どく" },
  맹독: { "en-US": "bad poison", "ja-JP": "もうどく" },
  화상: { "en-US": "its burn", "ja-JP": "やけど" },
  마비: { "en-US": "paralysis", "ja-JP": "まひ" },
  잠듦: { "en-US": "sleep", "ja-JP": "ねむり" },
  얼음: { "en-US": "being frozen", "ja-JP": "こおり" },
  혼란: { "en-US": "confusion", "ja-JP": "混乱" },
  풀죽음: { "en-US": "flinching", "ja-JP": "ひるみ" },
  "반동으로 인한 휴식": { "en-US": "recharging", "ja-JP": "反動" },
  "기술 효과": { "en-US": "a move effect", "ja-JP": "わざの効果" },
  추가: { "en-US": "an additional effect", "ja-JP": "追加効果" },
  날씨: { "en-US": "weather", "ja-JP": "天気" },
  비: { "en-US": "rain", "ja-JP": "雨" },
  쾌청: { "en-US": "harsh sunlight", "ja-JP": "強い日差し" },
  싸라기눈: { "en-US": "hail", "ja-JP": "あられ" },
  모래바람: { "en-US": "sandstorm", "ja-JP": "砂嵐" },
  "날씨 종료": { "en-US": "clear skies", "ja-JP": "晴れ" },
  "지닌 도구": { "en-US": "held item", "ja-JP": "持ち物" },
};

const AI_TRAINER_NAMES: Record<string, LocalizedTerm> = {
  상대: { "en-US": "Opponent", "ja-JP": "相手" },
  "미러 트레이너": { "en-US": "Mirror Trainer", "ja-JP": "ミラートレーナー" },
  "반바지 꼬마 오성": { "en-US": "Youngster Osung", "ja-JP": "たんぱんこぞう オソン" },
  "반바지 꼬마 강철": { "en-US": "Youngster Gangcheol", "ja-JP": "たんぱんこぞう ガンチョル" },
  "반바지 꼬마 정수": { "en-US": "Youngster Jeongsu", "ja-JP": "たんぱんこぞう ジョンス" },
  "곤충채집소년 미키": { "en-US": "Bug Catcher Miki", "ja-JP": "むしとりしょうねん ミキ" },
  "곤충채집소년 광일": { "en-US": "Bug Catcher Gwangil", "ja-JP": "むしとりしょうねん グァンイル" },
  "피크닉걸 은향": { "en-US": "Picnicker Eunhyang", "ja-JP": "ピクニックガール ウニャン" },
  "캠프보이 고광": { "en-US": "Camper Gogwang", "ja-JP": "キャンプボーイ ゴグァン" },
  "낚시꾼 세형": { "en-US": "Fisher Sehyung", "ja-JP": "つりびと セヒョン" },
  "낚시꾼 주원": { "en-US": "Fisher Juwon", "ja-JP": "つりびと ジュウォン" },
  "낚시꾼 태명": { "en-US": "Fisher Taemyeong", "ja-JP": "つりびと テミョン" },
  "새조련사 선정": { "en-US": "Bird Keeper Seonjeong", "ja-JP": "とりつかい ソンジョン" },
  "등산가 스톰": { "en-US": "Hiker Storm", "ja-JP": "やまおとこ ストーム" },
  "애호가클럽 동휘": { "en-US": "Pokéfan Donghwi", "ja-JP": "だいすきクラブ ドンフィ" },
  "쌍둥이 아롱&다롱": { "en-US": "Twins Arong & Darong", "ja-JP": "ふたごちゃん アロン＆ダロン" },
  "불놀이꾼 다인": { "en-US": "Firebreather Dain", "ja-JP": "ひふきやろう ダイン" },
  "선원 시현": { "en-US": "Sailor Sihyeon", "ja-JP": "ふなのり シヒョン" },
  "저글러 죤": { "en-US": "Juggler John", "ja-JP": "ジャグラー ジョン" },
  "피크닉걸 진미": { "en-US": "Picnicker Jinmi", "ja-JP": "ピクニックガール ジンミ" },
};

export const ACTION_UNAVAILABLE_MESSAGE = "선택한 행동을 사용할 수 없습니다.";
export const MOVE_CHOICE_OVERTAKEN_MESSAGE =
  "다음 경기가 배정되어 선택한 기술을 반영하지 못했습니다.";
export const MOVE_CHOICE_TIMEOUT_DEFERRED_MESSAGE =
  "기술 선택 시간이 끝났습니다. 고르지 못한 기술은 필드로 돌아가면 다시 고를 수 있습니다.";
export const MOVE_CHOICE_TIMEOUT_SKIPPED_MESSAGE =
  "기술 선택 시간이 끝났습니다. 선택하지 않은 기술은 배우지 않습니다.";
/** The battle engine's own sentence; localizeBattleMessage words it. */
export const formatHpRestoredMessage = (pokemonName: string) => `${pokemonName}의 HP가 회복되었다!`;
/** The battle engine's own sentence. Only sleep and freezing always explain a lost turn. */
export const formatCannotActMessage = (pokemonName: string, status: BattlePokemonStatus) =>
  `${withTopicParticle(pokemonName)} ${
    status === "asleep" ? "잠듦" : status === "frozen" ? "얼음" : "기술 효과"
  } 때문에 행동할 수 없다!`;
/** Stands in for a trainer whose name is not known; localizeTrainerName translates it. */
export const UNKNOWN_TRAINER_NAME = "플레이어";
/** Both are translated by the matching sentences in RUNTIME_TEXT_PATTERNS. */
export const formatOwnSendOutMessage = (pokemonName: string) => `가랏! ${pokemonName}!`;
export const formatTrainerSendOutMessage = (trainerName: string, pokemonName: string) =>
  `${withSubjectParticle(trainerName)} ${withObjectParticle(pokemonName)} 내보냈다!`;
/** The battle engine's own sentence, for damage outside an attack. */
export const formatDamageMessage = (pokemonName: string, cause: BattlePokemonStatus) =>
  `${pokemonName}에게 ${
    cause === "poisoned" || cause === "badlyPoisoned" ? "독" : cause === "burned" ? "화상" : "추가"
  } 데미지!`;
/** Translated by the matching sentence in RUNTIME_TEXT_PATTERNS. */
export const formatCaptureSentToBoxMessage = (pokemonName: string) =>
  `포획한 ${pokemonName}, 파티가 가득 차 PC 박스로 전송했습니다.`;
/** Translated by the matching sentences in RUNTIME_TEXT_PATTERNS. */
export const formatFieldInteractionHint = (interactionKey: string, action: string) =>
  `${interactionKey} · ${action}`;
export const formatWaitingTrainers = (trainerNames: readonly string[], seconds: number) =>
  `${trainerNames.join(", ")} · 최대 ${seconds}초`;

const EXACT_RUNTIME_TEXT: Record<string, LocalizedTerm> = {
  [UNKNOWN_TRAINER_NAME]: { "en-US": "Player", "ja-JP": "プレイヤー" },
  [EXPLORATION_GUIDE_MESSAGE]: {
    "en-US": "Enter the tall grass to meet and train Pokémon!",
    "ja-JP": "草むらに入ってポケモンと出会い、育てましょう！",
  },
  "공격이 빗나갔다!": { "en-US": "The attack missed!", "ja-JP": "攻撃は外れた！" },
  "효과가 없다!": { "en-US": "It had no effect!", "ja-JP": "効果がない！" },
  "하지만 실패했다!": { "en-US": "But it failed!", "ja-JP": "しかし失敗した！" },
  "효과가 굉장했다!": { "en-US": "It's super effective!", "ja-JP": "効果は抜群だ！" },
  "그러나 아무 일도 일어나지 않았다!": {
    "en-US": "But nothing happened!",
    "ja-JP": "しかし何も起こらなかった！",
  },
  [BALL_WILD_ONLY_MESSAGE]: {
    "en-US": "You can only throw Poké Balls at wild Pokémon.",
    "ja-JP": "モンスターボールは野生のポケモンにだけ投げられます。",
  },
  [MOVE_CHOICE_OVERTAKEN_MESSAGE]: {
    "en-US": "The next match was assigned before the selected moves could be saved.",
    "ja-JP": "次の試合が決まったため、選んだわざを反映できませんでした。",
  },
  [GROWTH_SAVE_FAILED_MESSAGE]: {
    "en-US": "Couldn't save the growth results. Please confirm again.",
    "ja-JP": "成長結果を保存できませんでした。もう一度確認してください。",
  },
  [PARTY_SAVE_FAILED_MESSAGE]: {
    "en-US": "Couldn't save your party. Please confirm again.",
    "ja-JP": "手持ちを保存できませんでした。もう一度確認してください。",
  },
  [MOVE_CHOICE_TIMEOUT_DEFERRED_MESSAGE]: {
    "en-US": "Move selection time is up. You can choose the remaining moves back on the field.",
    "ja-JP": "わざを選ぶ時間が終了しました。選べなかったわざはフィールドに戻ると選び直せます。",
  },
  [MOVE_CHOICE_TIMEOUT_SKIPPED_MESSAGE]: {
    "en-US": "Move selection time is up. Unselected moves will not be learned.",
    "ja-JP": "わざを選ぶ時間が終了しました。選ばなかったわざは覚えません。",
  },
  대화: { "en-US": "Talk", "ja-JP": "話す" },
  "확인하면 포켓몬이 파티에 합류하고 필드로 돌아갑니다.": {
    "en-US": "Confirm to add this Pokémon to your party and return to the field.",
    "ja-JP": "決定すると、このポケモンを手持ちに加えてフィールドに戻ります。",
  },
  "파티가 가득 찼습니다. 확인하면 포켓몬을 PC 박스로 보내고 필드로 돌아갑니다.": {
    "en-US":
      "Your party is full. Confirm to send this Pokémon to the PC Box and return to the field.",
    "ja-JP":
      "手持ちがいっぱいです。決定すると、このポケモンをPCボックスに送ってフィールドに戻ります。",
  },
  "확인을 누르면 필드로 돌아갑니다.": {
    "en-US": "Confirm to return to the field.",
    "ja-JP": "決定するとフィールドに戻ります。",
  },
  "전투가 종료되었다. 확인을 누르면 필드로 돌아간다.": {
    "en-US": "The battle is over. Confirm to return to the field.",
    "ja-JP": "バトルが終了しました。決定するとフィールドに戻ります。",
  },
  "전투가 종료되었습니다.": { "en-US": "The battle has ended.", "ja-JP": "バトルが終了しました。" },
  [TRAINER_BATTLE_RUN_MESSAGE]: {
    "en-US": "No! There's no running from a Trainer battle!",
    "ja-JP": "だめだ！ 勝負の最中に相手に背中を見せられない！",
  },
  [RUN_FAILURE_MESSAGE]: { "en-US": "Can't escape!", "ja-JP": "逃げられない！" },
  "무사히 도망쳤다!": { "en-US": "Got away safely!", "ja-JP": "無事に逃げ切れた！" },
  "야생 포켓몬이 도망쳤다!": {
    "en-US": "The wild Pokémon fled!",
    "ja-JP": "野生のポケモンは逃げ出した！",
  },
  "아이템이 없다!": { "en-US": "You don't have that item!", "ja-JP": "どうぐを持っていない！" },
  "아직 사용할 수 없다.": { "en-US": "You can't use that yet.", "ja-JP": "まだ使えません。" },
  "지금은 쓸 수 없다.": { "en-US": "You can't use that now.", "ja-JP": "今は使えません。" },
  "효과가 없다.": { "en-US": "It had no effect.", "ja-JP": "効果がありません。" },
  "효과가 없는 것 같다...": {
    "en-US": "It doesn't seem to affect the target...",
    "ja-JP": "効果がないようだ...",
  },
  "효과는 굉장했다!": {
    "en-US": "It's super effective!",
    "ja-JP": "効果は抜群だ！",
  },
  "효과가 별로인 듯하다...": {
    "en-US": "It's not very effective...",
    "ja-JP": "効果はいまひとつのようだ...",
  },
  [TRAINER_BATTLE_BALL_MESSAGES[0]]: {
    "en-US": "The Trainer blocked the Ball!",
    "ja-JP": "トレーナーにボールをはじかれた！",
  },
  [TRAINER_BATTLE_BALL_MESSAGES[1]]: {
    "en-US": "Don't be a thief!",
    "ja-JP": "人のものをとったら泥棒！",
  },
  [HIDDEN_TARGET_BALL_MESSAGE]: {
    "en-US": "It's no good! It's impossible to aim at a Pokémon that's not in sight!",
    "ja-JP": "だめだ！ポケモンの姿が見えないので狙いがさだめられない！",
  },
  [SERVER_BATTLE_UNAVAILABLE_MESSAGE]: {
    "en-US": "You can't use that in a server battle.",
    "ja-JP": "サーバー対戦では使えません。",
  },
  [ACTION_UNAVAILABLE_MESSAGE]: {
    "en-US": "That action is unavailable.",
    "ja-JP": "選んだ行動は使えません。",
  },
  "교체할 수 없다.": { "en-US": "You can't switch now.", "ja-JP": "交代できません。" },
  "교체할 수 없다!": { "en-US": "You can't switch now!", "ja-JP": "交代できない！" },
  "지금은 그 행동을 할 수 없다.": {
    "en-US": "You can't do that right now.",
    "ja-JP": "今はその行動を取れません。",
  },
  [CAPTURE_FAILURE_MESSAGES[0]]: {
    "en-US": "Oh, no! The Pokémon broke free!",
    "ja-JP": "だめだ！ ポケモンがボールから出てしまった！",
  },
  [CAPTURE_FAILURE_MESSAGES[1]]: {
    "en-US": "Aww! It appeared to be caught!",
    "ja-JP": "ああ！ 捕まえたと思ったのに！",
  },
  [CAPTURE_FAILURE_MESSAGES[2]]: {
    "en-US": "Aargh! Almost had it!",
    "ja-JP": "残念！ もう少しで捕まえられたのに！",
  },
  [CAPTURE_FAILURE_MESSAGES[3]]: {
    "en-US": "Shoot! It was so close, too!",
    "ja-JP": "惜しい！ あとちょっとのところだったのに！",
  },
  [NO_PP_MESSAGE]: {
    "en-US": "There's no PP left for this move!",
    "ja-JP": "わざの残りポイントがない！",
  },
  기술: { "en-US": "Move", "ja-JP": "わざ" },
  "빈 슬롯이다.": { "en-US": "That slot is empty.", "ja-JP": "そのスロットは空です。" },
  "쓰러진 포켓몬은 나올 수 없다.": {
    "en-US": "A fainted Pokémon can't battle.",
    "ja-JP": "ひんしのポケモンは出せません。",
  },
  "이미 나와 있다.": {
    "en-US": "That Pokémon is already in battle.",
    "ja-JP": "すでにバトル中です。",
  },
  "그 기술은 사용할 수 없다.": {
    "en-US": "That move can't be used.",
    "ja-JP": "そのわざは使えません。",
  },
  "급소에 맞았다!": { "en-US": "A critical hit!", "ja-JP": "急所に当たった！" },
  "승리했습니다.": { "en-US": "You won.", "ja-JP": "勝利しました。" },
  "패배했습니다.": { "en-US": "You lost.", "ja-JP": "敗北しました。" },
  "비겼습니다.": { "en-US": "It's a draw.", "ja-JP": "引き分けました。" },
  "교체할 포켓몬을 선택해 주세요.": {
    "en-US": "Choose a Pokémon to switch in.",
    "ja-JP": "交代するポケモンを選んでください。",
  },
  [OPPONENT_CHOICE_WAITING_MESSAGE]: {
    "en-US": "Waiting for the other trainer...",
    "ja-JP": "相手の選択を待っています...",
  },
  [ELIMINATED_WAITING_MESSAGE]: {
    "en-US": "Eliminated. Waiting for the remaining matches...",
    "ja-JP": "敗退しました。残りの試合を待っています…",
  },
  "상대가 다음 포켓몬을 고르고 있습니다...": {
    "en-US": "The opponent is choosing their next Pokémon...",
    "ja-JP": "相手が次のポケモンを選んでいます...",
  },
  "서버 상태를 다시 불러오는 중...": {
    "en-US": "Reloading server status...",
    "ja-JP": "サーバーの状態を再読み込みしています...",
  },
  "아래 터치 화면에서 행동을 선택하세요.": {
    "en-US": "Choose an action on the touch controls below.",
    "ja-JP": "下のタッチ画面で行動を選んでください。",
  },
  "전투 처리를 기다리는 중입니다.": {
    "en-US": "Waiting for the battle to resolve.",
    "ja-JP": "バトル処理を待っています。",
  },
  [EFFECT_UNSUPPORTED_LABEL]: { "en-US": "Effect unsupported", "ja-JP": "効果未対応" },
  [SECONDARY_EFFECT_UNSUPPORTED_LABEL]: {
    "en-US": "Secondary effect unsupported",
    "ja-JP": "追加効果未対応",
  },
  [PARTY_HEALED_MESSAGE]: {
    "en-US": "All of your Pokémon are fully healed.",
    "ja-JP": "ポケモンはみんな元気になりました。",
  },
  "사용할 아이템이 없다.": {
    "en-US": "There are no usable items.",
    "ja-JP": "使えるどうぐがありません。",
  },
  "사용할 아이템이 없습니다.": {
    "en-US": "There are no usable items.",
    "ja-JP": "使えるどうぐがありません。",
  },
  "대상 포켓몬이 없다.": {
    "en-US": "There is no target Pokémon.",
    "ja-JP": "対象のポケモンがいません。",
  },
  "사용할 아이템을 다시 선택해라.": {
    "en-US": "Choose an item again.",
    "ja-JP": "使うどうぐを選び直してください。",
  },
  "기술 교체를 완료할 수 없다.": {
    "en-US": "Move replacement couldn't be completed.",
    "ja-JP": "わざの入れ替えを完了できません。",
  },
  "기술 교체 선택을 완료할 수 없다.": {
    "en-US": "Move replacement couldn't be completed.",
    "ja-JP": "わざの入れ替えを完了できません。",
  },
  [DEFERRED_MOVE_MESSAGE]: {
    "en-US": "You can choose the moves you didn't get to select during the tournament.",
    "ja-JP": "トーナメントで選べなかったわざを選び直せます。",
  },
  "싸울 포켓몬이 없어집니다!": {
    "en-US": "That’s your last Pokémon!",
    "ja-JP": "戦えるポケモンがいなくなります！",
  },
  "선택한 파티 슬롯이 비어 있다.": {
    "en-US": "The selected party slot is empty.",
    "ja-JP": "選んだ手持ちスロットは空です。",
  },
  "박스가 비어 있다.": { "en-US": "The Box is empty.", "ja-JP": "ボックスは空です。" },
  "데려올 포켓몬을 선택해라.": {
    "en-US": "Choose a Pokémon to take out.",
    "ja-JP": "連れ出すポケモンを選んでください。",
  },
  "맡길 포켓몬을 선택해라.": {
    "en-US": "Choose a Pokémon to deposit.",
    "ja-JP": "預けるポケモンを選んでください。",
  },
  "교체할 파티 포켓몬을 선택해라.": {
    "en-US": "Choose a party Pokémon to swap.",
    "ja-JP": "入れ替える手持ちポケモンを選んでください。",
  },
  "기절한 포켓몬은 선두 슬롯으로 교체할 수 없다.": {
    "en-US": "A fainted Pokémon can't be moved into the lead slot.",
    "ja-JP": "ひんしのポケモンは先頭スロットに移せません。",
  },
  "선택한 박스 슬롯이 비어 있다.": {
    "en-US": "The selected Box slot is empty.",
    "ja-JP": "選んだボックスのスロットは空です。",
  },
  "선택할 수 없는 예측이다.": {
    "en-US": "That prediction is unavailable.",
    "ja-JP": "その予想は選べません。",
  },
  "정산할 수 없다.": { "en-US": "The result couldn't be settled.", "ja-JP": "精算できません。" },
  "사용할 수 없는 아이템이다.": {
    "en-US": "That item can't be used.",
    "ja-JP": "そのどうぐは使えません。",
  },
  "멀티플레이 방의 최대 인원 8명이 모두 접속 중입니다.": {
    "en-US": "The multiplayer room is full with 8 connected players.",
    "ja-JP": "マルチプレイルームは接続中の8人で満員です。",
  },
  "쓰러진 포켓몬에게는 사용할 수 없다.": {
    "en-US": "You can't use that on a fainted Pokémon.",
    "ja-JP": "ひんしのポケモンには使えません。",
  },
  [FIELD_EXPLORATION_STATUS]: { "en-US": "Exploring the field", "ja-JP": "フィールド探索中" },
  [FIELD_CONTROLS_TITLE]: { "en-US": "Field controls", "ja-JP": "フィールド操作" },
  "필드 단축키": { "en-US": "Field shortcuts", "ja-JP": "フィールドのショートカット" },
  "필드 터치 조작": { "en-US": "Field touch controls", "ja-JP": "フィールドのタッチ操作" },
  [MOVE_REPLACEMENT_TITLE]: { "en-US": "Replace a move", "ja-JP": "わざの入れ替え" },
  [PC_BOX_LABEL]: { "en-US": "PC Box", "ja-JP": "PCボックス" },
  [PARTY_LABEL]: { "en-US": "Party", "ja-JP": "手持ち" },
  [HEAL_PARTY_LABEL]: { "en-US": "Heal party", "ja-JP": "手持ちを回復" },
  [FISHING_ACTION_LABEL]: { "en-US": "Fish", "ja-JP": "つりをする" },
  "낚싯대를 던졌다…": { "en-US": "You cast your line…", "ja-JP": "つりざおを 投げた…" },
  "낚였다!": { "en-US": "You got a bite!", "ja-JP": "つれた！" },
  "아무것도 낚이지 않았다…": { "en-US": "Not even a nibble…", "ja-JP": "なにも つれなかった…" },
  [SOLO_CHALLENGE_LABEL]: { "en-US": "Solo challenge", "ja-JP": "ソロチャレンジ" },
  [PREPARATION_OVER_MESSAGE]: {
    "en-US": "Preparation time is over",
    "ja-JP": "準備時間が終了しました",
  },
  [TOURNAMENT_WAITING_MESSAGE]: {
    "en-US": "Waiting for the tournament",
    "ja-JP": "トーナメント待機中",
  },
  "서버 토너먼트": { "en-US": "Server tournament", "ja-JP": "サーバートーナメント" },
  "전투 규칙 · 육성 파티 · 레벨 유지": {
    "en-US": "Battle rules · trained party · levels retained",
    "ja-JP": "バトルルール · 育成した手持ち · レベル維持",
  },
  "대진 확정 대기": { "en-US": "Waiting for the bracket", "ja-JP": "組み合わせ確定待ち" },
  "대기실 · 모든 사람이 준비하면 방장이 시작": {
    "en-US": "Lobby · the host starts when everyone is ready",
    "ja-JP": "ロビー · 全員の準備後にホストが開始",
  },
  "토너먼트 완료": { "en-US": "Tournament complete", "ja-JP": "トーナメント完了" },
  "전투 준비 중": { "en-US": "Preparing battle", "ja-JP": "バトル準備中" },
  "방이 종료되었습니다": { "en-US": "The room has closed", "ja-JP": "ルームが終了しました" },
  "대진 준비 중": { "en-US": "Preparing bracket", "ja-JP": "組み合わせ準備中" },
  "참가 정보 확인 중": { "en-US": "Checking participant details", "ja-JP": "参加情報を確認中" },
  "서버 대전 · 현재 게임 점수 반영": {
    "en-US": "Server match · counts toward this game's score",
    "ja-JP": "サーバー対戦 · 今回のゲームのスコアに反映",
  },
  "서버 대전 준비 중": {
    "en-US": "Preparing server match",
    "ja-JP": "サーバー対戦を準備中",
  },
  "솔로 모드": { "en-US": "Solo mode", "ja-JP": "ソロモード" },
  "랭킹 미반영": { "en-US": "Not included in ranking", "ja-JP": "ランキング対象外" },
  "현재 게임": { "en-US": "Current game", "ja-JP": "今回のゲーム" },
  "토너먼트 진행": { "en-US": "Tournament in progress", "ja-JP": "トーナメント進行中" },
  결과: { "en-US": "Result", "ja-JP": "結果" },
  "최종 결과": { "en-US": "Final results", "ja-JP": "最終結果" },
  "지난 라운드 결과": { "en-US": "Previous round results", "ja-JP": "前のラウンドの結果" },
  "출발 준비": { "en-US": "Ready to start", "ja-JP": "出発準備" },
  "포켓몬 선택 대기": { "en-US": "Waiting for starter selections", "ja-JP": "パートナー選択待ち" },
  "포켓몬 선택 대기 · 모두 선택하면 함께 출발": {
    "en-US": "Waiting for starter selections · everyone starts together",
    "ja-JP": "パートナー選択待ち · 全員で出発",
  },
  [STARTER_SELECTION_WAITING_MESSAGE]: {
    "en-US": "Exploration starts together once everyone has chosen a Pokémon.",
    "ja-JP": "全員がポケモンを選ぶと、一緒に探索を開始します。",
  },
  "라운드 대기": { "en-US": "Waiting for round", "ja-JP": "ラウンド待機中" },
  "다른 플레이어를 기다리는 중...": {
    "en-US": "Waiting for other players...",
    "ja-JP": "ほかのプレイヤーを待っています...",
  },
  [OTHER_PLAYERS_PREPARING_MESSAGE]: {
    "en-US": "Waiting for other players to choose moves and get ready",
    "ja-JP": "ほかのプレイヤーのわざ選択と準備を待っています",
  },
  "8강": { "en-US": "Quarterfinal", "ja-JP": "準々決勝" },
  "4강": { "en-US": "Semifinal", "ja-JP": "準決勝" },
  결승: { "en-US": "Final", "ja-JP": "決勝" },
  "챔피언십 종료": { "en-US": "Finish championship", "ja-JP": "チャンピオンシップ終了" },
  "다음 라운드 시작": { "en-US": "Start next round", "ja-JP": "次のラウンドを開始" },
  "현재 게임 누적 점수": {
    "en-US": "Cumulative score in this game",
    "ja-JP": "今回のゲームの累計スコア",
  },
  [WEST_FIELD_AREA_LABEL]: {
    "en-US": "Lounge Town · West Wilds",
    "ja-JP": "ラウンジタウン · 西の草原",
  },
  [PLAZA_FIELD_AREA_LABEL]: {
    "en-US": "Lounge Town · Central Plaza",
    "ja-JP": "ラウンジタウン · 中央広場",
  },
  [SOUTH_FIELD_AREA_LABEL]: {
    "en-US": "Lounge Town · South Path",
    "ja-JP": "ラウンジタウン · 南の遊歩道",
  },
};

interface RuntimeTextPattern {
  readonly pattern: RegExp;
  readonly replace: Record<
    RuntimeTranslationLocale,
    (match: string, ...groups: string[]) => string
  >;
}

const RUNTIME_TEXT_PATTERNS: readonly RuntimeTextPattern[] = [
  pattern(
    /^(.+)의 상태이상이 회복되었다!$/,
    (_, name) => `${name} was cured of its status condition!`,
    (_, name) => `${name}の状態異常が治った！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) 눈을 떴다!$/,
    (_, name) => `${name} woke up!`,
    (_, name) => `${name}は目を覚ました！`,
  ),
  pattern(
    /^(.+)에게 (.+) 데미지!$/,
    (_, name, effect) => `${name} took damage from ${translateBattleEffect(effect, "en-US")}!`,
    (_, name, effect) => `${name}は${translateBattleEffect(effect, "ja-JP")}でダメージを受けた！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) (독|맹독|화상|마비|잠듦|얼음|혼란|상태이상) 상태가 되었다!$/,
    (_, name, status) => `${name} ${BATTLE_STATUS_MESSAGES[status]!["en-US"]}`,
    (_, name, status) => `${name}${BATTLE_STATUS_MESSAGES[status]!["ja-JP"]}`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) 반동으로 움직일 수 없다!$/,
    (_, name) => `${name} can't move because it must recharge!`,
    (_, name) => `${name}は反動で動けない！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) (.+) 때문에 행동할 수 없다!$/,
    (_, name, effect) => `${name} can't act because of ${translateBattleEffect(effect, "en-US")}!`,
    (_, name, effect) => `${name}は${translateBattleEffect(effect, "ja-JP")}で動けない！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) (.+)(?:을\(를\)|[을를]) 준비하고 있다!$/,
    (_, name, move) => `${name} is preparing ${move === "공격" ? "an attack" : move}!`,
    (_, name, move) => `${name}は${move === "공격" ? "攻撃" : move}を準備している！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) 다음 턴에 쉬어야 한다!$/,
    (_, name) => `${name} must recharge next turn!`,
    (_, name) => `${name}は次のターンに休まなければならない！`,
  ),
  pattern(
    /^(.+?)(?:이\(가\)|[이가]) 계속되고 있다!$/,
    (_, weather) =>
      weather === "날씨 종료"
        ? "The skies remain clear!"
        : `The ${translateBattleEffect(weather, "en-US")} continues!`,
    (_, weather) => `${translateBattleEffect(weather, "ja-JP")}が続いている！`,
  ),
  pattern(
    /^(.+?)(?:으로|로) 날씨가 바뀌었다!$/,
    (_, weather) =>
      weather === "날씨 종료"
        ? "The weather cleared up!"
        : weather === "날씨"
          ? "The weather changed!"
          : `The weather changed to ${translateBattleEffect(weather, "en-US")}!`,
    (_, weather) =>
      weather === "날씨 종료"
        ? "天気が元に戻った！"
        : weather === "날씨"
          ? "天気が変わった！"
          : `天気が${translateBattleEffect(weather, "ja-JP")}に変わった！`,
  ),
  pattern(
    /^(.+): (.+) 효과가 (적용되었다|끝났다)!$/,
    (_, name, effect, action) =>
      `${name}: ${translateBattleEffect(effect, "en-US")} ${action === "끝났다" ? "ended" : "took effect"}!`,
    (_, name, effect, action) =>
      `${name}：${translateBattleEffect(effect, "ja-JP")}の効果が${action === "끝났다" ? "切れた" : "発動した"}！`,
  ),
  pattern(
    /^(.+)의 특성이 발동했다!$/,
    (_, name) => `${name}'s Ability activated!`,
    (_, name) => `${name}の特性が発動した！`,
  ),
  pattern(
    /^(.+): (.+)(?:을\(를\)|[을를]) 사용했다!$/,
    (_, name, item) =>
      `${name} used ${item === "지닌 도구" ? "its held item" : translateBattleEffect(item, "en-US")}!`,
    (_, name, item) => `${name}は${translateBattleEffect(item, "ja-JP")}を使った！`,
  ),
  pattern(
    /^(.+): (.+)의 효과!$/,
    (_, name, item) => `${name}'s ${translateBattleEffect(item, "en-US")} took effect!`,
    (_, name, item) => `${name}の${translateBattleEffect(item, "ja-JP")}が発動した！`,
  ),
  pattern(
    /^(\d+)번 맞았다!$/,
    (_, count) => `Hit ${count} times!`,
    (_, count) => `${count}回当たった！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) 전투에서 벗어났다!$/,
    (_, name) => `${name} escaped from battle!`,
    (_, name) => `${name}はバトルから逃げ出した！`,
  ),
  pattern(
    /^(.+)[은는] 승부를 포기했다!$/,
    (_, name) => `${localizeTrainerName(name, "en-US")} forfeited the match!`,
    (_, name) => `${localizeTrainerName(name, "ja-JP")}は勝負をあきらめた！`,
  ),
  pattern(
    /^야생 (.+)(?:이\(가\)|[이가]) 나타났다!$/,
    (_, name) => `A wild ${name} appeared!`,
    (_, name) => `野生の${name}が現れた！`,
  ),
  pattern(
    /^가랏! (.+)!$/,
    (_, name) => `Go! ${name}!`,
    (_, name) => `行け！ ${name}！`,
  ),
  pattern(
    /^(.+)의 공격은 빗나갔다!$/,
    (_, name) => `${name}'s attack missed!`,
    (_, name) => `${name}の攻撃は外れた！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) 몸이 저려서 움직일 수 없다!$/,
    (_, name) => `${name} is paralyzed and can't move!`,
    (_, name) => `${name}は体がしびれて動けない！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) 반동 데미지를 입었다!$/,
    (_, name) => `${name} was hurt by recoil!`,
    (_, name) => `${name}は反動でダメージを受けた！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) 이미 독에 걸려 있다!$/,
    (_, name) => `${name} is already poisoned!`,
    (_, name) => `${name}はすでにどく状態だ！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) 이미 상태 이상이다!$/,
    (_, name) => `${name} already has a status condition!`,
    (_, name) => `${name}はすでに状態異常だ！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) 마비되어 기술이 나오기 어려워졌다!$/,
    (_, name) => `${name} was paralyzed! It may be unable to move!`,
    (_, name) => `${name}はまひして、わざが出にくくなった！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) 쓰러졌다!$/,
    (_, name) => `${name} fainted!`,
    (_, name) => `${name}は倒れた！`,
  ),
  pattern(
    /^(.+), 부탁해!$/,
    (_, name) => `Go, ${name}!`,
    (_, name) => `${name}、頼んだ！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) (.+)(?:을\(를\)|[을를]) 썼다!$/,
    (_, trainer, item) =>
      `${localizeTrainerName(trainer, "en-US")} used one ${localizeItemName(item, "en-US")}!`,
    (_, trainer, item) =>
      `${localizeTrainerName(trainer, "ja-JP")}は${localizeItemName(item, "ja-JP")}を使った！`,
  ),
  pattern(
    /^신난다-! (.+)(?:을\(를\)|[을를]) 붙잡았다!$/,
    (_, name) => `Gotcha! ${name} was caught!`,
    (_, name) => `やったー！ ${name}を捕まえたぞ！`,
  ),
  pattern(
    /^(.+)(?:와\(과\)|[와과])의 승부에서 이겼다!$/,
    (_, trainer) => `You defeated ${localizeTrainerName(trainer, "en-US")}!`,
    (_, trainer) => `${localizeTrainerName(trainer, "ja-JP")}との勝負に勝った！`,
  ),
  pattern(
    /^(.+)(?:이\(가\)|[이가]) 볼에서 나왔다!$/,
    (_, name) => `${name} broke free!`,
    (_, name) => `${name}がボールから出てしまった！`,
  ),
  // Must come before the "없다!" pattern below, which also matches this sentence.
  pattern(
    /^(.+)에게는 싸울 수 있는 포켓몬이 없다!$/,
    (_, name) => `${localizeTrainerName(name, "en-US")} is out of usable Pokémon!`,
    (_, name) => `${localizeTrainerName(name, "ja-JP")}には戦えるポケモンがいない！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) 눈앞이 하얘졌다!$/,
    (_, name) => `${localizeTrainerName(name, "en-US")} blacked out!`,
    (_, name) => `${localizeTrainerName(name, "ja-JP")}は目の前が真っ白になった！`,
  ),
  pattern(
    /^(.+)(?:이\(가\)|[이가]) 없다!$/,
    (_, name) => `You don't have any ${name}!`,
    (_, name) => `${name}を持っていない！`,
  ),
  pattern(
    /^(.+): (\d+) 경험치 · 나머지 팀원: 각각 (\d+) 경험치를 얻었다!$/,
    (_, name, lead, reserve) =>
      `${name} gained ${lead} Exp. Points; each teammate gained ${reserve}!`,
    (_, name, lead, reserve) => `${name}は経験値${lead}、控えはそれぞれ${reserve}をもらった！`,
  ),
  pattern(
    /^팀 전원이 각각 (\d+) 경험치를 얻었다!$/,
    (_, amount) => `Every party Pokémon gained ${amount} Exp. Points!`,
    (_, amount) => `手持ちの全ポケモンがそれぞれ経験値${amount}をもらった！`,
  ),
  pattern(
    /^(.+) 경험치를 (\d+) 얻었다!$/,
    (_, name, amount) => `${name} gained ${amount} Exp. Points!`,
    (_, name, amount) => `${name}は経験値を${amount}もらった！`,
  ),
  pattern(
    /^(.+?)(?:은\(는\)|[은는])? (\d+) 경험치를 얻었다!$/,
    (_, name, amount) => `${name} gained ${amount} Exp. Points!`,
    (_, name, amount) => `${name}は経験値を${amount}もらった！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) 레벨 (\d+)(?:으로|로) 올랐다!$/,
    (_, name, level) => `${name} grew to Lv.${level}!`,
    (_, name, level) => `${name}はLv.${level}になった！`,
  ),
  pattern(
    /^(.+)(?:이\(가\)|[이가]) (.+)(?:을\(를\)|[을를]) 내보냈다!$/,
    (_, trainer, name) => `${localizeTrainerName(trainer, "en-US")} sent out ${name}!`,
    (_, trainer, name) => `${localizeTrainerName(trainer, "ja-JP")}は${name}を繰り出した！`,
  ),
  pattern(
    /^(.+)의 (공격|방어|특수공격|특수방어|스피드|명중률|회피율|능력치?)(?:이\(가\)|은\(는\)|[은는이가]) 더(?: 이상)? (올라가지|오르지|떨어지지) 않는다!$/,
    (_, name, stat, direction) =>
      `${name}'s ${translateStat(stat, "en-US")} won't go ${stat === "능력" ? "any " : ""}${direction === "떨어지지" ? "lower" : "higher"}!`,
    (_, name, stat, direction) =>
      `${name}の${translateStat(stat, "ja-JP")}はこれ以上${direction === "떨어지지" ? "下がらない" : "上がらない"}！`,
  ),
  pattern(
    /^(.+)의 (공격|방어|특수공격|특수방어|스피드|명중률|회피율|능력치)(?:이\(가\)|[이가]) (크게 )?(?:올랐다|올라갔다)!$/,
    (_, name, stat, sharply) =>
      `${name}'s ${translateStat(stat, "en-US")} ${sharply ? "sharply " : ""}rose!`,
    (_, name, stat, sharply) =>
      `${name}の${translateStat(stat, "ja-JP")}が${sharply ? "ぐーんと" : ""}上がった！`,
  ),
  pattern(
    /^(.+)의 (공격|방어|특수공격|특수방어|스피드|명중률|회피율|능력치)(?:이\(가\)|[이가]) (크게 )?떨어졌다!$/,
    (_, name, stat, sharply) =>
      `${name}'s ${translateStat(stat, "en-US")} ${sharply ? "harshly " : ""}fell!`,
    (_, name, stat, sharply) =>
      `${name}の${translateStat(stat, "ja-JP")}が${sharply ? "がくっと" : ""}下がった！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) (.+)(?:을\(를\)|[을를]) 잊고 (.+)(?:을\(를\)|[을를]) 배웠다!$/,
    (_, name, oldMove, newMove) => `${name} forgot ${oldMove} and learned ${newMove}!`,
    (_, name, oldMove, newMove) => `${name}は${oldMove}を忘れて${newMove}を覚えた！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) (.+)(?:을\(를\)|[을를]) 배웠다!$/,
    (_, name, move) => `${name} learned ${move}!`,
    (_, name, move) => `${name}は${move}を覚えた！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) (.+)(?:을\(를\)|[을를]) 배우지 않았다!$/,
    (_, name, move) => `${name} did not learn ${move}.`,
    (_, name, move) => `${name}は${move}を覚えなかった。`,
  ),
  pattern(
    /^(.+)에게 (.+)(?:을\(를\)|[을를]) 사용했다!$/,
    (_, name, item) => `Used ${translateBattleEffect(item, "en-US")} on ${name}!`,
    (_, name, item) => `${name}に${translateBattleEffect(item, "ja-JP")}を使った！`,
  ),
  pattern(
    /^(.+)의 HP가 (?:회복됐다|회복되었다)!$/,
    (_, name) => `${name}'s HP was restored!`,
    (_, name) => `${name}のHPが回復した！`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) 다시 일어났다!$/,
    (_, name) => `${name} recovered from fainting!`,
    (_, name) => `${name}は元気を取り戻した！`,
  ),
  pattern(
    /^(.+)의 레벨이 올랐다!$/,
    (_, name) => `${name} gained a level!`,
    (_, name) => `${name}のレベルが上がった！`,
  ),
  pattern(
    /^(.+)의 독이 사라졌다!$/,
    (_, name) => `${name} was cured of poison!`,
    (_, name) => `${name}のどくが治った！`,
  ),
  pattern(
    /^(.+)의 (.+)!$/,
    (match, name, move) =>
      move === "기술"
        ? `${name} used a move!`
        : catalog.moves[move]
          ? `${name} used ${move}!`
          : match,
    (match, name, move) =>
      move === "기술"
        ? `${name}はわざを使った！`
        : catalog.moves[move]
          ? `${name}の${move}！`
          : match,
  ),
  pattern(
    /^포획 성공: (.+)$/,
    (_, name) => `Caught: ${name}`,
    (_, name) => `捕獲成功: ${name}`,
  ),
  pattern(
    /^(.+)(?:을\(를\)|[을를]) 사용할 대상을 선택해라\.$/,
    (_, item) => `Choose a Pokémon to use ${item} on.`,
    (_, item) => `${item}を使うポケモンを選んでください。`,
  ),
  pattern(
    /^기술이 (.+)에서 (.+?)(?:\(으\)로|으로|로) 바뀌었다!$/,
    (_, oldMove, newMove) => `${oldMove} was replaced by ${newMove}!`,
    (_, oldMove, newMove) => `${oldMove}を忘れて${newMove}を覚えた！`,
  ),
  pattern(
    /^(.+)(?:을\(를\)|[을를]) PC 박스에 보관했다\.$/,
    (_, name) => `Stored ${name} in the PC Box.`,
    (_, name) => `${name}をPCボックスに預けました。`,
  ),
  pattern(
    /^(.+)(?:을\(를\)|[을를]) 파티로 데려왔다\.$/,
    (_, name) => `Added ${name} to your party.`,
    (_, name) => `${name}を手持ちに加えました。`,
  ),
  pattern(
    /^파티가 가득 찼다\. (.+)(?:와\(과\)|[와과]) 바꿀 파티 포켓몬을 골라라\.$/,
    (_, name) => `Your party is full. Choose a party Pokémon to swap with ${name}.`,
    (_, name) => `手持ちがいっぱいです。${name}と入れ替えるポケモンを選んでください。`,
  ),
  pattern(
    /^(.+)(?:와\(과\)|[와과]) 파티 포켓몬을 교체했다\.$/,
    (_, name) => `Swapped a party Pokémon with ${name}.`,
    (_, name) => `手持ちのポケモンと${name}を入れ替えました。`,
  ),
  pattern(
    /^(\d+)(?:이\(가\)|[이가]) 나왔다\. 예측 성공! (.+)(?:을\(를\)|[을를]) 받았다\.$/,
    (_, roll, reward) => `Rolled ${roll}. Correct! You received ${reward}.`,
    (_, roll, reward) => `${roll}が出ました。予想成功！ ${reward}を受け取りました。`,
  ),
  pattern(
    /^(\d+)(?:이\(가\)|[이가]) 나왔다\. 예측 실패\. (.+)(?:을\(를\)|[을를]) 잃었다\.$/,
    (_, roll, stake) => `Rolled ${roll}. Wrong prediction. You lost ${stake}.`,
    (_, roll, stake) => `${roll}が出ました。予想失敗。${stake}を失いました。`,
  ),
  pattern(
    /^(.+)(?:은\(는\)|[은는]) PC 박스로 전송되었다!$/,
    (_, name) => `${name} was sent to the PC Box!`,
    (_, name) => `${name}はPCボックスに送られた！`,
  ),
  pattern(
    /^포획한 (.+), 파티가 가득 차 PC 박스로 전송했습니다\.$/,
    (_, name) => `Your party was full, so the caught ${name} was sent to the PC Box.`,
    (_, name) => `捕まえた${name}は手持ちがいっぱいのためPCボックスへ送られました。`,
  ),
  pattern(
    /^\.\.\.오잉!\?$/,
    () => `...What!?`,
    () => `……おや！？`,
  ),
  pattern(
    /^(.+)의 모습이\.\.\.!$/,
    (_, name) => `${name} is evolving...!`,
    (_, name) => `${name}の様子が……！`,
  ),
  pattern(
    /^축하합니다! (.+?)[은는]?$/,
    (_, name) => `Congratulations! ${name}`,
    (_, name) => `おめでとう！ ${name}`,
  ),
  pattern(
    /^(.+?)(?:\(으\)로|으로|로) 진화했습니다!$/,
    (_, name) => `Evolved into ${name}!`,
    (_, name) => `${name}に進化した！`,
  ),
  pattern(
    new RegExp(
      `^(.+) · (${PC_BOX_LABEL}|${HEAL_PARTY_LABEL}|${SOLO_CHALLENGE_LABEL}|${FISHING_ACTION_LABEL})$`,
    ),
    (_, key, action) =>
      `${localizeRuntimeText(key, "en-US")} · ${localizeRuntimeText(action, "en-US")}`,
    (_, key, action) =>
      `${localizeRuntimeText(key, "ja-JP")} · ${localizeRuntimeText(action, "ja-JP")}`,
  ),
  pattern(
    /^라운드 (\d+)\/(\d+) 대진 안내$/,
    (_, round, total) => `Round ${round}/${total} matchups`,
    (_, round, total) => `ラウンド ${round}/${total} 組み合わせ`,
  ),
  pattern(
    /^라운드 (\d+)\/(\d+) 시작까지$/,
    (_, round, total) => `Round ${round}/${total} starts in`,
    (_, round, total) => `ラウンド ${round}/${total} 開始まで`,
  ),
  pattern(
    /^탐험 시작까지 (.+)$/,
    (_, time) => `Exploration starts in ${time}`,
    (_, time) => `探索開始まで ${time}`,
  ),
  pattern(
    /^탐험 남은 시간 (.+)$/,
    (_, time) => `Exploration remaining ${time}`,
    (_, time) => `探索の残り時間 ${time}`,
  ),
  pattern(
    /^(.+) · 최대 (\d+)초$/,
    (_, names, seconds) => `${localizeTrainerList(names, "en-US")} · Up to ${seconds}s`,
    (_, names, seconds) => `${localizeTrainerList(names, "ja-JP")} · 最大${seconds}秒`,
  ),
  pattern(
    /^라운드 (\d+)\/(\d+)$/,
    (_, round, total) => `Round ${round}/${total}`,
    (_, round, total) => `ラウンド ${round}/${total}`,
  ),
  pattern(
    /^랭크 (.+) · 점수 (.+)$/,
    (_, rank, score) => `Rank ${rank} · Score ${score}`,
    (_, rank, score) => `ランク ${rank} · スコア ${score}`,
  ),
  pattern(
    /^(.+) 후 전투 시작$/,
    (_, time) => `Battle starts in ${time}`,
    (_, time) => `${time}後にバトル開始`,
  ),
  pattern(
    /^참가 (\d+)\/8 · 준비 (\d+)\/(\d+) · 접속 (\d+)\/(\d+) · 관전 (\d+)$/,
    (_, participants, ready, readyTotal, connected, total, spectators) =>
      `Players ${participants}/8 · Ready ${ready}/${readyTotal} · Connected ${connected}/${total} · Spectators ${spectators}`,
    (_, participants, ready, readyTotal, connected, total, spectators) =>
      `参加 ${participants}/8 · 準備 ${ready}/${readyTotal} · 接続 ${connected}/${total} · 観戦 ${spectators}`,
  ),
  pattern(
    /^현재 경기 · (.+)$/,
    (_, match) => `Current match · ${match}`,
    (_, match) => `現在の試合 · ${match}`,
  ),
  pattern(
    /^(8강|4강|결승) · (.+)$/,
    (_, stage, matches) => `${translateTournamentStatus(stage, "en-US")} · ${matches}`,
    (_, stage, matches) => `${translateTournamentStatus(stage, "ja-JP")} · ${matches}`,
  ),
  pattern(
    /^라운드 (\d+)\/(\d+) · 다른 플레이어를 기다리는 중\.\.\.$/,
    (_, round, total) => `Round ${round}/${total} · Waiting for other players...`,
    (_, round, total) => `ラウンド ${round}/${total} · ほかのプレイヤーを待っています...`,
  ),
  pattern(
    /^라운드 (\d+)\/(\d+) 준비 중 · (.+)$/,
    (_, round, total, time) => `Round ${round}/${total} preparation · ${time}`,
    (_, round, total, time) => `ラウンド ${round}/${total} 準備中 · ${time}`,
  ),
  pattern(
    /^토너먼트 진행 · 대진 (\d+)$/,
    (_, match) => `Tournament in progress · Match ${match}`,
    (_, match) => `トーナメント進行中 · 第${match}試合`,
  ),
  pattern(
    /^내 누적 순위 · (\d+)위 · (.+)점$/,
    (_, rank, score) => `Overall rank · ${rank} · ${score} points`,
    (_, rank, score) => `累計順位 · ${rank}位 · ${score}点`,
  ),
  pattern(
    /^내 상태 · (.+)$/,
    (_, status) => `My status · ${translateOwnTournamentStatus(status, "en-US")}`,
    (_, status) => `自分の状態 · ${translateOwnTournamentStatus(status, "ja-JP")}`,
  ),
  pattern(
    /^내 위치 · (.+)$/,
    (_, position) => `My position · ${translateTournamentSegments(position, "en-US")}`,
    (_, position) => `自分の位置 · ${translateTournamentSegments(position, "ja-JP")}`,
  ),
  pattern(
    /^부전승 · (.+)$/,
    (_, names) => `Byes · ${names}`,
    (_, names) => `不戦勝 · ${names}`,
  ),
  pattern(
    /^이후 · (.+)$/,
    (_, rounds) => `Next · ${translateTournamentStatus(rounds, "en-US")}`,
    (_, rounds) => `次 · ${translateTournamentStatus(rounds, "ja-JP")}`,
  ),
  pattern(
    /^라운드 (\d+)\/(\d+) 결과$/,
    (_, round, total) => `Round ${round}/${total} result`,
    (_, round, total) => `ラウンド ${round}/${total} 結果`,
  ),
  pattern(
    /^이번 라운드 우승 · (.+)$/,
    (_, name) => `This round's winner · ${localizeTrainerName(name, "en-US")}`,
    (_, name) => `今回のラウンド優勝 · ${localizeTrainerName(name, "ja-JP")}`,
  ),
  pattern(
    /^(\d+)위$/,
    (_, rank) => `#${rank}`,
    (_, rank) => `${rank}位`,
  ),
  pattern(
    /^이번 \+(.+)$/,
    (_, score) => `This round +${score}`,
    (_, score) => `今回 +${score}`,
  ),
  pattern(
    /^방 점수 (.+)$/,
    (_, score) => `Room score ${score}`,
    (_, score) => `ルームスコア ${score}`,
  ),
  pattern(
    /^서버 방을 만들지 못했습니다(.*)\. 연결을 확인한 뒤 다시 시도해 주세요\.$/,
    (_, status) =>
      `Could not create the server room${status}. Check your connection and try again.`,
    (_, status) =>
      `サーバールームを作成できませんでした${status}。接続を確認してもう一度お試しください。`,
  ),
  pattern(
    /^서버 방에 참가하지 못했습니다(.*)\. 방 코드와 연결을 확인해 주세요\.$/,
    (_, status) => `Could not join the server room${status}. Check the room code and connection.`,
    (_, status) =>
      `サーバールームに参加できませんでした${status}。ルームコードと接続を確認してください。`,
  ),
  pattern(
    /^서버 경기 참가 정보를 확인하지 못했습니다(.*)\. 다시 시도해 주세요\.$/,
    (_, status) => `Could not verify server match participation${status}. Try again.`,
    (_, status) =>
      `サーバー試合の参加情報を確認できませんでした${status}。もう一度お試しください。`,
  ),
  pattern(
    /^파티 정보를 서버와 동기화하지 못했습니다(.*)\. 다시 시도해 주세요\.$/,
    (_, status) => `Could not sync party data with the server${status}. Try again.`,
    (_, status) => `手持ち情報をサーバーと同期できませんでした${status}。もう一度お試しください。`,
  ),
  pattern(
    /^서버 방 연결을 복구하지 못했습니다(.*)\. 다시 시도해 주세요\.$/,
    (_, status) => `Could not restore the server room connection${status}. Try again.`,
    (_, status) =>
      `サーバールームへの接続を復旧できませんでした${status}。もう一度お試しください。`,
  ),
];

export function localizePokemonName(name: string, locale?: string | null): string {
  const resolvedLocale = resolvePokeLoungeLocale(locale);
  if (resolvedLocale === "ko-KR") return name;
  if (name.startsWith("야생 ")) {
    return resolvedLocale === "en-US"
      ? `Wild ${translateTerm(catalog.pokemon, name.slice(3), resolvedLocale)}`
      : `野生の${translateTerm(catalog.pokemon, name.slice(3), resolvedLocale)}`;
  }
  return name === "포켓몬" || /^포켓몬 #\d+$/.test(name)
    ? localizeRuntimeText(name, resolvedLocale)
    : translateTerm(catalog.pokemon, name, resolvedLocale);
}

export function localizeTrainerName(name: string, locale?: string | null): string {
  if (name.startsWith("야생 ")) return localizePokemonName(name, locale);
  const resolvedLocale = resolvePokeLoungeLocale(locale);
  if (resolvedLocale === "ko-KR") return name;
  if (name === UNKNOWN_TRAINER_NAME) return EXACT_RUNTIME_TEXT[name][resolvedLocale];
  return translateTerm(AI_TRAINER_NAMES, name, resolvedLocale);
}

function localizeTrainerList(names: string, locale: RuntimeTranslationLocale): string {
  return names
    .split(", ")
    .map(name => localizeTrainerName(name, locale))
    .join(", ");
}

export function localizeMoveName(name: string, locale?: string | null): string {
  const resolvedLocale = resolvePokeLoungeLocale(locale);
  if (resolvedLocale === "ko-KR") return name;
  if (name === "기술") return EXACT_RUNTIME_TEXT[name][resolvedLocale];
  return translateTerm(catalog.moves, name, resolvedLocale);
}

export function localizeTypeName(name: string, locale?: string | null): string {
  const resolvedLocale = resolvePokeLoungeLocale(locale);
  if (resolvedLocale === "ko-KR") return name;
  if (name === "없음") return resolvedLocale === "en-US" ? "None" : "なし";
  const direct = translateTerm(catalog.types, name, resolvedLocale);
  if (direct !== name) return direct;
  const sourceName = Object.keys(catalog.types).find(function findItem(candidate) {
    return catalog.types[candidate]?.["en-US"].toLowerCase() === name.toLowerCase();
  });
  return sourceName ? translateTerm(catalog.types, sourceName, resolvedLocale) : name;
}

export function localizeItemName(name: string, locale?: string | null): string {
  const resolvedLocale = resolvePokeLoungeLocale(locale);
  return resolvedLocale === "ko-KR"
    ? name
    : (catalog.items[name]?.[resolvedLocale].name ??
        catalog.battleItems[name]?.[resolvedLocale] ??
        name);
}

const RUNTIME_TEXT_CACHE_LIMIT = 400;
const runtimeTextCache: Record<RuntimeTranslationLocale, Map<string, string>> = {
  "en-US": new Map(),
  "ja-JP": new Map(),
};

export function localizeRuntimeText(text: string, locale?: string | null): string {
  const resolvedLocale = resolvePokeLoungeLocale(locale);
  if (resolvedLocale === "ko-KR" || !text) return text;
  // Battle and world UI re-localise the same lines on every render; matching one line costs
  // about a hundred regex tests plus a scan of the whole term catalog, so remember recent results.
  const cache = runtimeTextCache[resolvedLocale];
  const cached = cache.get(text);
  if (cached !== undefined) return cached;
  const localized = text
    .split("\n")
    .map(function mapLine(line) {
      const exact = EXACT_RUNTIME_TEXT[line]?.[resolvedLocale];
      const translated =
        exact ??
        RUNTIME_TEXT_PATTERNS.reduce(function reduceLine(current, entry) {
          return current === line && entry.pattern.test(line)
            ? line.replace(entry.pattern, entry.replace[resolvedLocale])
            : current;
        }, line);
      return localizeKnownTerms(translated, resolvedLocale);
    })
    .join("\n");
  if (cache.size >= RUNTIME_TEXT_CACHE_LIMIT) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  cache.set(text, localized);
  return localized;
}

/**
 * Shows a battle message in the original game's words. `sides` is null while spectating, where
 * neither team is the viewer's own. RUNTIME_TEXT_PATTERNS keeps general translations of the engine's
 * sentences as the fallback for a name without a wording.
 */
export function localizeBattleMessage(
  text: string,
  locale: string | null | undefined,
  sides: BattleSideNames | null,
): string {
  const resolvedLocale = resolvePokeLoungeLocale(locale);
  const sentences = splitBattleCueMessage(text);
  // The multi-line texts of result-message.ts hold no engine sentence, so they keep their lines.
  if (!sentences.some(isBattleEngineSentence)) return localizeRuntimeText(text, resolvedLocale);
  const terms = {
    pokemon: (name: string) => localizePokemonName(name, resolvedLocale),
    move: (name: string) => localizeMoveName(name, resolvedLocale),
    item: (name: string) =>
      resolvedLocale === "ko-KR" ? name : translateBattleEffect(name, resolvedLocale),
    trainer: (name: string) => localizeTrainerName(name, resolvedLocale),
    type: (name: string) => localizeTypeName(name, resolvedLocale),
  };
  return sentences
    .map(
      sentence =>
        rewordBattleSentence(sentence, resolvedLocale, sides, terms) ??
        localizeRuntimeText(sentence, resolvedLocale),
    )
    .map((sentence, index) =>
      // Some original sentences end without a mark, which only works when nothing follows them.
      index < sentences.length - 1 && !/[!.！。…]$/.test(sentence) ? `${sentence}.` : sentence,
    )
    .join(" ");
}

/** `sides` only words the message; a caller that just checks the open controls can leave it out. */
export function localizeMobileBattleUiState(
  state: MobileBattleUiState,
  locale?: string | null,
  sides: BattleSideNames | null = null,
): MobileBattleUiState {
  return {
    ...state,
    message: state.message ? localizeBattleMessage(state.message, locale, sides) : null,
    moves: state.moves.map(move => ({
      ...move,
      name: localizeMoveName(move.name, locale),
      type: localizeTypeName(move.type, locale),
      effectNotice: move.effectNotice ? localizeRuntimeText(move.effectNotice, locale) : null,
    })),
    party: state.party.map(pokemon => ({
      ...pokemon,
      name: localizePokemonName(pokemon.name, locale),
    })),
    learnedMove: state.learnedMove
      ? {
          ...state.learnedMove,
          pokemonName: localizePokemonName(state.learnedMove.pokemonName, locale),
          newMoveName: localizeMoveName(state.learnedMove.newMoveName, locale),
          newMoveType: state.learnedMove.newMoveType
            ? localizeTypeName(state.learnedMove.newMoveType, locale)
            : undefined,
        }
      : null,
    moveReplacement: state.moveReplacement
      ? {
          ...state.moveReplacement,
          pokemonName: localizePokemonName(state.moveReplacement.pokemonName, locale),
          newMoveName: localizeMoveName(state.moveReplacement.newMoveName, locale),
          newMoveType: localizeTypeName(state.moveReplacement.newMoveType, locale),
        }
      : null,
  };
}

export function localizeBattlePresentationState(
  state: BattlePresentationState,
  locale?: string | null,
  sides: BattleSideNames | null = null,
): BattlePresentationState {
  return {
    ...state,
    message: state.message ? localizeBattleMessage(state.message, locale, sides) : null,
    player: {
      ...state.player,
      displayName: localizeTrainerName(state.player.displayName, locale),
      name: localizePokemonName(state.player.name, locale),
    },
    opponent: {
      ...state.opponent,
      displayName: localizeTrainerName(state.opponent.displayName, locale),
      name: localizePokemonName(state.opponent.name, locale),
    },
  };
}

export function localizeMobileWorldUiState(
  state: MobileWorldUiState,
  locale?: string | null,
): MobileWorldUiState {
  return {
    ...state,
    title: localizeRuntimeText(state.title, locale),
    message: localizeRuntimeText(state.message, locale),
    party: state.party.map(pokemon => ({
      ...pokemon,
      name: localizePokemonName(pokemon.name, locale),
    })),
    box: state.box.map(pokemon => ({
      ...pokemon,
      name: localizePokemonName(pokemon.name, locale),
    })),
    moveReplacement: state.moveReplacement
      ? {
          ...state.moveReplacement,
          pokemonName: localizePokemonName(state.moveReplacement.pokemonName, locale),
          newMoveName: localizeMoveName(state.moveReplacement.newMoveName, locale),
          moves: state.moveReplacement.moves.map(move => ({
            ...move,
            name: localizeMoveName(move.name, locale),
          })),
        }
      : null,
  };
}

export function localizePokemonStatus(status: string, locale?: string | null): string {
  const labels = getPokeLoungeCopy(locale).game.statusLabel;
  return labels[status as keyof typeof labels] ?? status;
}

/**
 * UI state keeps the raw status key ("normal", "poisoned", …) so consumers can compare it.
 * Call this only where the label is rendered; a healthy Pokémon has no label.
 */
export function getPokemonStatusLabel(
  status: string | null | undefined,
  locale?: string | null,
): string | null {
  return status && status !== "normal" ? localizePokemonStatus(status, locale) : null;
}

function pattern(
  patternValue: RegExp,
  english: (match: string, ...groups: string[]) => string,
  japanese: (match: string, ...groups: string[]) => string,
): RuntimeTextPattern {
  return { pattern: patternValue, replace: { "en-US": english, "ja-JP": japanese } };
}

function translateTerm(
  terms: Record<string, LocalizedTerm>,
  value: string,
  locale: RuntimeTranslationLocale,
): string {
  return terms[value]?.[locale] ?? value;
}

function localizeKnownTerms(text: string, locale: RuntimeTranslationLocale): string {
  return termReplacements.reduce(function replaceTerm(current, term) {
    return current.includes(term.source) ? current.replaceAll(term.source, term[locale]) : current;
  }, text);
}

const termReplacements = [
  // "상대" is a plain word ("opponent"), so swapping it anywhere in a line would also rewrite
  // nicknames that contain it; sentences that name the opponent translate it in their pattern.
  ...Object.entries(AI_TRAINER_NAMES)
    .filter(([source]) => source !== "상대")
    .map(([source, value]) => ({ source, ...value })),
  ...Object.entries(catalog.pokemon).map(([source, value]) => ({ source, ...value })),
  ...Object.entries(catalog.moves).map(([source, value]) => ({ source, ...value })),
  ...Object.entries(catalog.battleItems).map(([source, value]) => ({ source, ...value })),
  ...Object.entries(catalog.items).map(([source, value]) => ({
    source,
    "en-US": value["en-US"].name,
    "ja-JP": value["ja-JP"].name,
  })),
  { source: "아이템", "en-US": "item", "ja-JP": "どうぐ" },
  { source: "포켓몬", "en-US": "Pokémon", "ja-JP": "ポケモン" },
].sort(function compareItems(left, right) {
  return right.source.length - left.source.length;
});

function translateStat(stat: string, locale: RuntimeTranslationLocale): string {
  const stats: Record<RuntimeTranslationLocale, Record<string, string>> = {
    "en-US": {
      공격: "Attack",
      방어: "Defense",
      특수공격: "Sp. Atk",
      특수방어: "Sp. Def",
      스피드: "Speed",
      명중률: "accuracy",
      회피율: "evasion",
      능력: "stats",
      능력치: "stat",
    },
    "ja-JP": {
      공격: "攻撃",
      방어: "防御",
      특수공격: "特攻",
      특수방어: "特防",
      스피드: "素早さ",
      명중률: "命中率",
      회피율: "回避率",
      능력: "能力",
      능력치: "能力",
    },
  };
  return stats[locale][stat] ?? stat;
}

function translateTournamentStatus(value: string, locale: RuntimeTranslationLocale): string {
  const phrases: Record<RuntimeTranslationLocale, Record<string, string>> = {
    "en-US": {
      "관전 중": "Spectating",
      승리: "Won",
      관전: "Spectating",
      참가: "Playing",
      접속: "Connected",
      "연결 끊김": "Disconnected",
      준비: "Ready",
      "준비 전": "Not ready",
      우승: "Champion",
      탈락: "Eliminated",
      진출: "Advanced",
      상대: "Opponent",
      "다음 상대": "Next opponent",
      "다음 대진 대기": "Waiting for the next match",
      "최종 순위 확정 대기": "Waiting for final standings",
      "부전승 진출": "Advanced with a bye",
      부전승: "Bye",
      결승: "Final",
      "4강": "Semifinal",
      "8강": "Quarterfinal",
      경기: "match",
    },
    "ja-JP": {
      "관전 중": "観戦中",
      승리: "勝利",
      관전: "観戦",
      참가: "参加",
      접속: "接続",
      "연결 끊김": "切断",
      준비: "準備完了",
      "준비 전": "準備前",
      우승: "優勝",
      탈락: "敗退",
      진출: "進出",
      상대: "相手",
      "다음 상대": "次の相手",
      "다음 대진 대기": "次の対戦待ち",
      "최종 순위 확정 대기": "最終順位の確定待ち",
      "부전승 진출": "不戦勝で進出",
      부전승: "不戦勝",
      결승: "決勝",
      "4강": "準決勝",
      "8강": "準々決勝",
      경기: "試合",
    },
  };
  const matchCountLocalized = value.replace(/(\d+)경기/g, function replaceMatchCount(_, count) {
    return locale === "en-US" ? `${count} matches` : `${count}試合`;
  });
  return Object.entries(phrases[locale])
    .sort(function compareItems(left, right) {
      return right[0].length - left[0].length;
    })
    .reduce(function replacePhrase(current, [source, replacement]) {
      return current.replaceAll(source, replacement);
    }, matchCountLocalized);
}

/**
 * "내 상태 · {identity} · {status} · …": the first segment is the player's own nickname, which is
 * kept as is so words inside it (준비, 참가, 상대, …) are not swapped for status terms.
 */
function translateOwnTournamentStatus(value: string, locale: RuntimeTranslationLocale): string {
  const [identity = "", ...rest] = value.split(" · ");
  const localizedIdentity =
    identity === "참가 정보 확인 중" ? EXACT_RUNTIME_TEXT[identity][locale] : identity;
  return rest.length > 0
    ? `${localizedIdentity} · ${translateTournamentSegments(rest.join(" · "), locale)}`
    : localizedIdentity;
}

/** Translates each " · " status segment; opponent nicknames after "상대" stay untouched. */
function translateTournamentSegments(value: string, locale: RuntimeTranslationLocale): string {
  return value
    .split(" · ")
    .map(function translateSegment(segment) {
      // "8강 2경기" in a position label is the match number within that round, not a count.
      const ordinal = segment.match(/^(8강|4강|결승) (\d+)경기$/);
      if (ordinal) {
        const stage = translateTournamentStatus(ordinal[1]!, locale);
        return locale === "en-US"
          ? `${stage} · Match ${ordinal[2]}`
          : `${stage} 第${ordinal[2]}試合`;
      }
      const advanced = segment.match(/^(8강|4강|결승) 진출$/);
      if (advanced) {
        const stage = translateTournamentStatus(advanced[1]!, locale);
        return locale === "en-US" ? `Advanced to the ${stage}` : `${stage}進出`;
      }
      const opponent = segment.match(/^(다음 상대|상대) (.+)$/);
      if (opponent) {
        return `${translateTournamentStatus(opponent[1]!, locale)} ${opponent[2]}`;
      }
      return translateTournamentStatus(segment, locale);
    })
    .join(" · ");
}

function translateBattleEffect(effect: string, locale: RuntimeTranslationLocale): string {
  return (
    BATTLE_EFFECT_NAMES[effect]?.[locale] ??
    catalog.moves[effect]?.[locale] ??
    catalog.items[effect]?.[locale].name ??
    catalog.battleItems[effect]?.[locale] ??
    effect
  );
}
