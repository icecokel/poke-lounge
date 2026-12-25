import type { Metadata } from "next";
import { routing, type Locale } from "../../i18n/routing";

export const POKE_LOUNGE_SITE_ORIGIN = "https://poke-lounge.icecoke.kr";
export const POKE_LOUNGE_SITE_NAME = "Poke Lounge";
export type MetadataPage =
  "root" | "intro" | "game" | "league" | "leagueChallenge" | "leagueGuide" | "multiplayerGuide";
const pagePaths = {
  intro: "/intro",
  game: "",
  league: "/league",
  leagueChallenge: "/league/challenge",
  leagueGuide: "/guide/league",
  multiplayerGuide: "/guide/multiplayer",
} as const;
const openGraphLocales = { "ko-KR": "ko_KR", "en-US": "en_US", "ja-JP": "ja_JP" } satisfies Record<
  Locale,
  string
>;

export function resolveMetadataLocale(locale: string): Locale {
  return routing.locales.find(candidate => candidate === locale) ?? routing.defaultLocale;
}

/** Canonical paths are derived from routes, never from request hosts or room/invite queries. */
export function createPokeLoungeMetadata({
  locale,
  page,
  title = POKE_LOUNGE_SITE_NAME,
  description,
  image = {
    url: "/og-image.png",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: POKE_LOUNGE_SITE_NAME,
  },
}: {
  locale: Locale;
  page: MetadataPage;
  title?: string;
  description: string;
  image?: { url: string; width: number; height: number; type: string; alt: string };
}) {
  const localizedPath = (candidate: Locale) =>
    `/${candidate}${page === "root" ? "" : pagePaths[page]}`;
  const pathname = localizedPath(locale);
  // Each segment returns the full nested OG/Twitter objects; Next replaces, rather than deep-merges, them.
  return {
    metadataBase: new URL(POKE_LOUNGE_SITE_ORIGIN),
    title,
    description,
    alternates: {
      canonical: pathname,
      languages: {
        ...Object.fromEntries(
          routing.locales.map(candidate => [candidate, localizedPath(candidate)]),
        ),
        "x-default": localizedPath(routing.defaultLocale),
      },
    },
    openGraph: {
      title,
      description,
      siteName: POKE_LOUNGE_SITE_NAME,
      type: "website",
      url: pathname,
      locale: openGraphLocales[locale],
      alternateLocale: routing.locales
        .filter(candidate => candidate !== locale)
        .map(candidate => openGraphLocales[candidate]),
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [{ url: image.url, alt: image.alt }],
    },
  } satisfies Metadata;
}
