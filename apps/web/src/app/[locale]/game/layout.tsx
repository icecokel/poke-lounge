import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { createPokeLoungeMetadata, resolveMetadataLocale } from "@/lib/seo/page-metadata";
import { guideCapture } from "../guide/guide-capture";

type Props = {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = resolveMetadataLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "Game" });
  const battle = guideCapture("league", "battle", locale);
  return createPokeLoungeMetadata({
    locale,
    page: "intro",
    title: `${t("introTitle")} | ${t("introLeagueLabel")}`,
    description: t("introDescription"),
    image: {
      url: battle?.src ?? "/assets/poke-lounge/guide/league/card.webp",
      width: battle?.width ?? 860,
      height: battle?.height ?? 645,
      type: "image/webp",
      alt: t("introLeagueBattleAlt"),
    },
  });
}

export default function GameIntroLayout({ children }: Props) {
  return children;
}
