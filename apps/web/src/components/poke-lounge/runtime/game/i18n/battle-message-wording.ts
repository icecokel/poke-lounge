import {
  withDirectionParticle,
  withObjectParticle,
  withSubjectParticle,
  withTopicParticle,
} from "@poke-lounge/battle/battle-message-text";
import { STAT_CHANGE_MESSAGE } from "@poke-lounge/battle/battle-presentation";
import type { PokeLoungeLocale } from "../../../poke-lounge-copy";

/** The Korean names of the Pokémon on the field, as the battle engine writes them. */
export interface BattleSideNames {
  readonly player: string;
  readonly opponent: string;
  /** Known where the battle screen shows it; a wild Pokémon has none. */
  readonly opponentTrainer?: string;
}

export interface BattleTermTranslator {
  pokemon(name: string): string;
  move(name: string): string;
  item(name: string): string;
  trainer(name: string): string;
  type(name: string): string;
}

type BattleSide = "player" | "opponent";

/** Korean, English and Japanese; `{name은}` stands for the name with its Korean particle. */
type Wording = readonly [korean: string, english: string, japanese: string];

/**
 * Moves whose use the original announces with a different sentence than "X의 기술!".
 * Both lists follow the game's own table of move-use sentences (Korean HeartGold), in move order,
 * with the names of rom-catalog.generated.ts, which the engine writes. Other moves keep that sentence.
 */
const ATTACK_SENTENCE_MOVES = new Set(
  `
  막치기 할퀴기 찝기 날개치기 공중날기 조이기 힘껏치기 뿔찌르기 김밥말이 난동부리기 꼬리흔들기 째려보기 물기 울음소리 울부짖기 노래하기 쪼기 흡수 실뿜기 지진 땅가르기
  구멍파기 맹독 싫은소리 손가락흔들기 핥기 껍질끼우기 휘감기 독가스 거품 베어가르기 거미집 악몽 저주 꿰뚫어보기 애교부리기 헤롱헤롱 바위깨기 소란피기 토해내기 꿀꺽 트집
  부추기기 역할 죽기살기 간지르기 탐내다 페인트 쪼아대기 위액 방전 분연 벌레먹음
`
    .trim()
    .split(/\s+/),
);
const USED_SENTENCE_MOVES = new Set(
  `
  칼춤 괴력 성장 요가포즈 고속이동 순간이동 흉내내기 그림자분신 HP회복 단단해지기 작아지기 연막 껍질에숨기 웅크리기 참기 알폭탄 스모그 뼈다귀치기 망각술 구슬던지기 변신
  플래시 튀어오르기 녹기 뼈다귀부메랑 잠자기 각지기 대타출동 발버둥 마음의눈 코골기 바둥바둥 방어 겁나는얼굴 압정뿌리기 버티기 구르기 뽐내기 잠꼬대 잠재파워 자기암시 신속
  날따름 충전 도발 트릭 희망사항 조수 뿌리박기 깨트리다 하품 탁쳐서떨구기 보호색 깃털댄스 흔들흔들댄스 흙놀이 놀래키기 거짓울음 냄새구별 풀피리 절대영도 탁류 철벽 벌크업
  뛰어오르다 물놀이 명상 날개쉬기 중력 마지막수단 주술 선취 흉내쟁이 혼내기 뒀다쓰기 고민씨 독압정 전자부유 록커트 독찌르기 씨폭탄 파워젬 바꿔치기 나쁜음모 안개제거 트릭룸
  유혹 풀묶기 수다 공격지령 방어지령 회복지령 초승달춤
`
    .trim()
    .split(/\s+/),
);

const MOVE_ATTACK: Wording = ["{name}의 {move} 공격!", "{name} used {move}!", "{name}の{move}！"];
const MOVE_USED: Wording = ["{name은} {move을} 썼다!", "{name} used {move}!", "{name}の{move}！"];

const CANNOT_ACT: Wording = [
  "{name은} 움직일 수 없다!",
  "{name} can't move!",
  "{name}は動けない！",
];
const CANNOT_ACT_REASONS: Record<string, Wording> = {
  풀죽음: [
    "{name은} 풀이 죽어 움직일 수 없었다!",
    "{name} flinched!",
    "{name}はひるんで動けない！",
  ],
  마비: [
    "{name은} 몸이 저려서 움직일 수 없다",
    "{name} is paralyzed! It can't move!",
    "{name}は体がしびれて動けない！",
  ],
  잠듦: ["{name은} 쿨쿨 잠들어 있다", "{name} is fast asleep.", "{name}はぐうぐう眠っている。"],
  얼음: [
    "{name은} 얼어버려서 움직이지 않는다!",
    "{name} is frozen solid!",
    "{name}は凍ってしまって動けない！",
  ],
};

