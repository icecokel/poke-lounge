import { resolvePokeLoungeLocale } from "../poke-lounge-copy";

const COPY = {
  "ko-KR": {
    skipMessage: "메시지 넘기기",
    bagCommand: "몬스터볼",
    pcLabel: "PC",
    pcNoSelection: "포켓몬을 선택하세요",
    expMax: "EXP MAX",
    expToNextLevel: (remaining: number) => `다음 레벨까지 ${remaining} EXP`,
    selected: "선택됨",
    selectPokemon: "교체할 포켓몬을 선택하세요",
    switchPokemon: "이 포켓몬으로 교체",
    noSwitch: "교체할 수 있는 포켓몬이 없습니다.",
    cannotSwitch: "지금은 교체할 수 없습니다",
    forcedSwitch: "다음에 내보낼 포켓몬을 선택하세요",
    runCommand: "도망간다",
    returnCommand: "돌아간다",
    competitiveUnavailable: "대회에서 사용 불가",
    captureHint: "무제한 · 포획 실패 가능",
    talkNoTarget: "대화할 대상에게 가까이 가세요",
    invalidSelection: "선택한 대상의 상태가 바뀌었습니다. 다시 선택해 주세요.",
    missing: "정보를 확인할 수 없습니다",
    runTitle: "도망칠까요?",
    runDescription: "현재 전투에서 도망을 시도합니다. 성공 여부는 게임 규칙에 따라 결정됩니다.",
    confirmRun: "도망 시도",
    timeLeft: (seconds: number) => `선택 시간 ${seconds}s`,
    timeExpired: "다음 상태를 기다리는 중",
    ppEmpty: "PP 부족",
    emptyMove: "빈 기술",
    returnToGame: "게임으로 돌아가기",
    partyHelp:
      "파티 카드는 선두 포켓몬을 바꾸는 메뉴입니다. 선두는 이미 선택되어 있습니다. 별도의 상세 화면은 제공하지 않습니다.",
  },
  "en-US": {
    skipMessage: "Skip message",
    bagCommand: "Poké Ball",
    pcLabel: "PC",
    pcNoSelection: "Choose a Pokémon",
    expMax: "EXP MAX",
    expToNextLevel: (remaining: number) => `${remaining} EXP to next level`,
    selected: "Selected",
    selectPokemon: "Choose a Pokémon to switch in",
    switchPokemon: "Switch to this Pokémon",
    noSwitch: "No Pokémon can switch in.",
    cannotSwitch: "Cannot switch now",
    forcedSwitch: "Choose the next Pokémon to send out",
    runCommand: "Run",
    returnCommand: "Back",
    competitiveUnavailable: "Unavailable in tournaments",
    captureHint: "Unlimited · capture may fail",
    talkNoTarget: "Move closer to interact",
    invalidSelection: "This selection has changed. Please choose again.",
    missing: "Information unavailable",
    runTitle: "Run from this battle?",
    runDescription: "Attempt to escape this battle. Success depends on the game rules.",
    confirmRun: "Attempt escape",
    timeLeft: (seconds: number) => `Time left ${seconds}s`,
    timeExpired: "Waiting for the next state",
    ppEmpty: "No PP",
    emptyMove: "Empty move",
    returnToGame: "Return to game",
    partyHelp:
      "Choose a party card to change the lead Pokémon. The lead is already selected. A separate details screen is not available.",
  },
  "ja-JP": {
    skipMessage: "メッセージを進める",
    bagCommand: "モンスターボール",
    pcLabel: "PC",
    pcNoSelection: "ポケモンを選んでください",
    expMax: "EXP MAX",
    expToNextLevel: (remaining: number) => `次のレベルまで ${remaining} EXP`,
    selected: "選択中",
    selectPokemon: "交代するポケモンを選んでください",
    switchPokemon: "このポケモンに交代",
    noSwitch: "交代できるポケモンがいません。",
    cannotSwitch: "今は交代できません",
    forcedSwitch: "次に出すポケモンを選んでください",
    runCommand: "にげる",
    returnCommand: "もどる",
    competitiveUnavailable: "大会では使用できません",
    captureHint: "無制限・捕獲失敗の可能性あり",
    talkNoTarget: "話しかける相手に近づいてください",
    invalidSelection: "選んだ対象の状態が変わりました。選び直してください。",
    missing: "情報を確認できません",
    runTitle: "逃げますか？",
    runDescription: "この戦闘から逃げようとします。成功するかはゲームのルールで決まります。",
    confirmRun: "逃げる",
    timeLeft: (seconds: number) => `残り時間 ${seconds}秒`,
    timeExpired: "次の状態を待っています",
    ppEmpty: "PP不足",
    emptyMove: "技なし",
    returnToGame: "ゲームに戻る",
    partyHelp:
      "手持ちのカードで先頭のポケモンを変更します。先頭は選択済みです。個別の詳細画面はありません。",
  },
};
export function getMobileUiCopy(locale: string) {
  return COPY[resolvePokeLoungeLocale(locale)];
}

export function formatMobileHp(
  currentHp: number | null,
  maxHp: number | null,
  statusLabel: string | null,
): string {
  if (currentHp === null || maxHp === null) {
    return "- / -";
  }

  return `${currentHp}/${maxHp}${statusLabel ? ` · ${statusLabel}` : ""}`;
}
