import type { LeagueLocale } from "../contract";

const messages = {
  title: ["도감", "Dex", "図鑑"],
  open: ["도감", "Dex", "図鑑"],
  close: ["닫기", "Close", "閉じる"],
  seen: ["본 포켓몬", "Seen", "見つけた数"],
  caught: ["잡은 포켓몬", "Caught", "捕まえた数"],
  filterLabel: ["표시할 포켓몬", "Show", "表示するポケモン"],
  filterAll: ["전체", "All", "すべて"],
  filterSeen: ["본 것", "Seen", "見た"],
  filterCaught: ["잡은 것", "Caught", "捕まえた"],
  filterUnseen: ["못 본 것", "Not seen", "未発見"],
  search: ["번호나 이름으로 찾기", "Search by number or name", "番号か名前でさがす"],
  list: ["도감 목록", "Dex list", "図鑑リスト"],
  unknownName: ["?????", "?????", "?????"],
  caughtMark: ["잡음", "Caught", "捕獲済み"],
  seenMark: ["봄", "Seen", "発見済み"],
  unseenMark: ["아직 못 봄", "Not seen yet", "まだ見ていない"],
  empty: [
    "아직 만난 포켓몬이 없어. 풀숲에서 포켓몬을 만나 봐!",
    "You haven't met any Pokémon yet. Try the tall grass!",
    "まだポケモンに出会っていないよ。草むらで探してみよう！",
  ],
  noMatch: ["조건에 맞는 포켓몬이 없어", "No Pokémon match.", "条件に合うポケモンはいないよ。"],
  reload: ["다시 불러오기", "Reload", "再読み込み"],
  namesFailed: [
    "포켓몬 정보를 불러오지 못했습니다",
    "Could not load Pokémon data.",
    "ポケモンの情報を読み込めませんでした。",
  ],
  back: ["목록", "List", "リスト"],
  previous: ["이전", "Previous", "前へ"],
  next: ["다음", "Next", "次へ"],
  cry: ["울음소리", "Cry", "鳴き声"],
  front: ["앞모습", "Front", "正面"],
  backSprite: ["뒷모습", "Back", "背面"],
  types: ["타입", "Type", "タイプ"],
  firstSeen: ["처음 본 날", "First seen", "はじめて見た日"],
  firstCaught: ["처음 잡은 날", "First caught", "はじめて捕まえた日"],
  locked: [
    "잡으면 자세한 기록이 채워져",
    "Catch it to fill in the details.",
    "捕まえると詳しい記録がうまるよ。",
  ],
  stats: ["종족값", "Base stats", "種族値"],
  total: ["합계", "Total", "合計"],
  abilities: ["특성", "Abilities", "特性"],
  catchRate: ["포획률", "Catch rate", "捕獲率"],
  gender: ["성비", "Gender ratio", "性別比"],
  genderless: ["성별 없음", "Genderless", "性別不明"],
  maleOnly: ["수컷만", "Male only", "オスのみ"],
  femaleOnly: ["암컷만", "Female only", "メスのみ"],
  male: ["수컷", "Male", "オス"],
  female: ["암컷", "Female", "メス"],
  growth: ["성장 속도", "Growth rate", "成長の速さ"],
  eggCycles: ["부화 주기", "Egg cycles", "孵化サイクル"],
  evolution: ["진화", "Evolution", "進化"],
  noEvolution: ["진화하지 않아", "Does not evolve.", "進化しないよ。"],
  moves: ["레벨업 기술", "Level-up moves", "レベルで覚える技"],
  level: ["레벨", "Level", "レベル"],
  move: ["기술", "Move", "技"],
  hp: ["HP", "HP", "HP"],
  attack: ["공격", "Attack", "こうげき"],
  defense: ["방어", "Defense", "ぼうぎょ"],
  specialAttack: ["특수공격", "Sp. Atk", "とくこう"],
  specialDefense: ["특수방어", "Sp. Def", "とくぼう"],
  speed: ["스피드", "Speed", "すばやさ"],
} satisfies Record<string, [string, string, string]>;

const GROWTH = [
  ["보통 빠름", "Medium Fast", "100万タイプ"],
  ["불규칙", "Erratic", "60万タイプ"],
  ["변동", "Fluctuating", "164万タイプ"],
  ["보통 느림", "Medium Slow", "105万タイプ"],
  ["빠름", "Fast", "80万タイプ"],
  ["느림", "Slow", "125万タイプ"],
] as const;

const INDEX: Record<LeagueLocale, 0 | 1 | 2> = { "ko-KR": 0, "en-US": 1, "ja-JP": 2 };

export function getDexCopy(locale: LeagueLocale) {
  const index = INDEX[locale];
  const text = Object.fromEntries(
    Object.entries(messages).map(([key, value]) => [key, value[index]]),
  ) as Record<keyof typeof messages, string>;
  return {
    ...text,
    growthRate: (rate: number) => GROWTH[rate]?.[index] ?? "—",
    counter: (count: number, total: number) => `${count}/${total}`,
    catchRateValue: (rate: number) => `${rate}/255`,
    evolveLevel: (level: number) => [`Lv.${level}`, `Lv. ${level}`, `Lv.${level}`][index],
    entryLabel: (number: string, name: string, state: string) => `No.${number} ${name} · ${state}`,
  };
}
export type DexCopy = ReturnType<typeof getDexCopy>;
