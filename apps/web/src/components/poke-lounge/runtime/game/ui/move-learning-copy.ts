import { resolvePokeLoungeLocale } from "../../../poke-lounge-copy";
const COPY = {
  "ko-KR": {
    chooseTimer: (seconds: number) => `기술 선택: ${seconds}초`,
    newMoveOf: (pokemon: string) => `${pokemon}의 새 기술`,
    power: "위력",
    accuracy: "명중",
    chooseForget: "어떤 기술을 잊을까요?",
    chooseFirst: "잊을 기술 선택",
    confirm: (oldMove: string) => `${oldMove} 잊고 배우기`,
    learned: "기술 습득 완료!",
    next: "확인",
    question: function question(pokemon: string, oldMove: string, newMove: string) {
      return `${pokemon}의 「${oldMove}」 기술을 잊고 「${newMove}」 기술을 배울까요?`;
    },
  },
  "en-US": {
    chooseTimer: (seconds: number) => `Choose a move: ${seconds}s`,
    newMoveOf: (pokemon: string) => `${pokemon}'s new move`,
    power: "Pow.",
    accuracy: "Acc.",
    chooseForget: "Which move should be forgotten?",
    chooseFirst: "Choose a move",
    confirm: (oldMove: string) => `Forget ${oldMove} and learn`,
    learned: "New move learned!",
    next: "Continue",
    question: function question(pokemon: string, oldMove: string, newMove: string) {
      return `Should ${pokemon} forget ${oldMove} and learn ${newMove}?`;
    },
  },
  "ja-JP": {
    chooseTimer: (seconds: number) => `技の選択: ${seconds}秒`,
    newMoveOf: (pokemon: string) => `${pokemon}の新しい技`,
    power: "威力",
    accuracy: "命中",
    chooseForget: "どの技を忘れますか？",
    chooseFirst: "忘れる技を選択",
    confirm: (oldMove: string) => `${oldMove}を忘れて覚える`,
    learned: "技を覚えた！",
    next: "確認",
    question: function question(pokemon: string, oldMove: string, newMove: string) {
      return `${pokemon}は「${oldMove}」を忘れて「${newMove}」を覚えますか？`;
    },
  },
};
export function getMoveLearningCopy(locale?: string | null) {
  return COPY[resolvePokeLoungeLocale(locale)];
}
