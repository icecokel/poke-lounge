import {
  Button,
  Heading,
  Panel,
  Stack,
  Text,
  Notice,
  ItemList,
} from "@/components/poke-lounge/ui-kit";

import type { Gen4Party } from "@poke-lounge/battle/gen4/types";
import type { LeagueBattleParty, LeagueLocale, LeagueMatchMeasure } from "../contract";
import { getLeagueCopy, leagueText } from "../shell/copy";
import { moveName, speciesName } from "../battle/lead-picker";
import { useConfirmKey } from "./confirm-key";

export function MatchResult({
  locale,
  measure,
  opponentName,
  clientOutcome,
  beforeRecovery,
  afterRecovery,
  nextName,
  onContinue,
}: {
  locale: LeagueLocale;
  measure: LeagueMatchMeasure;
  opponentName?: string;
  clientOutcome: string | null;
  beforeRecovery?: Gen4Party;
  afterRecovery?: LeagueBattleParty;
  nextName?: string;
  onContinue(): void;
}) {
  const text = getLeagueCopy(locale);
  const confirm = useConfirmKey();
  const ratio = Number(measure.hpRatio.num) / Number(measure.hpRatio.den);
  const percent = new Intl.NumberFormat(locale, {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return (
    <Panel>
      <Stack>
        <Heading>
          {leagueText(locale, "경기 결과", "Match result", "試合結果")} ·{" "}
          {measure.status === "won"
            ? leagueText(locale, "승리", "Win", "勝利")
            : measure.status === "lost"
              ? leagueText(locale, "패배", "Loss", "敗北")
              : leagueText(locale, "무승부", "Draw", "引き分け")}
          {opponentName && ` · ${opponentName}`}
        </Heading>
        {measure.status !== clientOutcome && (
          <Notice tone="warning">
            {leagueText(locale, "서버 판정 결과", "Server judged result", "サーバー判定結果")}
          </Notice>
        )}
        <Panel asChild tone="soft" padding={4}>
          <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 [&_dd]:text-end">
            <dt>
              {leagueText(
                locale,
                "이번 경기에서 기절한 내 포켓몬",
                "Your Pokémon that fainted this match",
                "この試合でひんしになった自分のポケモン",
              )}
            </dt>
            <dd>{measure.faintedNew}</dd>
            <dt>
              {leagueText(
                locale,
                "생존 포켓몬의 평균 남은 HP 비율",
                "Average HP percentage of your surviving Pokémon",
                "ひんしでない自分のポケモンの平均残りHP割合",
              )}
            </dt>
            <dd>{percent.format(ratio)}</dd>
            <dt>
              {leagueText(locale, "경기에 걸린 턴 수", "Turns taken", "試合にかかったターン数")}
            </dt>
            <dd>{measure.turns}</dd>
          </dl>
        </Panel>
        {measure.status === "won" && beforeRecovery && afterRecovery && (
          <section className="grid gap-2">
            <Heading level={3}>
              {leagueText(
                locale,
                "경기 사이 회복 전 → 후",
                "Between-match recovery: before → after",
                "試合間の回復前 → 後",
              )}
            </Heading>
            <ItemList>
              {afterRecovery.members.map(after => {
                const before = beforeRecovery.members.find(m => m.slotIndex === after.slotIndex);
                return (
                  <li className="py-2" key={after.slotIndex}>
                    <strong>{speciesName(after.speciesId, locale)}</strong> · HP{" "}
                    {before?.currentHp ?? "—"} → {after.currentHp}/{after.maxHp}
                    <ul className="text-sm">
                      {after.moves.map(move => (
                        <li key={move.moveId}>
                          {`${moveName(move.moveId, locale)} PP ${before?.moves.find(m => m.moveId === move.moveId)?.pp ?? "—"} → ${move.pp}/${move.maxPp}`}
                        </li>
                      ))}
                    </ul>
                  </li>
                );
              })}
            </ItemList>
          </section>
        )}
        {nextName && (
          <Text>
            {leagueText(locale, "다음 상대", "Next opponent", "次の相手")}: {nextName}
          </Text>
        )}
        <Button ref={confirm} variant="primary" size="large" onClick={onContinue}>
          {text.confirm}
        </Button>
      </Stack>
    </Panel>
  );
}