const STATUS_INFLICTED: Record<string, Wording> = {
  독: ["{name}의 몸에 독이 퍼졌다!", "{name} was poisoned!", "{name}はどくをあびた！"],
  맹독: [
    "{name}의 몸에 맹독이 퍼졌다!",
    "{name} was badly poisoned!",
    "{name}はもうどくをあびた！",
  ],
  화상: ["{name은} 화상을 입었다!", "{name} was burned!", "{name}はやけどを負った！"],
  마비: [
    "{name은} 마비되어 기술이 나오기 어려워졌다!",
    "{name} is paralyzed! It may be unable to move!",
    "{name}はまひして、わざが出にくくなった！",
  ],
  잠듦: ["{name은} 잠들어 버렸다!", "{name} fell asleep!", "{name}は眠ってしまった！"],
  얼음: ["{name은} 얼어붙었다!", "{name} was frozen solid!", "{name}は凍りついた！"],
};

/** The engine also writes "추가" for recoil, items and Abilities without saying which it was. */
const OTHER_DAMAGE: Wording = [
  "{name은} 데미지를 입었다!",
  "{name} took damage!",
  "{name}はダメージを受けた！",
];
const POISON_DAMAGE: Wording = [
  "{name은} 독에 의한 데미지를 입고 있다!",
  "{name} is hurt by poison!",
  "{name}はどくのダメージを受けている！",
];
const BINDING_DAMAGE: Wording = [
  "{name은} {move}의 데미지를 입고 있다",
  "{name} is hurt by {move}!",
  "{name}は{move}のダメージを受けている！",
];
const DAMAGE_CAUSES: Record<string, Wording> = {
  조이기: BINDING_DAMAGE,
  김밥말이: BINDING_DAMAGE,
  껍질끼우기: BINDING_DAMAGE,
  회오리불꽃: BINDING_DAMAGE,
  바다회오리: BINDING_DAMAGE,
  모래지옥: BINDING_DAMAGE,
  마그마스톰: BINDING_DAMAGE,
  독: POISON_DAMAGE,
  맹독: POISON_DAMAGE,
  화상: [
    "{name은} 화상 데미지를 입고 있다!",
    "{name} is hurt by its burn!",
    "{name}はやけどのダメージを受けている！",
  ],
  혼란: [
    "{name은} 영문도 모른 채 자신을 공격했다!",
    "{name} hurt itself in its confusion!",
    "{name}はわけも分からず自分を攻撃した！",
  ],
  씨뿌리기: [
    "씨뿌리기가 {name}의 체력을 빼앗는다!",
    "{name}'s health is sapped by Leech Seed!",
    "やどりぎが{name}の体力を奪う！",
  ],
  모래바람: [
    "모래바람이 {name을} 덮쳤다!",
    "{name} is buffeted by the sandstorm!",
    "砂嵐が{name}を襲う！",
  ],
  싸라기눈: [
    "싸라기눈이 {name을} 덮쳤다!",
    "{name} is buffeted by the hail!",
    "あられが{name}を襲う！",
  ],
  압정뿌리기: [
    "{name은} 압정뿌리기의 데미지를 입었다!",
    "{name} is hurt by the spikes!",
    "{name}はまきびしのダメージを受けた！",
  ],
  스텔스록: [
    "{name}에게 뾰족한 바위가 박혔다!",
    "Pointed stones dug into {name}!",
    "{name}にとがった岩が食い込んだ！",
  ],
};

const WEATHER_STARTED: Record<string, Wording> = {
  비: ["비가 내리기 시작했다!", "It started to rain!", "雨が降り始めた！"],
  쾌청: ["햇살이 강해졌다!", "The sunlight turned harsh!", "日差しが強くなった！"],
  모래바람: ["모래바람이 불기 시작했다!", "A sandstorm brewed!", "砂嵐が吹き始めた！"],
  싸라기눈: ["싸라기눈이 내리기 시작했다!", "It started to hail!", "あられが降り始めた！"],
};

const WEATHER: Record<string, Wording> = {
  비: ["비가 내리고 있다!", "It is raining!", "雨が降っている！"],
  쾌청: ["햇살이 강하다!", "The sunlight is strong!", "日差しが強い！"],
  모래바람: ["모래바람이 불고 있다!", "The sandstorm is raging!", "砂嵐が吹いている！"],
  싸라기눈: ["싸라기눈이 내리고 있다!", "Hail is falling!", "あられが降っている！"],
  "날씨 종료": [
    "날씨가 원래대로 되돌아왔다!",
    "The weather returned to normal!",
    "天気が元に戻った！",
  ],
};

