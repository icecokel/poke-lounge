import type { Metadata } from "next";
import Image from "next/image";
import NextLink from "next/link";
import { ArrowDown, ArrowLeft, ArrowRight } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";

import {
  ButtonLink,
  Container,
  Heading,
  MediaFrame,
  Screen,
  Text,
} from "@/components/poke-lounge/ui-kit";

import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { LanguageLinks } from "../../language-links";
import {
  createPokeLoungeMetadata,
  POKE_LOUNGE_SITE_NAME,
  resolveMetadataLocale,
} from "@/lib/seo/page-metadata";

import { guideCapture } from "../guide-capture";
import styles from "./page.module.css";

type Props = { params: Promise<{ locale: Locale }> };

const assetPath = "/assets/poke-lounge/guide/multiplayer";

const sections = [
  { id: "lobby", images: [{ id: "lobby", width: 464, height: 616 }] },
  { id: "starter", images: [{ id: "starter", width: 456, height: 802 }] },
  { id: "explore", images: [{ id: "wild", width: 480, height: 822 }] },
  {
    id: "tournament",
    images: [
      { id: "tournament", width: 444, height: 344 },
      { id: "battle", width: 480, height: 360 },
    ],
  },
  { id: "results", images: [{ id: "results", width: 480, height: 336 }] },
  { id: "controls", images: [{ id: "mobile", width: 390, height: 844 }] },
] as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "MultiplayerGuide" });
  const field = guideCapture("multiplayer", "field", locale);
  // Without its own alternates and Open Graph tags this page inherited the home page's.
  return createPokeLoungeMetadata({
    locale: resolveMetadataLocale(locale),
    page: "multiplayerGuide",
    title: `${t("title")} | ${POKE_LOUNGE_SITE_NAME}`,
    description: t("summary"),
    image: {
      url: field?.src ?? `${assetPath}/field.webp`,
      width: field?.width ?? 480,
      height: field?.height ?? 360,
      type: "image/webp",
      alt: t("images.field"),
    },
  });
}

export default async function MultiplayerGuidePage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("MultiplayerGuide");
  const game = await getTranslations("Game");
  const field = guideCapture("multiplayer", "field", locale);

  return (
    <Screen className={styles.page} padded={false} dotted={false}>
      <header className={styles.header}>
        <Container width="multiplayer" className={styles.headerInner}>
          <Link className={styles.backLink} href="/game">
            <ArrowLeft size={16} aria-hidden="true" />
            {t("back")}
          </Link>
          {/* Reload the root layout so the document language follows the selected locale. */}
          <LanguageLinks
            locale={locale}
            label={game("introLanguages")}
            hrefFor={language => `/${language}/guide/multiplayer`}
            nameFor={language => game(`introLanguage-${language}`)}
          />
        </Container>
      </header>
      <Container width="multiplayer" className={styles.main} asChild>
        <main>
          <div className={styles.hero}>
            <div>
              <Heading level={1}>{t("title")}</Heading>
              <Text>{t("summary")}</Text>
              <div className={styles.actions}>
                <ButtonLink asChild size="large" variant="primary">
                  <Link href="/game/poke-lounge" prefetch={false}>
                    {t("start")} <ArrowRight size={18} aria-hidden="true" />
                  </Link>
                </ButtonLink>
                <a className={styles.textLink} href="#lobby">
                  {t("lobby.title")} <ArrowDown size={16} aria-hidden="true" />
                </a>
              </div>
            </div>
            <MediaFrame className={styles.capture}>
              <Image
                src={field ?? `${assetPath}/field.webp`}
                alt={t("images.field")}
                width={480}
                height={360}
                loading="eager"
                unoptimized
              />
            </MediaFrame>
          </div>
          <div className={styles.sections}>
            {sections.map(section => (
              <section
                className={styles.section}
                id={section.id}
                key={section.id}
                aria-labelledby={`${section.id}-title`}
              >
                <div className={styles.copy}>
                  <Heading level={2} id={`${section.id}-title`}>
                    {t(`${section.id}.title`)}
                  </Heading>
                  <Text>{t(`${section.id}.description`)}</Text>
                  {section.id === "lobby" && (
                    <ul>
                      <li>{t("lobby.participants")}</li>
                      <li>{t("lobby.aiFill")}</li>
                      <li>{t("lobby.exploreTime")}</li>
                    </ul>
                  )}
                </div>
                <div className={styles.media}>
                  {section.images.map(capture => {
                    const localized = guideCapture("multiplayer", capture.id, locale);
                    return (
                      <MediaFrame key={capture.id} className={styles.capture}>
                        <Image
                          src={localized ?? `${assetPath}/${capture.id}.webp`}
                          alt={t(`images.${capture.id}`)}
                          width={localized?.width ?? capture.width}
                          height={localized?.height ?? capture.height}
                          unoptimized
                        />
                      </MediaFrame>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
          <footer className={styles.footer}>
            <ButtonLink asChild size="large">
              <NextLink href={`/${locale}/guide/league`} prefetch={false}>
                {t("league")} <ArrowRight size={16} aria-hidden="true" />
              </NextLink>
            </ButtonLink>
          </footer>
        </main>
      </Container>
    </Screen>
  );
}
