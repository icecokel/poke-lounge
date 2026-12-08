import type { PokeLoungeLocale } from "../poke-lounge-copy";

type SiteGnbCopy = {
  back: string;
  location: string;
  lounge: string;
  friends: string;
  rooms: string;
  invited: string;
  starter: string;
  nickname: string;
  preparing: string;
  error: string;
  lobby(code: string): string;
  field: string;
  league: string;
  records: string;
  account: string;
  leagueEntry: string;
  leagueChallenge: string;
  leaveChallengeTitle: string;
  leaveChallengeDescription: string;
  leaveConfirm: string;
  stay: string;
};

const copy: Record<PokeLoungeLocale, SiteGnbCopy> = {
  "ko-KR": {
    back: "뒤로",
    location: "현재 위치",
    lounge: "포케 라운지",
    friends: "친구와 플레이",
    rooms: "방 만들기·참여",
    invited: "초대받은 방",
    starter: "스타터 선택",
    nickname: "닉네임",
    preparing: "준비 중",
    error: "오류",
    lobby: code => (code ? `대기실 ${code}` : "대기실"),
    field: "필드",
    league: "리그",
    records: "순위·기록",
    account: "계정",
    leagueEntry: "리그 입장",
    leagueChallenge: "리그 도전",
    leaveChallengeTitle: "리그 홈으로 갈까요?",
    leaveChallengeDescription:
      "도전은 그대로 남아 리그 홈의 '도전 이어 하기'로 돌아올 수 있습니다. 지금 경기는 선두 선택부터 다시 시작합니다.",
    leaveConfirm: "리그 홈으로",
    stay: "계속하기",
  },
  "en-US": {
    back: "Back",
    location: "You are here",
    lounge: "Poke Lounge",
    friends: "Play with friends",
    rooms: "Create or join",
    invited: "Invitation",
    starter: "Choose a starter",
    nickname: "Nickname",
    preparing: "Preparing",
    error: "Error",
    lobby: code => (code ? `Lobby ${code}` : "Lobby"),
    field: "Field",
    league: "League",
    records: "Standings & records",
    account: "Account",
    leagueEntry: "Enter league",
    leagueChallenge: "League challenge",
    leaveChallengeTitle: "Go to League home?",
    leaveChallengeDescription:
      "Your challenge stays open; use “Resume challenge” on League home to return. This match starts again from choosing your lead.",
    leaveConfirm: "League home",
    stay: "Keep playing",
  },
  "ja-JP": {
    back: "戻る",
    location: "現在地",
    lounge: "ポケラウンジ",
    friends: "友だちと遊ぶ",
    rooms: "部屋を作る・入る",
    invited: "招待された部屋",
    starter: "最初のポケモン",
    nickname: "ニックネーム",
    preparing: "準備中",
    error: "エラー",
    lobby: code => (code ? `待機室 ${code}` : "待機室"),
    field: "フィールド",
    league: "リーグ",
    records: "順位・記録",
    account: "アカウント",
    leagueEntry: "リーグに入場",
    leagueChallenge: "リーグ挑戦",
    leaveChallengeTitle: "リーグホームへ戻りますか？",
    leaveChallengeDescription:
      "挑戦はそのまま残り、リーグホームの「挑戦を再開」から戻れます。今の試合は先頭選びからやり直しになります。",
    leaveConfirm: "リーグホームへ",
    stay: "続ける",
  },
};

export function getSiteGnbCopy(locale: PokeLoungeLocale): SiteGnbCopy {
  return copy[locale] ?? copy["ko-KR"];
}
