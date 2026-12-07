import { LeagueAppLoader } from "@/features/league/shell/league-app-loader";
import styles from "@/features/league/shell/league-frame.module.css";
import type { PokeLoungeLocale } from "@/components/poke-lounge/poke-lounge-copy";
import { GAME_VIEWPORT } from "@/lib/viewport/game-viewport";

export const viewport = GAME_VIEWPORT;

export default async function LeaguePage({
  params,
}: {
  params: Promise<{ locale: PokeLoungeLocale }>;
}) {
  const { locale } = await params;
  return (
    <main className={styles.page}>
      <div className={styles.frame} data-site-gnb-host>
        <LeagueAppLoader locale={locale} />
      </div>
    </main>
  );
}
