import type { PokeLoungeLocale } from "@/components/poke-lounge/poke-lounge-copy";
import { withObjectParticle, withTopicParticle } from "@poke-lounge/battle/battle-message-text";

const copy = {
  "ko-KR": {
    name: "기술 가르침 아저씨",
    wait: (hours: number, minutes: number) =>
      hours ? (minutes ? `${hours}시간 ${minutes}분` : `${hours}시간`) : `${minutes}분`,
    resting: (wait: string) => `한 번에 하나씩만 가르친단다. ${wait} 뒤에 새 기술을 준비해 두마.`,
    greeting: (wait: string) =>
      `가르쳐 줄 기술은 2시간마다 바뀐단다. 지금 기술은 ${wait} 뒤에 바뀐다. 누구에게 가르칠까?`,
    nothingToTeach: (pokemon: string) =>
      `${pokemon}에게는 지금 가르칠 기술이 없구나. 다른 포켓몬을 골라 보거라.`,
    learned: (pokemon: string, move: string) =>
      `${withTopicParticle(pokemon)} ${withObjectParticle(move)} 배웠다!`,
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
    wait: (hours: number, minutes: number) =>
      hours ? (minutes ? `${hours} h ${minutes} min` : `${hours} h`) : `${minutes} min`,
    resting: (wait: string) => `I teach one move at a time. I'll have new moves ready in ${wait}.`,
    greeting: (wait: string) =>
      `My moves change every two hours. These change in ${wait}. Who should learn?`,
    nothingToTeach: (pokemon: string) =>
      `I have nothing to teach ${pokemon} right now. Pick another Pokémon.`,
    learned: (pokemon: string, move: string) => `${pokemon} learned ${move}!`,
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
    name: "わざおしえ",
    wait: (hours: number, minutes: number) =>
      hours ? (minutes ? `${hours}時間${minutes}分` : `${hours}時間`) : `${minutes}分`,
    resting: (wait: string) =>
      `教えるのは一度にひとつだけだ。${wait}後に新しいわざを用意しておこう。`,
    greeting: (wait: string) =>
      `教えるわざは2時間ごとに変わるぞ。今のわざは${wait}後に変わる。だれに教える？`,
    nothingToTeach: (pokemon: string) =>
      `${pokemon}には今教えられるわざがないな。ほかのポケモンを選びなさい。`,
    learned: (pokemon: string, move: string) => `${pokemon}は${move}をおぼえた！`,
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
