import type { ComponentProps } from "react";
import { PageReloadButton } from "@/components/poke-lounge/ui/page-reload-button";
import { SITE_GNB_ICON_BUTTON, SiteGnb } from "@/components/poke-lounge/ui/site-gnb";
import { getSiteGnbCopy } from "@/components/poke-lounge/ui/site-gnb-copy";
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
        <section className={`${styles.panel} ${styles.menuPanel}`} role="status">
          <h2 className={styles.panelTitle}>{text.title}</h2>
          <p className={styles.meta}>{text.loading}</p>
        </section>
      </div>
    </>
  );
}

/** The league's site bar before its screens load: one step up is the first screen. */
export function LeagueSiteGnb({
  locale,
  ...props
}: { locale: LeagueLocale } & Partial<ComponentProps<typeof SiteGnb>>) {
  const gnb = getSiteGnbCopy(locale);
  return (
    <SiteGnb
      locale={locale}
      back={{ href: `/${locale}` }}
      parent={gnb.lounge}
      current={gnb.league}
      {...props}
    >
      {props.children}
      <PageReloadButton locale={locale} iconOnly className={SITE_GNB_ICON_BUTTON} />
    </SiteGnb>
  );
}

export function LeagueLoading({ locale }: { locale: LeagueLocale }) {
  return (
    <>
      <LeagueSiteGnb locale={locale} />
      <div className={`${styles.body} ${styles.reception}`}>
        <LeagueGuideScene locale={locale} />
        <LeagueBootPanel locale={locale} />
      </div>
    </>
  );
}