const CHARGE_TURN: Record<string, Wording> = {
  칼바람: [
    "{name}의 주위에서 공기가 소용돌이친다!",
    "{name} whipped up a whirlwind!",
    "{name}の周りで空気が渦を巻く！",
  ],
  공중날기: [
    "{name은} 하늘 높이 날아올랐다!",
    "{name} flew up high!",
    "{name}は空高く飛び上がった！",
  ],
  솔라빔: ["{name은} 빛을 흡수했다!", "{name} took in sunlight!", "{name}は光を吸収した！"],
  구멍파기: [
    "{name은} 구멍을 파서 땅속에 파고들었다!",
    "{name} burrowed its way under the ground!",
    "{name}は穴を掘って地中に潜った！",
  ],
  로케트박치기: [
    "{name은} 목을 움츠렸다!",
    "{name} tucked in its head!",
    "{name}は首を引っ込めた！",
  ],
  불새: [
    "{name을} 세찬 빛이 감쌌다!",
    "{name} became cloaked in a harsh light!",
    "激しい光が{name}を包む！",
  ],
  다이빙: ["{name은} 물속에 몸을 숨겼다!", "{name} hid underwater!", "{name}は水中に身を潜めた！"],
  뛰어오르다: ["{name은} 뛰어올랐다!", "{name} sprang up!", "{name}は高く飛び跳ねた！"],
  섀도다이브: [
    "{name}의 모습이 일순간에 사라졌다!",
    "{name} vanished instantly!",
    "{name}の姿が一瞬にして消えた！",
  ],
};

const POWER_TRICK: Wording = [
  "{name은} 공격과 방어를 바꿨다!",
  "{name} switched its Attack and Defense!",
  "{name}は攻撃と防御を入れ替えた！",
];
const IDENTIFIED: Wording = [
  "{name}의 정체를 꿰뚫어 보았다!",
  "{name} was identified!",
  "{name}の正体を見破った！",
];

/**
 * Stockpile, Trick Room and more all reach us as "기술 효과", for the field-wide ones even with the
 * wrong Pokémon's name.
 */
const UNKNOWN_EFFECT = "기술 효과";

const EFFECT_STARTED: Record<string, Wording> = {
  [UNKNOWN_EFFECT]: ["효과가 나타났다!", "An effect took hold!", "効果が現れた！"],
  힘껏펀치: [
    "{name은} 집중력을 높이고 있다!",
    "{name} is tightening its focus!",
    "{name}は集中力を高めている！",
  ],
  앵콜: ["{name은} 앵콜을 받았다!", "{name} received an encore!", "{name}はアンコールを受けた！"],
  도발: [
    "{name은} 도발에 넘어가 버렸다!",
    "{name} fell for the taunt!",
    "{name}はちょうはつに乗ってしまった！",
  ],
  트집: [
    "{name은} 트집을 잡혔다!",
    "{name} was subjected to torment!",
    "{name}はいちゃもんをつけられた！",
  ],
  헤롱헤롱: ["{name은} 헤롱헤롱해졌다!", "{name} fell in love!", "{name}はメロメロになった！"],
  씨뿌리기: ["{name}에게 씨앗을 심었다!", "{name} was seeded!", "{name}に種を植え付けた！"],
  혼란: ["{name은} 혼란에 빠졌다!", "{name} became confused!", "{name}は混乱した！"],
  뿌리박기: ["{name은} 뿌리를 뻗었다!", "{name} planted its roots!", "{name}は根を張った！"],
  아쿠아링: [
    "{name은} 물의 고리를 머금었다!",
    "{name} surrounded itself with a veil of water!",
    "{name}は水のリングをまとった！",
  ],
  악몽: [
    "{name은} 악몽을 꾸기 시작했다!",
    "{name} began having a nightmare!",
    "{name}は悪夢を見始めた！",
  ],
  기충전: ["{name은} 의욕이 넘치고 있다!", "{name} is getting pumped!", "{name}は張り切っている！"],
  충전: ["{name은} 충전을 시작했다!", "{name} began charging power!", "{name}は充電を始めた！"],
  전자부유: [
    "{name은} 전자력으로 떠올랐다!",
    "{name} levitated with electromagnetism!",
    "{name}は電磁力で浮かび上がった！",
  ],
  회복봉인: [
    "{name은} 회복 동작을 봉인당했다!",
    "{name} was prevented from healing!",
    "{name}は回復動作を封じられた！",
  ],
  금제: [
    "{name은} 도구를 쓸 수 없게 되었다!",
    "{name} can't use items anymore!",
    "{name}は道具が使えなくなった！",
  ],
  봉인: [
    "{name은} 상대의 기술을 봉인했다!",
    "{name} sealed the opponent's moves!",
    "{name}は相手のわざを封印した！",
  ],
  파워트릭: POWER_TRICK,
  매직코트: [
    "{name은} 매직코트에 둘러싸였다!",
    "{name} shrouded itself with Magic Coat!",
    "{name}はマジックコートに包まれた！",
  ],
  가로챔: [
    "{name은} 상대의 움직임을 살피고 있다!",
    "{name} waits for a target to make a move!",
    "{name}は相手の出方をうかがっている！",
  ],
  날따름: [
    "{name은} 주목의 대상이 되었다!",
    "{name} became the center of attention!",
    "{name}は注目の的になった！",
  ],
  미래예지: [
    "{name은} 미래의 공격을 예지했다!",
    "{name} foresaw an attack!",
    "{name}は未来に攻撃を予知した！",
  ],
  파멸의소원: [
    "{name은} 파멸의소원을 미래에 맡겼다!",
    "{name} chose Doom Desire as its destiny!",
    "{name}ははめつのねがいを未来に託した！",
  ],
  대타출동: ["{name}의 분신이 나타났다", "{name} made a substitute!", "{name}の分身が現れた！"],
  방어: [
    "{name은} 방어 태세에 들어갔다!",
    "{name} protected itself!",
    "{name}は守りの体勢に入った！",
  ],
  버티기: [
    "{name은} 버티기 태세에 들어갔다!",
    "{name} braced itself!",
    "{name}はこらえる体勢に入った！",
  ],
  // The engine repeats this one every turn the uproar lasts.
  소란피기: ["{name은} 소란피우고 있다!", "{name} is making an uproar!", "{name}は騒いでいる！"],
  흙놀이: [
    "전기의 위력이 약해졌다!",
    "Electricity's power was weakened!",
    "電気の威力が弱まった！",
  ],
  물놀이: ["불꽃의 위력이 약해졌다!", "Fire's power was weakened!", "炎の威力が弱まった！"],
  사슬묶기: [
    "{name}의 기술을 봉인했다!",
    "{name}'s move was disabled!",
    "{name}のわざを封じ込めた！",
  ],
  저주: ["{name}에게 저주를 걸었다!", "A curse was laid on {name}!", "{name}に呪いをかけた！"],
  하품: ["{name}의 졸음을 유도했다!", "{name} was made drowsy!", "{name}の眠気を誘った！"],
  꿰뚫어보기: IDENTIFIED,
  미라클아이: IDENTIFIED,
  흉내내기: ["{name은} 기술을 배웠다!", "{name} learned a move!", "{name}はわざを覚えた！"],
  리플렉터: [
    "{side은} 리플렉터로 물리 공격에 강해졌다!",
    "Reflect raised {side}'s Defense!",
    "{side}はリフレクターで物理攻撃に強くなった！",
  ],
  빛의장막: [
    "{side은} 빛의장막으로 특수공격에 강해졌다!",
    "Light Screen raised {side}'s Sp. Def!",
    "{side}はひかりのかべで特殊攻撃に強くなった！",
  ],
  신비의부적: [
    "{side은} 신비의 베일에 둘러싸였다!",
    "{side} became cloaked in a mystical veil!",
    "{side}は神秘のベールに包まれた！",
  ],
  흰안개: [
    "{side은} 흰안개에 둘러싸였다!",
    "{side} became shrouded in mist!",
    "{side}は白い霧に包まれた！",
  ],
  순풍: [
    "{side} 뒤쪽에서 순풍이 불었다!",
    "The tailwind blew from behind {side}!",
    "{side}の後ろから追い風が吹いた！",
  ],
  주술: [
    "주술의 힘으로 {side}의 급소가 숨겨졌다!",
    "{side} is shielded from critical hits!",
    "おまじないの力で{side}の急所が隠れた！",
  ],
  압정뿌리기: [
    "{side}의 발밑에 압정이 뿌려졌다!",
    "Spikes were scattered around {side}!",
    "{side}の足元にまきびしが散らばった！",
  ],
  독압정: [
    "{side}의 발밑에 독압정이 뿌려졌다!",
    "Poison spikes were scattered around {side}!",
    "{side}の足元にどくびしが散らばった！",
  ],
  스텔스록: [
    "{side}의 주위에 뾰족한 바위가 떠다니기 시작했다!",
    "Pointed stones float in the air around {side}!",
    "{side}の周りにとがった岩が漂い始めた！",
  ],
};

