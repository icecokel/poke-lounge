import type { PokeLoungeLocale } from "@/components/poke-lounge/poke-lounge-copy";
import { withObjectParticle, withTopicParticle } from "@poke-lounge/battle/battle-message-text";

const copy = {
  "ko-KR": {
    name: "기술 지도원",
    noLessons: "배지를 따 오면 기술을 하나 가르쳐 주마. 관장을 이기고 다시 오너라.",
    greeting: (n: number) => `배지를 땄구나! 가르칠 수 있는 횟수는 ${n}번이다. 누구에게 가르칠까?`,
    nothingToTeach: (pokemon: string) =>
      `${pokemon}에게는 지금 가르칠 기술이 없구나. 다른 포켓몬을 골라 보거라.`,
    learned: (pokemon: string, move: string) =>
      `${withTopicParticle(pokemon)} ${withObjectParticle(move)} 배웠다!`,
    allUsed: "가르칠 수 있는 건 다 가르쳤다. 이제 리그에서 실력을 보여 다오.",
    choose: "누구에게 가르칠까요?",
    loading: "기술을 고르는 중…",
    options: (pokemon: string) => `${pokemon}에게 가르칠 기술`,
    hm: "비전머신",
    skip: "배우지 않기",
    leave: "그만두기",
    forget: "잊을 기술을 고르세요",
    failure: "기록하지 못했습니다. 바뀐 것은 없습니다.",
    unknown: "결과를 확인하지 못했습니다. 다시 시도해 주세요.",
    retry: "다시 시도",
    back: "돌아가기",
    unregistered: "서버에 아직 등록되지 않았습니다.",
  },
  "en-US": {
    name: "Move Tutor",
    noLessons: "Bring me a badge and I'll teach one move. Beat a Gym Leader, then come back.",
    greeting: (n: number) =>
      `You've earned a badge! I can teach ${n} more ${n === 1 ? "time" : "times"}. Who should learn?`,
    nothingToTeach: (pokemon: string) =>
      `I have nothing to teach ${pokemon} right now. Pick another Pokémon.`,
    learned: (pokemon: string, move: string) => `${pokemon} learned ${move}!`,
    allUsed: "I've taught you all I can. Go show your strength in the League.",
    choose: "Who should learn?",
    loading: "Choosing moves…",
    options: (pokemon: string) => `Moves for ${pokemon}`,
    hm: "HM",
    skip: "Don't learn",
    leave: "Leave",
    forget: "Choose a move to forget",
    failure: "Could not save the lesson. Nothing changed.",
    unknown: "Could not confirm the result. Please try again.",
    retry: "Try again",
    back: "Back",
    unregistered: "Not registered with the server yet.",
  },
  "ja-JP": {
    name: "わざの先生",
    noLessons: "バッジを取ってきたら、わざをひとつ教えよう。ジムリーダーに勝ってからまた来なさい。",
    greeting: (n: number) => `バッジを取ったな！教えられるのはあと${n}回だ。だれに教える？`,
    nothingToTeach: (pokemon: string) =>
      `${pokemon}には今教えられるわざがないな。ほかのポケモンを選びなさい。`,
    learned: (pokemon: string, move: string) => `${pokemon}は${move}をおぼえた！`,
    allUsed: "教えられることはすべて教えた。リーグで実力を見せてくれ。",
    choose: "だれに教えますか？",
    loading: "わざを選んでいます…",
    options: (pokemon: string) => `${pokemon}に教えるわざ`,
    hm: "ひでんマシン",
    skip: "おぼえない",
    leave: "やめる",
    forget: "わすれるわざを選んでください",
    failure: "記録できませんでした。変更はありません。",
    unknown: "結果を確認できませんでした。もう一度お試しください。",
    retry: "もう一度",
    back: "もどる",
    unregistered: "サーバーにまだ登録されていません。",
  },
};

export const tutorCopy = (locale: PokeLoungeLocale) => copy[locale];
