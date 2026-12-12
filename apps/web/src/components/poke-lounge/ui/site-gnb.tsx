"use client";

import { IconButton, ButtonLink } from "../ui-kit";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLocale } from "next-intl";
import { usePathname } from "next/navigation";
import { useSyncExternalStore, type ReactNode } from "react";
import type { PokeLoungeLocale } from "../poke-lounge-copy";
import { PageReloadButton } from "./page-reload-button";
import { getSiteGnbCopy } from "./site-gnb-copy";
import { siteGnbStore, type SiteGnbConfig } from "./site-gnb-store";
import styles from "./site-gnb.module.css";

export { useSiteGnb, type SiteGnbBack, type SiteGnbConfig } from "./site-gnb-store";

/** Class for icon buttons a screen registers in the bar's trailing slot. */
export const SITE_GNB_ICON_BUTTON = styles.icon;

/** Routes that keep their own page header (marketing intro and guides). */
function isDocumentPage(path: string) {
  return path === "/intro" || path.startsWith("/intro/") || path.startsWith("/guide");
}

/**
 * The route's place before any screen registers (server render, loading): this is what
 * the first paint shows, so the league never flashes the first-screen logo.
 */
function fallbackFor(path: string, locale: PokeLoungeLocale): SiteGnbConfig {
  const text = getSiteGnbCopy(locale);
  if (path === "/league" || path.startsWith("/league/"))
    return {
      back: { href: `/${locale}` },
      parent: text.lounge,
      current: text.league,
      actions: <PageReloadButton locale={locale} iconOnly className={styles.icon} />,
    };
  return {};
}

/**
 * Site-wide top bar, rendered once by the locale layout above every screen. Screens only
 * register their location, back action and icons with `useSiteGnb`.
 */
export function SiteGnbRoot({ children }: { children: ReactNode }) {
  const locale = useLocale() as PokeLoungeLocale;
  const pathname = usePathname() ?? "";
  const path = pathname.replace(/^\/(ko-KR|en-US|ja-JP)(?=\/|$)/, "") || "/";
  const registered = useSyncExternalStore(
    siteGnbStore.subscribe,
    siteGnbStore.getSnapshot,
    siteGnbStore.getServerSnapshot,
  );
  if (isDocumentPage(path)) return children;
  const config = registered ?? fallbackFor(path, locale);
  // Keep the same wrapper either way: swapping it would remount the running game.
  return (
    <div className={config.hidden ? styles.rootHidden : styles.root} data-site-gnb-root>
      {config.hidden ? null : <SiteGnbBar locale={locale} config={config} />}
      {children}
    </div>
  );
}

function SiteGnbBar({ locale, config }: { locale: PokeLoungeLocale; config: SiteGnbConfig }) {
  const text = getSiteGnbCopy(locale);
  const { back, parent, current, actions } = config;
  return (
    <header className={styles.bar} data-site-gnb>
      <div className={styles.inner}>
        {back ? (
          back.href ? (
            <ButtonLink
              className={styles.icon}
              data-bar="true"
              data-icon
              href={back.href}
              aria-label={text.back}
              title={text.back}
            >
              <ChevronLeft size={22} strokeWidth={3} aria-hidden="true" />
            </ButtonLink>
          ) : (
            <IconButton
              bar
              label={text.back}
              icon={<ChevronLeft size={22} strokeWidth={3} aria-hidden="true" />}
              className={styles.icon}
              disabled={back.disabled}
              onClick={back.onClick}
              data-site-gnb-back="true"
            />
          )
        ) : (
          <span className={styles.brand}>
            <span className={styles.logo} aria-hidden="true" />
            <span>POKE LOUNGE</span>
          </span>
        )}
        <div className={styles.main}>
          {current ? (
            <nav className={styles.location} aria-label={text.location}>
              {parent ? (
                <>
                  <span className={styles.parent}>{parent}</span>
                  <ChevronRight
                    className={styles.separator}
                    size={14}
                    strokeWidth={3}
                    aria-hidden
                  />
                </>
              ) : null}
              <span className={styles.current} aria-current="page">
                {current}
              </span>
            </nav>
          ) : null}
        </div>
        {actions ? <div className={styles.trailing}>{actions}</div> : null}
      </div>
    </header>
  );
}