const FREED_FROM_MOVE: Wording = [
  "{name은} {move으로}부터 풀려났다!",
  "{name} was freed from {move}!",
  "{name}は{move}から解放された！",
];
const HIT_FROM_THE_PAST: Wording = [
  "{name은} {move} 공격을 받았다!",
  "{name} took the {move} attack!",
  "{name}は{move}の攻撃を受けた！",
];
const SIDE_EFFECT_WORE_OFF: Wording = [
  "{side} {move}의 효과가 떨어졌다!",
  "{side}'s {move} wore off!",
  "{side}の{move}の効果がなくなった！",
];

const EFFECT_ENDED: Record<string, Wording> = {
  [UNKNOWN_EFFECT]: ["효과가 사라졌다!", "An effect wore off!", "効果がなくなった！"],
  혼란: [
    "{name}의 혼란이 풀렸다!",
    "{name} snapped out of its confusion!",
    "{name}の混乱が解けた！",
  ],
  소란피기: ["{name은} 얌전해졌다", "{name} calmed down.", "{name}はおとなしくなった。"],
  // The engine also writes this after the attack and when sleep or a flinch interrupts the move.
  참기: ["{name}의 참기가 풀렸다!", "{name}'s Bide ended!", "{name}のがまんが解かれた！"],
  도발: [
    "{name은} 도발의 효과가 풀렸다!",
    "{name}'s taunt wore off!",
    "{name}のちょうはつの効果が切れた！",
  ],
  앵콜: [
    "{name}의 앵콜 상태가 풀렸다!",
    "{name}'s encore ended!",
    "{name}のアンコール状態が解けた！",
  ],
  사슬묶기: [
    "{name}의 사슬묶기가 풀렸다!",
    "{name} is disabled no more!",
    "{name}のかなしばりが解けた！",
  ],
  회복봉인: [
    "{name}의 회복봉인 효과가 떨어졌다!",
    "{name}'s Heal Block wore off!",
    "{name}のかいふくふうじの効果が切れた！",
  ],
  금제: [
    "{name은} 도구를 쓸 수 있게 되었다!",
    "{name} can use items again!",
    "{name}は道具が使えるようになった！",
  ],
  전자부유: [
    "{name}의 전자력이 없어졌다!",
    "{name}'s electromagnetism wore off!",
    "{name}の電磁力がなくなった！",
  ],
  비축하기: [
    "{name이} 비축해 두었던 효과가 떨어졌다!",
    "{name}'s stockpiled effect wore off!",
    "{name}のたくわえた効果がなくなった！",
  ],
  파워트릭: POWER_TRICK,
  대타출동: [
    "{name}의 분신은 사라져 버렸다...",
    "{name}'s substitute faded!",
    "{name}の分身は消えてしまった……",
  ],
  미래예지: HIT_FROM_THE_PAST,
  파멸의소원: HIT_FROM_THE_PAST,
  씨뿌리기: FREED_FROM_MOVE,
  조이기: FREED_FROM_MOVE,
  김밥말이: FREED_FROM_MOVE,
  껍질끼우기: FREED_FROM_MOVE,
  회오리불꽃: FREED_FROM_MOVE,
  바다회오리: FREED_FROM_MOVE,
  모래지옥: FREED_FROM_MOVE,
  마그마스톰: FREED_FROM_MOVE,
  리플렉터: SIDE_EFFECT_WORE_OFF,
  빛의장막: SIDE_EFFECT_WORE_OFF,
  흰안개: SIDE_EFFECT_WORE_OFF,
  신비의부적: [
    "{side을} 감싸던 신비의 베일이 없어졌다!",
    "{side} is no longer protected by Safeguard!",
    "{side}を包んでいた神秘のベールがなくなった！",
  ],
  순풍: ["{side}의 순풍이 멈췄다!", "{side}'s tailwind petered out!", "{side}の追い風がやんだ！"],
  주술: [
    "{side}의 주술이 풀렸다!",
    "{side}'s Lucky Chant wore off!",
    "{side}のおまじないの効果が切れた！",
  ],
  압정뿌리기: [
    "{side} 발밑의 압정이 사라졌다!",
    "The spikes around {side} disappeared!",
    "{side}の足元のまきびしが消え去った！",
  ],
  독압정: [
    "{side} 발밑의 독압정이 사라졌다!",
    "The poison spikes around {side} disappeared!",
    "{side}の足元のどくびしが消え去った！",
  ],
  스텔스록: [
    "{side} 주위의 뾰족한 바위가 사라졌다!",
    "The pointed stones around {side} disappeared!",
    "{side}の周りのとがった岩が消え去った！",
  ],
};

