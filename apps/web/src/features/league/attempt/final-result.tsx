import { Button, Heading, Panel, Stack, Text } from "@/components/poke-lounge/ui-kit";

import type { LeagueLocale, AttemptSummary } from "../contract";
import type { FinalView } from "../api/league";
import { getLeagueCopy, leagueText } from "../shell/copy";
import { useConfirmKey } from "./confirm-key";

export function FinalResult({
  locale,
  final,
  onHome,
}: {
  locale: LeagueLocale;
  final: FinalView;
  onHome(): void;
}) {
  const text = getLeagueCopy(locale);
  const confirm = useConfirmKey();
  return (
    <Panel>
      <Stack>
        <Heading>
          {final.position === 1
            ? leagueText(
                locale,
                "새 챔피언이 되었습니다!",
                "You’re the new Champion!",
                "新しいチャンピオンになりました！",
              )
            : leagueText(locale, "리그 완주", "League cleared", "リーグ完走")}
        </Heading>
        <Text>
          {leagueText(
            locale,
            "사천왕 4명과 챔피언을 모두 이겼습니다.",
            "You defeated all four Elite Four members and the Champion.",
            "四天王4人とチャンピオン全員に勝利しました。",
          )}
        </Text>
        {final.runClosed && (
          <Text>
            {leagueText(
              locale,
              "완주했으므로 성장이 초기화되었습니다. 다음 도전은 새 스타터로 시작합니다",
              "Training was reset after completion. Your next challenge starts with a new starter.",
              "完走したため育成はリセットされました。次の挑戦は新しいパートナーから始まります。",
            )}
          </Text>
        )}
        <Button ref={confirm} variant="primary" size="large" onClick={onHome}>
          {text.home}
        </Button>
      </Stack>
    </Panel>
  );
}
export function FailedResult({
  locale,
  attempt,
  onHome,
}: {
  locale: LeagueLocale;
  attempt: AttemptSummary;
  onHome(): void;
}) {
  const reasons: Record<string, string> = {
    lost: leagueText(locale, "패배", "Loss", "敗北"),
    draw: leagueText(locale, "무승부", "Draw", "引き分け"),
    turn_limit: leagueText(locale, "턴 상한", "Turn limit", "ターン上限"),
    forfeit: leagueText(locale, "도전 포기", "Forfeited", "挑戦放棄"),
    rejected_limit: leagueText(locale, "제출 거절 5회", "Five rejected submissions", "送信拒否5回"),
  };
  const confirm = useConfirmKey();
  return (
    <Panel>
      <Stack>
        <Heading>{leagueText(locale, "도전 종료", "Challenge ended", "挑戦終了")}</Heading>
        <Text>{reasons[attempt.failReason ?? ""] ?? attempt.failReason}</Text>
        <Text>
          {leagueText(
            locale,
            "배지와 성장은 유지됩니다. 홈에서 다시 입장할 수 있는지 확인하세요.",
            "You keep your badges and training progress. Check the League home for re-entry.",
            "バッジと育成の進行はそのままです。再入場できるかはリーグのホームで確認できます。",
          )}
        </Text>
        <Button ref={confirm} variant="primary" size="large" onClick={onHome}>
          {getLeagueCopy(locale).home}
        </Button>
      </Stack>
    </Panel>
  );
}
