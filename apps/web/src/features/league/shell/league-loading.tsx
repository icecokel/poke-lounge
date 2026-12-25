import { Heading, Panel, Text } from "@/components/poke-lounge/ui-kit";
import type { LeagueLocale } from "../contract";
import { getLeagueCopy } from "./copy";
import { getGuideCopy } from "./guide-copy";
import { LeagueGuide, LeagueGuideScene } from "./league-guide";
import styles from "./league-frame.module.css";

export function LeagueBootPanel({ locale }: { locale: LeagueLocale }) {
  const text = getLeagueCopy(locale);
  return (
    <>
      <LeagueGuide lead={getGuideCopy(locale).welcome} line={text.loading} />
      <div className={styles.content}>
        <Panel asChild padding={4}>
          <section className={styles.menuPanel} role="status">
            <Heading>{text.title}</Heading>
            <Text tone="muted">{text.loading}</Text>
          </section>
        </Panel>
      </div>
    </>
  );
}

export function LeagueLoading({ locale }: { locale: LeagueLocale }) {
  return (
    <div className={`${styles.body} ${styles.reception}`}>
      <LeagueGuideScene locale={locale} />
      <LeagueBootPanel locale={locale} />
    </div>
  );
}