/** True for either side, for when the name does not tell whose Pokémon it is. */
const SENT_OUT: Wording = [
  "{name이} 배틀에 나왔다!",
  "{name} entered the battle!",
  "{name}がバトルに出てきた！",
];
/**
 * For the engine's "X, 부탁해!" where only the name tells the side. Where the screen knows who
 * switched, it writes these same words with formatOwnSendOutMessage and formatTrainerSendOutMessage.
 */
const SENT_OUT_BY_SIDE: Record<BattleSide, Wording> = {
  player: ["가랏! {name}!", "Go! {name}!", "行け！ {name}！"],
  opponent: [
    "{trainer이} {name을} 내보냈다!",
    "{trainer} sent out {name}!",
    "{trainer}は{name}を繰り出した！",
  ],
};

const FIXED_SENTENCES: Record<string, Wording> = {
  "모든 상태가 원래대로 되돌아왔다!": [
    "모든 상태가 원래대로 되돌아왔다!",
    "All stat changes were eliminated!",
    "全てのステータスが元に戻った！",
  ],
  "멸망의노래를 들은 포켓몬은 3턴 후에 쓰러져 버린다!": [
    "멸망의노래를 들은 포켓몬은 3턴 후에 쓰러져 버린다!",
    "All Pokémon hearing the song will faint in three turns!",
    "ほろびのうたを聞いたポケモンは3ターン後に倒れてしまう！",
  ],
  "일격필살!": ["일격필살!", "It’s a one-hit KO!", "一撃必殺！"],
  "공격이 빗나갔다!": ["그러나 공격은 빗나갔다!", "The attack missed!", "しかし攻撃は外れた！"],
  "효과가 없다!": ["효과가 없는 것 같다...", "It had no effect!", "効果がないようだ……"],
  "하지만 실패했다!": ["그러나 실패하고 말았다!", "But it failed!", "しかしうまく決まらなかった！"],
  "효과가 별로인 듯하다...": [
    "효과가 별로인 듯하다",
    "It's not very effective...",
    "効果はいまひとつのようだ……",
  ],
  "그러나 아무 일도 일어나지 않았다!": [
    "그러나 아무 일도 일어나지 않았다",
    "But nothing happened!",
    "しかし何も起こらなかった！",
  ],
};

