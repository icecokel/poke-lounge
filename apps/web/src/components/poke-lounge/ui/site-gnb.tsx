import { ChevronLeft, ChevronRight } from "lucide-react";
import type { HTMLAttributes, ReactNode, Ref } from "react";
import { cn } from "@/lib/utils";
import type { PokeLoungeLocale } from "../poke-lounge-copy";
import { getSiteGnbCopy } from "./site-gnb-copy";
import styles from "./site-gnb.module.css";

/** One step up, never browser history. Omit on the first screen to show the logo instead. */
export type SiteGnbBack =
  | { href: string; onClick?: never; disabled?: never }
  | { onClick(): void; href?: never; disabled?: boolean };

/** Class for icon buttons placed in the bar's trailing slot (reload, language, menu, volume). */
export const SITE_GNB_ICON_BUTTON = styles.icon;

/**
 * Site-wide top bar: back (or logo) on the left, then "parent › current".
 * `paper` sits on light menu panels; `night` blends into dark game screens.
 */
export function SiteGnb({
  locale,
  tone = "paper",
  back,
  parent,
  current,
  heading,
  detail,
  className,
  children,
  ...props
}: Omit<HTMLAttributes<HTMLElement>, "children"> & {
  locale: PokeLoungeLocale;
  tone?: "paper" | "night";
  back?: SiteGnbBack;
  parent?: string;
  current?: ReactNode;
  /** Render the current location as the screen's h1 (for screens whose title it replaces). */
  heading?: { id?: string; ref?: Ref<HTMLHeadingElement> };
  /** A quieter second line under the location, e.g. a game HUD summary. */
  detail?: ReactNode;
  children?: ReactNode;
}) {
  const text = getSiteGnbCopy(locale);
  const Current = heading ? "h1" : "span";
  return (
    <header
      {...props}
      className={cn(styles.bar, tone === "night" ? styles.night : styles.paper, className)}
      data-site-gnb={tone}
    >
      {back ? (
        back.href ? (
          <a className={styles.icon} href={back.href} aria-label={text.back} title={text.back}>
            <ChevronLeft size={22} strokeWidth={3} aria-hidden="true" />
          </a>
        ) : (
          <button
            type="button"
            className={styles.icon}
            disabled={back.disabled}
            onClick={back.onClick}
            aria-label={text.back}
            title={text.back}
            data-site-gnb-back="true"
          >
            <ChevronLeft size={22} strokeWidth={3} aria-hidden="true" />
          </button>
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
                <ChevronRight className={styles.separator} size={14} strokeWidth={3} aria-hidden />
              </>
            ) : null}
            <Current
              ref={heading?.ref}
              id={heading?.id}
              tabIndex={heading ? -1 : undefined}
              className={styles.current}
              aria-current="page"
            >
              {current}
            </Current>
          </nav>
        ) : null}
        {detail ? <div className={styles.detail}>{detail}</div> : null}
      </div>
      {children ? <div className={styles.trailing}>{children}</div> : null}
    </header>
  );
}
