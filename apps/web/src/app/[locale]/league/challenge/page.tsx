import type { Metadata } from "next";
import { leagueText } from "@/features/league/shell/copy";
import { createPokeLoungeMetadata, resolveMetadataLocale } from "@/lib/seo/page-metadata";
import { GAME_VIEWPORT } from "@/lib/viewport/game-viewport";

// The league itself, under an address whose link preview is a challenge letter.
export { default } from "../page";

export const viewport = GAME_VIEWPORT;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = resolveMetadataLocale((await params).locale);
  return {
    ...createPokeLoungeMetadata({
      locale,
      page: "leagueChallenge",
      title: leagueText(
        locale,
        "도전장이 도착했다! | 포케 라운지 리그",
        "You've been challenged! | Poke Lounge League",
        "挑戦状が届いた！ | ポケラウンジリーグ",
      ),
      description: leagueText(
        locale,
        "파트너를 키워 배지를 모으고, 사천왕과 챔피언에게 도전하자.",
        "Raise your partner, collect badges, and take on the Elite Four and the Champion.",
        "パートナーを育ててバッジを集め、四天王とチャンピオンに挑戦しよう。",
      ),
    }),
    robots: { index: false },
  };
}