interface MatchedWording {
  readonly source?: string;
  readonly type?: string;
  readonly wording: Wording;
  /** Replaces `wording` when the name belongs to one side only. */
  readonly wordingBySide?: Record<BattleSide, Wording>;
  readonly name?: string;
  readonly move?: string;
  readonly item?: string;
}

type SentenceRule = readonly [
  pattern: RegExp,
  match: (name: string, detail: string) => MatchedWording | null,
];

/**
 * The tables cover every name the pinned simulator reports in a Gen 4 single battle, apart from the
 * silent ones in battle-presentation.ts. Any other name keeps the engine's sentence.
 */
const fromTable =
  (table: Record<string, Wording>, otherwise?: Wording): SentenceRule[1] =>
  (name, detail) => {
    const wording = Object.hasOwn(table, detail) ? table[detail] : otherwise;
    return wording ? { wording, name, move: detail } : null;
  };

const ENGINE_SENTENCES: readonly SentenceRule[] = [
  [
    /^(.+)[은는] 변색 때문에 (\S+)타입이 되었다!$/,
    (name, type) => ({
      name,
      type,
      wording: [
        "{name은} 변색 때문에 {type}타입이 되었다!",
        "{name}'s Color Change made it the {type} type!",
        "{name}はへんしょくで{type}タイプになった！",
      ],
    }),
  ],
  [
    /^(.+)[은는] (\S+)타입이 됐다!$/,
    (name, type) => ({
      name,
      type,
      wording: [
        "{name은} {type}타입이 됐다!",
        "{name} transformed into the {type} type!",
        "{name}は{type}タイプになった！",
      ],
    }),
  ],
  [
    /^(.+)[은는] 몹시 지쳐서 혼란에 빠졌다!$/,
    name => ({
      name,
      wording: [
        "{name은} 몹시 지쳐서 혼란에 빠졌다!",
        "{name} became confused due to fatigue!",
        "{name}は疲れ果てて混乱した！",
      ],
    }),
  ],
  [
    /^(.+)[은는] 혼란에 빠져 있다!$/,
    name => ({
      name,
      wording: ["{name은} 혼란에 빠져 있다!", "{name} is confused!", "{name}は混乱している！"],
    }),
  ],
  [
    /^(.+)[을를] 대신하여 분신이 공격을 받았다!$/,
    name => ({
      name,
      wording: [
        "{name을} 대신하여 분신이 공격을 받았다!",
        "The substitute took damage for {name}!",
        "{name}に代わって分身が攻撃を受けた！",
      ],
    }),
  ],
  [
    /^(.+)[은는] (.+)의 능력 변화를 복사했다!$/,
    (name, source) => ({
      name,
      source,
      wording: [
        "{name은} {source}의 능력 변화를 복사했다!",
        "{name} copied {source}'s stat changes!",
        "{name}は{source}の能力変化をコピーした！",
      ],
    }),
  ],
  [
    /^(.+)[은는] 특성이 없어졌다!$/,
    name => ({
      name,
      wording: [
        "{name은} 특성이 없어졌다!",
        "{name}'s Ability was suppressed!",
        "{name}は特性が消えた！",
      ],
    }),
  ],
  [
    /^(.+)[은는] 불면이 되었다!$/,
    name => ({
      name,
      wording: ["{name은} 불면이 되었다!", "{name} acquired Insomnia!", "{name}はふみんになった！"],
    }),
  ],
  [
    /^(.+)[은는] 목표를 (.+?)(?:으로|로) 결정했다!$/,
    (name, source) => ({
      name,
      source,
      wording: [
        "{name은} 목표를 {source으로} 결정했다!",
        "{name} took aim at {source}!",
        "{name}は{source}に狙いを定めた！",
      ],
    }),
  ],
  [
    /^(.+)[은는] 상대에게 원념을 걸려 하고 있다!$/,
    name => ({
      name,
      wording: [
        "{name은} 상대에게 원념을 걸려 하고 있다!",
        "{name} wants its target to bear a grudge!",
        "{name}は相手におんねんをかけようとしている！",
      ],
    }),
  ],
  [
    /^(.+)[은는] 상대를 길동무로 삼으려 하고 있다!$/,
    name => ({
      name,
      wording: [
        "{name은} 상대를 길동무로 삼으려 하고 있다",
        "{name} is trying to take its foe down with it!",
        "{name}は相手を道連れにしようとしている！",
      ],
    }),
  ],
  [
    /^(.+)의 (\S+)[은는] 원념으로 PP가 0이 되었다!$/,
    (name, move) => ({
      name,
      move,
      wording: [
        "{name}의 {move은} 원념으로 PP가 0이 되었다!",
        "{name}'s {move} lost all its PP due to the grudge!",
        "{name}の{move}はおんねんでPPが0になった！",
      ],
    }),
  ],
  ...[1, 2, 3, 4].map((count): SentenceRule => [
    new RegExp(`^(.+)의 (\\S+)[을를] ${count} 깎았다!$`),
    (name, move) => ({
      name,
      move,
      wording: [
        `{name}의 {move을} ${count} 깎았다!`,
        `It reduced the PP of {name}'s {move} by ${count}!`,
        `{name}の{move}を${count}削った！`,
      ],
    }),
  ]),
  ...[0, 1, 2, 3].map((count): SentenceRule => [
    new RegExp(`^(.+)의 멸망의 카운트가 ${count}[이가] 되었다!$`),
    name => ({
      name,
      wording: [
        `{name}의 멸망의 카운트가 ${withSubjectParticle(count)} 되었다!`,
        `{name}'s perish count fell to ${count}!`,
        `{name}のほろびのカウントが${count}になった！`,
      ],
    }),
  ]),
  [
    /^(.+)[은는] 날려가 버렸다!$/,
    name => ({
      name,
      wording: ["{name은} 날려가 버렸다!", "{name} was blown away!", "{name}は吹き飛ばされた！"],
    }),
  ],
  [
    /^(.+)[은는] (.+)에게 조이기를 당했다!$/,
    (name, source) => ({
      name,
      source,
      wording: [
        "{name은} {source}에게 조이기를 당했다!",
        "{name} was squeezed by {source}!",
        "{name}は{source}に締め付けられた！",
      ],
    }),
  ],
  [
    /^(.+)[은는] (.+)에게 휘감겼다!$/,
    (name, source) => ({
      name,
      source,
      wording: [
        "{name은} {source}에게 휘감겼다!",
        "{name} was wrapped by {source}!",
        "{name}は{source}に巻きつかれた！",
      ],
    }),
  ],
  [
    /^(.+)[은는] (.+)의 껍질에 꼈다!$/,
    (name, source) => ({
      name,
      source,
      wording: [
        "{name은} {source}의 껍질에 꼈다!",
        "{source} clamped {name}!",
        "{name}は{source}の殻に挟まれた！",
      ],
    }),
  ],
  [
    /^(.+)[은는] 소용돌이 속에 갇혔다!$/,
    name => ({
      name,
      wording: [
        "{name은} 소용돌이 속에 갇혔다!",
        "{name} was trapped in the vortex!",
        "{name}は渦の中に閉じ込められた！",
      ],
    }),
  ],
  [
    /^(.+)[은는] 모래지옥에 붙잡혔다!$/,
    name => ({
      name,
      wording: [
        "{name은} 모래지옥에 붙잡혔다!",
        "{name} was trapped by Sand Tomb!",
        "{name}は砂地獄に捕まった！",
      ],
    }),
  ],
  [
    /^(.+)[은는] 마그마의 소용돌이에 갇혔다!$/,
    name => ({
      name,
      wording: [
        "{name은} 마그마의 소용돌이에 갇혔다!",
        "{name} was trapped in the vortex of magma!",
        "{name}はマグマの渦に閉じ込められた！",
      ],
    }),
  ],
  [
    /^(.+)[은는] 공격으로부터 몸을 지켰다!$/,
    name => ({
      name,
      wording: [
        "{name은} 공격으로부터 몸을 지켰다!",
        "{name} protected itself!",
        "{name}は攻撃から身を守った！",
      ],
    }),
  ],
  [/^(.+)[은는] (.+) 때문에 행동할 수 없다!$/, fromTable(CANNOT_ACT_REASONS, CANNOT_ACT)],
  [
    /^(.+)[은는] 반동으로 움직일 수 없다!$/,
    name => ({
      name,
      wording: [
        "공격의 반동으로 {name은} 움직일 수 없다!",
        "{name} must recharge!",
        "攻撃の反動で{name}は動けない！",
      ],
    }),
  ],
  [/^(.+)[은는] (.+) 상태가 되었다!$/, fromTable(STATUS_INFLICTED)],
  [
    /^(.+)의 상태이상이 회복되었다!$/,
    name => ({
      name,
      wording: [
        "{name}의 상태 이상이 나았다!",
        "{name}'s status returned to normal!",
        "{name}の状態異常が治った！",
      ],
    }),
  ],
  [
    /^(.+)[은는] 눈을 떴다!$/,
    name => ({
      name,
      wording: ["{name은} 눈을 떴다!", "{name} woke up!", "{name}は目を覚ました！"],
    }),
  ],
  [/^(.+)에게 (.+) 데미지!$/, fromTable(DAMAGE_CAUSES, OTHER_DAMAGE)],
  [
    /^(.+)의 HP가 회복되었다!$/,
    name => ({
      name,
      wording: ["{name은} 체력을 회복했다!", "{name} regained health!", "{name}は体力を回復した！"],
    }),
  ],
  [/^(.+)[은는] (.+)[을를] 준비하고 있다!$/, fromTable(CHARGE_TURN)],
  [
    /^()(.+)로 날씨가 바뀌었다!$/,
    (_, weather) => fromTable(WEATHER_STARTED)("", weather) ?? fromTable(WEATHER)("", weather),
  ],
  [/^()(.+)[이가] 계속되고 있다!$/, fromTable(WEATHER)],
  [/^(.+): (.+) 효과가 적용되었다!$/, fromTable(EFFECT_STARTED)],
  [/^(.+): (.+) 효과가 끝났다!$/, fromTable(EFFECT_ENDED)],
  [
    // Also written when an item is knocked off, stolen or swapped away.
    /^(.+): (.+)를 사용했다!$/,
    (name, item) => ({
      name,
      item,
      wording: [
        "{name}의 {item이} 없어졌다!",
        "{name}'s {item} is gone!",
        "{name}の{item}がなくなった！",
      ],
    }),
  ],
  [
    // Frisk reveals the opponent's item under the player's Pokémon, so nobody is named.
    /^(.+): (.+)의 효과!$/,
    (_, item) => ({
      item,
      wording: ["{item을} 지니고 있다!", "The held item is {item}!", "{item}を持っている！"],
    }),
  ],
  [/^(.+), 부탁해!$/, name => ({ name, wording: SENT_OUT, wordingBySide: SENT_OUT_BY_SIDE })],
  [
    /^(.+)[은는] 전투에서 벗어났다!$/,
    name => ({
      name,
      wording: [
        "{name은} 배틀에서 이탈했다!",
        "{name} fled from battle!",
        "{name}は戦闘から離脱した！",
      ],
    }),
  ],
  [
    /^(.+)의 (\S+)!$/,
    (name, move) => {
      if (ATTACK_SENTENCE_MOVES.has(move)) return { name, move, wording: MOVE_ATTACK };
      return USED_SENTENCE_MOVES.has(move) ? { name, move, wording: MOVE_USED } : null;
    },
  ],
];

