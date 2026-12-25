import type { PokeLoungeCopy } from "../../../poke-lounge-copy";

export function getRoundStartText(copy: PokeLoungeCopy) {
  return copy.locale === "ko-KR"
    ? {
        gather: "중앙 집결",
        title: "모두 준비되면 함께 출발!",
        loading: "포켓몬 선택 · 필드 준비 확인 중",
        ready: (ready: number, total: number) => `준비 완료 ${ready} / ${total}`,
        count: "잠시 후 탐험 시작",
        countdown: (seconds: number) => `${seconds}초 뒤 탐험 시작`,
        go: "출발!",
        retry: "준비 확인 다시 시도",
        failed: "준비 확인에 실패했습니다.",
      }
    : copy.locale === "ja-JP"
      ? {
          gather: "中央に集合",
          title: "全員そろって出発！",
          loading: "ポケモン選択と準備を確認中",
          ready: (ready: number, total: number) => `準備完了 ${ready} / ${total}`,
          count: "まもなく探索開始",
          countdown: (seconds: number) => `${seconds}秒後に探索開始`,
          go: "スタート！",
          retry: "準備確認を再試行",
          failed: "準備を確認できませんでした。",
        }
      : {
          gather: "MEET IN THE PLAZA",
          title: "Everyone starts together",
          loading: "Choosing Pokémon and loading the field",
          ready: (ready: number, total: number) => `Ready ${ready} / ${total}`,
          count: "Exploration begins in",
          countdown: (seconds: number) => `Exploration begins in ${seconds}`,
          go: "GO!",
          retry: "Retry readiness",
          failed: "Unable to confirm readiness.",
        };
}
