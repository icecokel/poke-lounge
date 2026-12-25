import { Frame } from "@/components/poke-lounge/ui-kit";
import type { Metadata } from "next";
import { LeagueAppLoader } from "@/features/league/shell/league-app-loader";
import styles from "@/features/league/shell/league-frame.module.css";
import type { PokeLoungeLocale } from "@/components/poke-lounge/poke-lounge-copy";
import { getLocalizedPageMetadata } from "@/lib/seo/localized-metadata";
import { GAME_VIEWPORT } from "@/lib/viewport/game-viewport";

export const viewport = GAME_VIEWPORT;

// Without this the page inherited the home page's canonical and hreflang links.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  return getLocalizedPageMetadata((await params).locale, "league");
}

export default async function LeaguePage({
  params,
}: {
  params: Promise<{ locale: PokeLoungeLocale }>;
}) {
  const { locale } = await params;
  return (
    <main className={styles.page}>
      <Frame className={styles.frame}>
        <LeagueAppLoader locale={locale} />
      </Frame>
    </main>
  );
}
