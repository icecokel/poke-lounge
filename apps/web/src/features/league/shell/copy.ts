import type { LeagueLocale } from "../contract";

export function leagueText(locale: LeagueLocale, ko: string, en: string, ja: string): string {
  return locale === "ko-KR" ? ko : locale === "ja-JP" ? ja : en;
}
const messages = {
  title: ["리그", "League", "リーグ"],
  loading: ["불러오는 중…", "Loading…", "読み込み中…"],
  guest: ["게스트", "Guest", "ゲスト"],
  guestStart: ["로그인 없이 시작", "Start without logging in", "ログインせずに始める"],
  guestStarting: ["시작하는 중…", "Starting…", "開始中…"],
  guestRegister: [
    "로그인 없이 시작하거나 디스코드로 트레이너 등록을 할 수 있어.",
    "You can start without logging in or register with Discord.",
    "ログインせずに始めるか、Discordでトレーナー登録ができるよ。",
  ],
  guestNotice: [
    "프리리그는 로그인 없이 플레이할 수 있어요. 진행은 이 브라우저에 연결되며, 계정 메뉴에서 이어하기 코드를 받아 두면 다른 기기에서도 이어 할 수 있어요. 정식 시즌이 시작되면 기록이 초기화됩니다.",
    "You can play the pre-league without logging in. Your progress is linked to this browser. Save a resume code from the account menu to continue on another device. Records will be reset when the official season begins.",
    "プレリーグはログインせずにプレイできます。進行はこのブラウザーに紐づきます。アカウントメニューで再開コードを控えておくと、別の端末でも続きからプレイできます。正式シーズンが始まると記録はリセットされます。",
  ],
  guestSummary: [
    "프리리그는 로그인 없이 바로 플레이할 수 있어요.",
    "Play the pre-league without logging in.",
    "プレリーグはログインなしですぐ遊べます。",
  ],
  guestAccountNotice: [
    "코드를 받아 두면 다른 기기에서도 이어 할 수 있어요.",
    "Save a code to continue on another device.",
    "コードを控えると別の端末でも再開できます。",
  ],
  details: ["자세히", "Details", "詳しく"],
  loginInfo: ["로그인과 진행 저장", "Login and saved progress", "ログインと進行の保存"],
  close: ["닫기", "Close", "閉じる"],
  guestResumeInput: ["이어하기 코드 입력", "Enter resume code", "再開コードを入力"],
  guestResumeHelp: [
    "영문·숫자 12자예요. 하이픈·공백이 있어도 돼요. 최신 진행에서 이어 해요.",
    "12 letters and numbers. Hyphens and spaces are optional. Continue from your latest progress.",
    "英数字12文字です。ハイフンや空白は省略できます。最新の進行から再開します。",
  ],
  guestResumeSubmit: ["이어하기", "Continue", "続きからプレイ"],
  guestResumeInvalid: [
    "코드를 다시 확인해 주세요.",
    "Please check your code and try again.",
    "コードをもう一度確認してください。",
  ],
  guestResumeRateLimited: [
    "이어하기 코드 입력 시도가 너무 많아요. 한 시간 뒤 다시 시도해 주세요.",
    "Too many resume code attempts. Please try again in an hour.",
    "再開コードの入力回数が多すぎます。1時間後にもう一度お試しください。",
  ],
  guestCodeGet: ["이어하기 코드 받기", "Get resume code", "再開コードを取得"],
  guestCodeNew: ["새 코드 받기", "Get new code", "新しいコードを取得"],
  guestCodeLabel: ["이어하기 코드", "Resume code", "再開コード"],
  guestCodeIssued: ["이어하기 코드 발급됨", "Resume code issued", "再開コード発行済み"],
  guestCodeNotIssued: ["이어하기 코드 미발급", "No resume code issued yet", "再開コード未発行"],
  guestCodeWarning: [
    "이 코드를 아는 사람은 누구나 이 진행으로 플레이할 수 있어요. 다른 사람에게 보여 주지 마세요.",
    "Anyone who knows this code can play with this progress. Do not share it with others.",
    "このコードを知っている人は誰でもこの進行でプレイできます。他の人に見せないでください。",
  ],
  guestCodeRotateNotice: [
    "코드를 새로 받으면 예전 코드는 쓸 수 없어요.",
    "Getting a new code invalidates the previous code.",
    "新しいコードを取得すると、以前のコードは使えなくなります。",
  ],
  guestCodeOnce: [
    "이 창을 닫으면 코드를 다시 볼 수 없어요. 지금 복사해 안전한 곳에 보관해 주세요.",
    "You cannot view this code again after closing this dialog. Copy it now and store it safely.",
    "このウィンドウを閉じるとコードは再表示できません。今コピーして安全な場所に保管してください。",
  ],
  guestCodeConfirm: [
    "새 코드를 받을까요?",
    "Get a new resume code?",
    "新しい再開コードを取得しますか？",
  ],
  guestCodeCopy: ["복사", "Copy", "コピー"],
  guestCodeCopied: ["복사했어요.", "Copied.", "コピーしました。"],
  guestCodeCopyFailed: [
    "복사하지 못했어요. 선택된 코드를 직접 복사해 주세요.",
    "Could not copy. Please copy the selected code manually.",
    "コピーできませんでした。選択されたコードを手動でコピーしてください。",
  ],
  guestDiscordNotice: [
    "Discord로 로그인하면 별도 진행으로 시작돼요.",
    "Logging in with Discord starts separate progress.",
    "Discordでログインすると、ゲストとは別の進行で始まります。",
  ],
  noDeadline: ["마감 없음", "No deadline", "締切なし"],
  preLeagueReset: [
    "정식 시즌이 시작되면 기록이 초기화됩니다",
    "Records will be reset when the official season begins.",
    "正式シーズンが始まると記録はリセットされます。",
  ],
  preLeagueNoSettlement: [
    "프리리그는 정산하지 않아 명예의 전당과 최종 순위를 남기지 않습니다",
    "The pre-league is not settled, so it has no hall of fame or final ranks.",
    "プレリーグは集計を行わないため、殿堂入りと最終順位は記録されません。",
  ],
  closed: ["리그가 열려 있지 않습니다", "The league is not open.", "リーグは開催されていません。"],
  home: ["홈으로", "League home", "ホームへ"],
  account: ["계정 / 로그아웃", "Account / log out", "アカウント / ログアウト"],
  logout: ["로그아웃", "Log out", "ログアウト"],
  loggingOut: ["로그아웃 중…", "Logging out…", "ログアウト中…"],
  logoutFailed: [
    "로그아웃하지 못했습니다. 다시 시도해 주세요.",
    "Could not log out. Please try again.",
    "ログアウトできませんでした。もう一度お試しください。",
  ],
  retry: ["다시 시도", "Try again", "再試行"],
  refresh: ["새로 고침", "Refresh", "再読み込み"],
  cancel: ["취소", "Cancel", "キャンセル"],
  confirm: ["확인", "Confirm", "確認"],
  version: [
    "새 버전이 배포되었습니다. 새로 고침해 주세요",
    "A new version is available. Please refresh.",
    "新しいバージョンが公開されました。再読み込みしてください。",
  ],
  entryRunMissing: [
    "진행 중인 성장을 확인하지 못해 리그 홈으로 돌아왔습니다. 저장된 성장은 필드에서 이어 할 수 있습니다.",
    "Your current training could not be confirmed, so you were returned to the league home. Saved training can be continued in the field.",
    "進行中の育成を確認できなかったため、リーグホームに戻りました。保存済みの育成はフィールドで続けられます。",
  ],
  resume: ["도전 이어 하기", "Resume challenge", "挑戦を再開"],
  enter: ["리그 입장", "Enter league", "リーグに入場"],
  gatekeeperGuide: [
    "리그 입장은 필드 동쪽 끝으로 나가 리그 고원의 문지기에게 말을 걸어서 합니다.",
    "To enter the League, leave the field by its east edge and talk to the gatekeeper on the League Plateau.",
    "リーグへの入場は、フィールドの東の端から出て、リーグ高原の門番に話しかけて行います。",
  ],
  grow: ["리그 시작", "Start the League", "リーグを始める"],
  continueGrowth: ["성장 계속", "Continue training", "育成を続ける"],
  unnamed: ["이름 없음", "No name", "名前なし"],
  badges: ["배지", "Badges", "バッジ"],
  badgeEarned: ["획득", "earned", "獲得"],
  badgeMissing: ["미획득", "not earned", "未獲得"],
  inviteFriend: ["친구를 리그로 부르자", "Invite a friend", "友だちをリーグに呼ぼう"],
  sendChallenge: ["도전장 보내기", "Send a challenge", "挑戦状を送る"],
  bestRank: ["시즌 최고 순위", "Season best rank", "シーズン最高順位"],
  standings: ["상위 5", "Top five", "上位5人"],
  records: ["순위·기록", "Standings & records", "順位・記録"],
  expired: [
    "시즌 마감으로 도전이 만료되었습니다(기록 없음, 성장 유지)",
    "The challenge expired at the season deadline. No record; training is kept.",
    "シーズン締切で挑戦が失効しました。記録なし、育成は維持されます。",
  ],
  retired: [
    "서버 업데이트로 도전이 무효가 되었습니다. 배지는 유지되며 이 도전은 재입장 제한에서 제외됩니다.",
    "A server update voided the challenge. You keep your badges, and this attempt does not count toward the re-entry wait.",
    "サーバー更新により挑戦が無効になりました。バッジは維持され、この挑戦は再入場制限の対象外です。",
  ],
  disclosure: [
    "브라우저에서 경기할 수 있도록 상대 파티와 경기의 우연을 정하는 값(시드)이 공개됩니다. 공정한 경기를 위해 경기마다 급소와 빗나감 횟수를 기록하고 특이한 기록을 확인합니다.",
    "Your browser receives the opposing party and the seed that determines chance during a match. To keep play fair, we record critical hits and misses in each match and review unusual results.",
    "ブラウザーで対戦できるように、相手のパーティと試合中の偶然を決める値（シード）が公開されます。公平な対戦のため、試合ごとに急所に当たった回数や技が外れた回数を記録し、特異な結果を確認します。",
  ],
} as const;
/** Johto gyms in order: each leader's face card and badge under /assets/poke-lounge/league. */
export const LEAGUE_BADGES = [
  {
    key: "zephyr",
    leader: "falkner",
    names: ["윙배지", "Zephyr Badge", "ウイングバッジ"],
    leaders: ["비상", "Falkner", "ハヤト"],
  },
  {
    key: "hive",
    leader: "bugsy",
    names: ["인섹트배지", "Hive Badge", "インセクトバッジ"],
    leaders: ["호일", "Bugsy", "ツクシ"],
  },
  {
    key: "plain",
    leader: "whitney",
    names: ["레귤러배지", "Plain Badge", "レギュラーバッジ"],
    leaders: ["꼭두", "Whitney", "アカネ"],
  },
  {
    key: "fog",
    leader: "morty",
    names: ["팬텀배지", "Fog Badge", "ファントムバッジ"],
    leaders: ["유빈", "Morty", "マツバ"],
  },
  {
    key: "storm",
    leader: "chuck",
    names: ["쇼크배지", "Storm Badge", "ショックバッジ"],
    leaders: ["사도", "Chuck", "シジマ"],
  },
  {
    key: "mineral",
    leader: "jasmine",
    names: ["스틸배지", "Mineral Badge", "スチールバッジ"],
    leaders: ["규리", "Jasmine", "ミカン"],
  },
  {
    key: "glacier",
    leader: "pryce",
    names: ["아이스배지", "Glacier Badge", "アイスバッジ"],
    leaders: ["류옹", "Pryce", "ヤナギ"],
  },
  {
    key: "rising",
    leader: "clair",
    names: ["라이징배지", "Rising Badge", "ライジングバッジ"],
    leaders: ["이향", "Clair", "イブキ"],
  },
] as const;
export function leagueBadgeName(index: number, locale: LeagueLocale): string {
  const [ko, en, ja] = LEAGUE_BADGES[index]!.names;
  return leagueText(locale, ko, en, ja);
}
export function leagueBadgeLeader(index: number, locale: LeagueLocale): string {
  const [ko, en, ja] = LEAGUE_BADGES[index]!.leaders;
  return leagueText(locale, ko, en, ja);
}
export function getLeagueCopy(locale: LeagueLocale) {
  const index = locale === "ko-KR" ? 0 : locale === "ja-JP" ? 2 : 1;
  return Object.fromEntries(
    Object.entries(messages).map(([key, values]) => [key, values[index]]),
  ) as Record<keyof typeof messages, string>;
}
