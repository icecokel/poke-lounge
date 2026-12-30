import type { PokeLoungeLocale } from "@/components/poke-lounge/poke-lounge-copy";
import { withObjectParticle, withTopicParticle } from "@poke-lounge/battle/battle-message-text";

const copy = {
  "ko-KR": {
    name: "기술 가르침 아저씨",
    wait: (hours: number, minutes: number) =>
      hours ? (minutes ? `${hours}시간 ${minutes}분` : `${hours}시간`) : `${minutes}분`,
    resting: (wait: string) => `한 번에 하나씩만 가르친단다. ${wait} 뒤에 새 기술을 준비해 두마.`,
    greeting: (wait: string) =>
      `가르쳐 줄 기술은 2시간마다 바뀐단다. 지금 기술은 ${wait} 뒤에 바뀐다. 어떤 기술을 배워 볼 테냐?`,
    notNow: (pokemon: string, move: string) =>
      `${pokemon}에게는 지금 ${withObjectParticle(move)} 가르칠 수 없구나. 다른 포켓몬을 골라 보거라.`,
    changed: "마침 가르칠 기술이 바뀌었구나. 다시 골라 보거라.",
    learned: (pokemon: string, move: string) =>
      `${withTopicParticle(pokemon)} ${withObjectParticle(move)} 배웠다!`,
    moves: "가르칠 기술을 고르세요",
    learners: (count: number) =>
      count ? `파티에서 ${count}마리가 배울 수 있음` : "파티에 배울 수 있는 포켓몬이 없음",
    choose: (move: string) => `${withObjectParticle(move)} 누구에게 가르칠까요?`,
    canLearn: "배울 수 있다",
    cannotLearn: "배울 수 없다",
    alreadyKnows: "이미 알고 있다",
    listFailure: "기술 목록을 불러오지 못했습니다.",
    loading: "기술을 고르는 중…",
    hm: "비전머신",
    leave: "그만두기",
    forget: "잊을 기술을 고르세요",
    confirmForget: (move: string) => `${withObjectParticle(move)} 잊게 해도 괜찮겠습니까?`,
    forgetIt: "잊게 한다",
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
      `My moves change every two hours. These change in ${wait}. Which move would you like?`,
    notNow: (pokemon: string, move: string) =>
      `I can't teach ${move} to ${pokemon} right now. Pick another Pokémon.`,
    changed: "My moves just changed. Pick again.",
    learned: (pokemon: string, move: string) => `${pokemon} learned ${move}!`,
    moves: "Choose a move to teach",
    learners: (count: number) =>
      count ? `${count} in your party can learn it` : "No one in your party can learn it",
    choose: (move: string) => `Who should learn ${move}?`,
    canLearn: "Can learn",
    cannotLearn: "Can't learn",
    alreadyKnows: "Already knows it",
    listFailure: "Could not load the moves.",
    loading: "Choosing moves…",
    hm: "HM",
    leave: "Leave",
    forget: "Choose a move to forget",
    confirmForget: (move: string) => `Is it OK to forget ${move}?`,
    forgetIt: "Forget it",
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
      `教えるわざは2時間ごとに変わるぞ。今のわざは${wait}後に変わる。どのわざを覚えたい？`,
    notNow: (pokemon: string, move: string) =>
      `${pokemon}には今${move}を教えられないな。ほかのポケモンを選びなさい。`,
    changed: "ちょうどわざが変わったところだ。もう一度選びなさい。",
    learned: (pokemon: string, move: string) => `${pokemon}は${move}をおぼえた！`,
    moves: "教えるわざを選んでください",
    learners: (count: number) =>
      count ? `手持ちの${count}匹がおぼえられる` : "手持ちにおぼえられるポケモンがいない",
    choose: (move: string) => `${move}をだれに教えますか？`,
    canLearn: "おぼえられる",
    cannotLearn: "おぼえられない",
    alreadyKnows: "もうおぼえている",
    listFailure: "わざの一覧を読み込めませんでした。",
    loading: "わざを選んでいます…",
    hm: "ひでんマシン",
    leave: "やめる",
    forget: "わすれるわざを選んでください",
    confirmForget: (move: string) => `${move}をわすれさせてもいいですか？`,
    forgetIt: "わすれさせる",
    failure: "記録できませんでした。変更はありません。",
    unknown: "結果を確認できませんでした。もう一度お試しください。",
    retry: "もう一度",
    back: "もどる",
    unregistered: "サーバーにまだ登録されていません。",
  },
};

export const tutorCopy = (locale: PokeLoungeLocale) => copy[locale];