/** Engine sentences that already read like the original and keep their existing translation. */
const UNCHANGED_ENGINE_SENTENCE = /(?:의 특성이 발동했다|번 맞았다|급소에 맞았다)!$/;

export function isBattleEngineSentence(sentence: string): boolean {
  return (
    STAT_CHANGE_MESSAGE.test(sentence) ||
    UNCHANGED_ENGINE_SENTENCE.test(sentence) ||
    matchWording(sentence) !== null
  );
}

/**
 * Puts one sentence of the locked battle engine into the original game's words, or returns null
 * when it has no wording here. Where the engine writes one sentence for several situations, the
 * wording stays true in all of them. Without `sides` a team is named after its Pokémon.
 */
export function rewordBattleSentence(
  sentence: string,
  locale: PokeLoungeLocale,
  sides: BattleSideNames | null,
  terms: BattleTermTranslator,
): string | null {
  const matched = matchWording(sentence);
  if (!matched) return null;
  const { name = "", move = "", item = "" } = matched;
  const side = getSide(name, sides);
  const values = {
    source: matched.source ? terms.pokemon(matched.source) : "",
    name: terms.pokemon(name),
    side: side ? SIDE_NAMES[locale][side] : SIDE_NAMES[locale].teamOf(terms.pokemon(name)),
    trainer: sides?.opponentTrainer
      ? terms.trainer(sides.opponentTrainer)
      : SIDE_NAMES[locale].opponent,
    move: terms.move(move),
    item: terms.item(item),
    type: matched.type ? terms.type(matched.type) : "",
  };
  const wording = (side && matched.wordingBySide?.[side]) || matched.wording;
  const template = wording[locale === "ko-KR" ? 0 : locale === "en-US" ? 1 : 2];
  const text = template.replace(
    /\{(name|source|side|trainer|move|item|type)(은|이|을|으로)?\}/g,
    (_, key: keyof typeof values, particle?: keyof typeof PARTICLES) =>
      particle ? PARTICLES[particle](values[key]) : values[key],
  );
  return locale === "en-US" ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

const SIDE_NAMES: Record<
  PokeLoungeLocale,
  { player: string; opponent: string; teamOf(name: string): string }
> = {
  "ko-KR": { player: "우리 편", opponent: "상대", teamOf: name => `${name} 쪽` },
  "en-US": {
    player: "your team",
    opponent: "the opposing team",
    teamOf: name => `${name}'s team`,
  },
  "ja-JP": { player: "味方", opponent: "相手", teamOf: name => `${name}の側` },
};

const PARTICLES = {
  은: withTopicParticle,
  이: withSubjectParticle,
  을: withObjectParticle,
  으로: withDirectionParticle,
};

function matchWording(sentence: string): MatchedWording | null {
  if (Object.hasOwn(FIXED_SENTENCES, sentence)) return { wording: FIXED_SENTENCES[sentence] };
  for (const [pattern, match] of ENGINE_SENTENCES) {
    const groups = pattern.exec(sentence);
    if (groups) return match(groups[1], groups[2]);
  }
  return null;
}

/** Two Pokémon of the same species cannot be told apart by name. */
function getSide(name: string, sides: BattleSideNames | null): BattleSide | null {
  if (!sides || sides.player === sides.opponent) return null;
  return name === sides.player ? "player" : name === sides.opponent ? "opponent" : null;
}
