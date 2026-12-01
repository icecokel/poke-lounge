import { formatLeagueScore } from "../shell/format-score";
import menu from "@/components/poke-lounge/ui/room-menu.module.css";
import type { StandingEntry } from "../api/league";
import type { LeagueLocale } from "../contract";
import { PokemonIcon, speciesName, moveName } from "../battle/lead-picker";
import { getLeagueCopy } from "../shell/copy";
import { getRecordsCopy } from "./copy";
import { leagueRoleLabel } from "./role";
import { leagueOpponentName } from "../npc-name";

export function PartyCard({
  entry,
  locale,
  namesReady,
  isMe = false,
}: {
  entry: StandingEntry;
  locale: LeagueLocale;
  namesReady: boolean;
  isMe?: boolean;
}) {
  const text = getLeagueCopy(locale);
  return (
    <section className={`${menu.panel} grid min-w-0 gap-3 p-3`}>
      <h3 className="flex flex-wrap items-center gap-2 font-bold [overflow-wrap:anywhere]">
        <span>
          {entry.position}. {leagueOpponentName(entry, locale)}
        </span>
        {isMe && <span className="rounded border px-2 text-sm">{getRecordsCopy(locale).me}</span>}
      </h3>
      <p>
        {leagueRoleLabel(entry.position, entry.kind, locale)} ·{" "}
        {formatLeagueScore(entry.score, locale)} {text.score}
      </p>
      <ul className="grid gap-3 sm:grid-cols-2">
        {entry.publicParty.map((member, index) => (
          <li key={index} className="flex min-w-0 items-start gap-2">
            <PokemonIcon speciesId={member.speciesId} />
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <p>
                {namesReady ? speciesName(member.speciesId, locale) : `#${member.speciesId}`} Lv
                {member.level}
              </p>
              {namesReady && (
                <p className="text-sm">
                  {member.moveIds.length
                    ? member.moveIds.map((id, index) => (
                        <span key={id} className="inline-block">
                          {index > 0 ? " · " : ""}
                          {moveName(id, locale)}
                        </span>
                      ))
                    : "—"}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
