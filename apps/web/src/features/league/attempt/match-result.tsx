import { formatLeagueScore } from "../shell/format-score";
import { Button } from "@/components/ui/button";
import type { Gen4Party } from "@poke-lounge/battle/gen4/types";
import type { LeagueBattleParty, LeagueLocale, LeagueMatchMeasure } from "../contract";
import { getLeagueCopy, leagueText } from "../shell/copy";
import { moveName, speciesName } from "../battle/lead-picker";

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
  const ratio = Number(measure.hpRatio.num) / Number(measure.hpRatio.den);
  const percent = new Intl.NumberFormat(locale, {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return (
    <div className="grid gap-4">
      <h2 className="text-xl font-bold">
        {leagueText(locale, "경기 결과", "Match result", "試合結果")} ·{" "}
        {measure.status === "won"
          ? leagueText(locale, "승리", "Win", "勝利")
          : measure.status === "lost"
            ? leagueText(locale, "패배", "Loss", "敗北")
            : leagueText(locale, "무승부", "Draw", "引き分け")}
        {opponentName && ` · ${opponentName}`}
      </h2>
      {measure.status !== clientOutcome && (
        <p role="alert">
          {leagueText(locale, "서버 판정 결과", "Server judged result", "サーバー判定結果")}
        </p>
      )}
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 rounded-lg border p-4 [&_dd]:text-end">
        <dt>
          F ·{" "}
          {leagueText(
            locale,
            "이번 경기에서 기절한 내 포켓몬",
            "Your Pokémon that fainted this match",
            "この試合でひんしになった自分のポケモン",
          )}
        </dt>
        <dd>{measure.faintedNew}</dd>
        <dt>
          H ·{" "}
          {leagueText(
            locale,
            "생존 포켓몬의 평균 남은 HP 비율",
            "Average HP percentage of your surviving Pokémon",
            "ひんしでない自分のポケモンの平均残りHP割合",
          )}
        </dt>
        <dd>{percent.format(ratio)}</dd>
        <dt>
          T · {leagueText(locale, "경기에 걸린 턴 수", "Turns taken", "試合にかかったターン数")}
        </dt>
        <dd>{measure.turns}</dd>
        <dt>Q · {text.matchScore}</dt>
        <dd>{formatLeagueScore(measure.qApprox, locale, 1)} / 100</dd>
      </dl>
      <p className="text-sm">
        {leagueText(
          locale,
          "승리하면 기절한 수, 남은 HP, 턴 효율로 경기 점수를 계산합니다. 패배하거나 비기면 0점입니다.",
          "On a win, the match score uses fainted Pokémon, remaining HP and turn efficiency. A loss or draw scores zero.",
          "勝利時は、ひんしになった数、残りHP、ターン効率で試合スコアが決まります。敗北や引き分けは0点です。",
        )}
      </p>
      {measure.status === "won" && beforeRecovery && afterRecovery && (
        <section className="grid gap-2">
          <h3 className="font-bold">
            {leagueText(
              locale,
              "경기 사이 회복 전 → 후",
              "Between-match recovery: before → after",
              "試合間の回復前 → 後",
            )}
          </h3>
          <ul className="grid gap-3">
            {afterRecovery.members.map(after => {
              const before = beforeRecovery.members.find(m => m.slotIndex === after.slotIndex);
              return (
                <li className="rounded-lg border p-3" key={after.slotIndex}>
                  <strong>{speciesName(after.speciesId, locale)}</strong> · HP{" "}
                  {before?.currentHp ?? "—"} → {after.currentHp}/{after.maxHp}
                  <p className="text-sm">
                    {after.moves
                      .map(
                        move =>
                          `${moveName(move.moveId, locale)} PP ${before?.moves.find(m => m.moveId === move.moveId)?.pp ?? "—"} → ${move.pp}/${move.maxPp}`,
                      )
                      .join(" · ")}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {nextName && (
        <p>
          {leagueText(locale, "다음 상대", "Next opponent", "次の相手")}: {nextName}
        </p>
      )}
      <Button onClick={onContinue}>{text.confirm}</Button>
    </div>
  );
}
