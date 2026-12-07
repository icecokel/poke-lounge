import type { LeagueLocale } from "../contract";

const copy = {
  "ko-KR": {
    name: "리그 문지기",
    place: "리그 고원",
    needBadges: (required: number, badges: number) =>
      `이 너머는 포켓몬 리그다. 배지 ${required}개를 모은 트레이너만 들어갈 수 있지. 자네 배지는 지금 ${badges}개. 배지를 모두 모아 다시 오게!`,
    ask: (required: number, wait: string) =>
      `배지 ${required}개를 모두 모았군! 포켓몬 리그에 도전하겠나? 한 번 들어가면 ${wait} 동안 다시 들어갈 수 없다.`,
    challenge: "도전한다",
    notYet: "그만둔다",
    declined: "그런가. 준비가 되면 다시 오게.",
    cooldown: (clock: string) =>
      `리그에 다시 들어가려면 조금 더 기다려야 한다. 남은 시간 ${clock}. 그동안 포켓몬을 더 단련해 두게.`,
    closed: "지금은 리그 접수 기간이 아니다. 다음에 다시 오게.",
    party: "리그에는 포켓몬 6마리를 데리고 가야 한다. 파티를 갖춰서 다시 오게.",
    version: "게임이 새 버전으로 바뀌었다. 화면을 새로 고친 뒤 다시 오게.",
  },
  "en-US": {
    name: "League Gatekeeper",
    place: "League Plateau",
    needBadges: (required: number, badges: number) =>
      `Beyond here lies the Pokémon League. Only trainers with ${required} ${required === 1 ? "badge" : "badges"} may enter, and you have ${badges}. Come back when you have them all!`,
    ask: (required: number, wait: string) =>
      `You have ${required === 1 ? "the badge" : `all ${required} badges`}! Will you challenge the Pokémon League? Once you enter, you can't enter again for ${wait}.`,
    challenge: "Challenge",
    notYet: "Not yet",
    declined: "I see. Come back when you're ready.",
    cooldown: (clock: string) =>
      `You must wait a little longer to enter again. Time left: ${clock}. Keep training in the meantime.`,
    closed: "The League isn't taking challengers right now. Come back another time.",
    party: "You need six Pokémon to enter the League. Come back with a full party.",
    version: "The game has been updated. Reload the page and come back.",
  },
  "ja-JP": {
    name: "リーグの門番",
    place: "リーグ高原",
    needBadges: (required: number, badges: number) =>
      `この先はポケモンリーグだ。バッジを${required}個集めたトレーナーしか入れない。きみのバッジは今${badges}個。全部集めてまた来なさい！`,
    ask: (required: number, wait: string) =>
      `バッジ${required}個そろったな！ポケモンリーグに挑戦するか？一度入ると${wait}は再入場できないぞ。`,
    challenge: "挑戦する",
    notYet: "やめておく",
    declined: "そうか。準備ができたらまた来なさい。",
    cooldown: (clock: string) =>
      `再入場まではもう少し待つ必要がある。残り${clock}。その間にポケモンを鍛えておきなさい。`,
    closed: "今はリーグの受付期間ではない。また今度来なさい。",
    party: "リーグにはポケモンを6匹連れて行く必要がある。パーティを揃えてまた来なさい。",
    version: "ゲームが新しくなった。ページを再読み込みしてからまた来なさい。",
  },
} satisfies Record<LeagueLocale, unknown>;

export function gatekeeperCopy(locale: LeagueLocale) {
  return copy[locale] ?? copy["en-US"];
}
