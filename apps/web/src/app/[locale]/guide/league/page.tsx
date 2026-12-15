import type { Metadata } from "next";
import Image from "next/image";
import NextLink from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import {
  ButtonLink,
  Container,
  Heading,
  MediaFrame,
  Screen,
  Text,
  Split,
} from "@/components/poke-lounge/ui-kit";

import { Link } from "@/i18n/navigation";
import { leagueDexPath } from "@/features/league/entry-link/dex";
import { LanguageLinks } from "../../language-links";
import {
  createPokeLoungeMetadata,
  POKE_LOUNGE_SITE_NAME,
  resolveMetadataLocale,
} from "@/lib/seo/page-metadata";
import { guideCapture } from "../guide-capture";
import styles from "./page.module.css";

const guidePath = "/guide/league";
const assetRoot = "/assets/poke-lounge/guide/league";
const screenshots = {
  reception: [450, 269],
  starter: [456, 460],
  growth: [480, 360],
  dex: [448, 480],
  badge: [480, 417],
  entry: [862, 544],
  battle: [862, 687],
  ranking: [422, 498],
} as const;
const steps = ["starter", "growth", "badge", "entry", "battle"] as const;
const rules = ["level", "items", "recovery"] as const;

type ScreenshotName = keyof typeof screenshots;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const locale = resolveMetadataLocale((await params).locale);
  const t = await getTranslations({ locale, namespace: "LeagueGuide" });
  const title = `${t("title")} | ${POKE_LOUNGE_SITE_NAME}`;
  const description = t.markup("summary", { phrase: chunks => chunks });
  const battle = guideCapture("league", "battle", locale);

  // The shared helper also sets og:locale and its alternates, which this page used to omit.
  return createPokeLoungeMetadata({
    locale,
    page: "leagueGuide",
    title,
    description,
    image: {
      url: battle?.src ?? `${assetRoot}/card.webp`,
      width: battle?.width ?? 860,
      height: battle?.height ?? 645,
      type: "image/webp",
      alt: t("media.battle"),
    },
  });
}

function Screenshot({
  name,
  alt,
  locale,
  priority,
}: {
  name: ScreenshotName;
  alt: string;
  locale: string;
  priority?: boolean;
}) {
  const [width, height] = screenshots[name];
  const capture = guideCapture("league", name, locale);

  return (
    <MediaFrame className={styles.capture}>
      <Image
        src={capture ?? `${assetRoot}/${name}.webp`}
        alt={alt}
        width={capture?.width ?? width}
        height={capture?.height ?? height}
        priority={priority}
        unoptimized
      />
    </MediaFrame>
  );
}

export default async function LeagueGuidePage() {
  const [t, game, locale] = await Promise.all([
    getTranslations("LeagueGuide"),
    getTranslations("Game"),
    getLocale(),
  ]);
  const phrase = (chunks: React.ReactNode) => <span className={styles.keepPhrase}>{chunks}</span>;

  return (
    <Screen className={styles.page} padded={false} dotted={false}>
      <a className={styles.skipLink} href="#league-guide">
        {game("introSkipToContent")}
      </a>
      <header className={styles.header}>
        <Container width="guide" className={`${styles.shell} ${styles.headerInner}`}>
          <Link href="/game" className={styles.brand}>
            <span className={styles.brandMark} aria-hidden="true" />
            {game("introBrand")}
          </Link>
          <LanguageLinks
            locale={locale}
            label={game("introLanguages")}
            hrefFor={language => `/${language}${guidePath}`}
            nameFor={language => game(`introLanguage-${language}`)}
          />
        </Container>
      </header>

      <main id="league-guide" tabIndex={-1}>
        <section className={styles.hero} aria-labelledby="league-title">
          <Container width="guide" className={`${styles.shell} ${styles.heroInner}`}>
            <Split
              ratio="1:1"
              gap={5}
              className={styles.split}
              main={
                <div className={styles.heroCopy}>
                  <Heading level={1} id="league-title">
                    {t("title")}
                  </Heading>
                  <Text>{t.rich("summary", { phrase })}</Text>
                  <ButtonLink asChild size="large" variant="primary">
                    <NextLink href={`/${locale}/league`} prefetch={false}>
                      {t("play")} <ArrowRight aria-hidden="true" />
                    </NextLink>
                  </ButtonLink>
                </div>
              }
              aside={
                <Screenshot locale={locale} name="reception" alt={t("media.reception")} priority />
              }
            />
          </Container>
        </section>

        <section className={`${styles.shell} ${styles.section}`} aria-labelledby="league-route">
          <Heading level={2} id="league-route">
            {t("route")}
          </Heading>
          <ol className={styles.steps}>
            {steps.map((step, index) => (
              <li key={step} className={styles.step}>
                <Split
                  ratio="1:1"
                  gap={5}
                  className={styles.split}
                  main={
                    <div className={styles.stepCopy}>
                      <span className={styles.stepNumber} aria-hidden="true">
                        {index + 1}
                      </span>
                      <Heading level={3}>{t(`${step}Title`)}</Heading>
                      <Text>{t(`${step}Body`)}</Text>
                    </div>
                  }
                  aside={<Screenshot locale={locale} name={step} alt={t(`media.${step}`)} />}
                />
              </li>
            ))}
          </ol>
        </section>

        <section className={styles.rules} aria-labelledby="league-rules">
          <div className={`${styles.shell} ${styles.section}`}>
            <Heading level={2} id="league-rules">
              {t("rulesTitle")}
            </Heading>
            <dl className={styles.rulesList}>
              {rules.map(rule => (
                <div key={rule}>
                  <dt>{t(`${rule}Title`)}</dt>
                  <dd>{t(`${rule}Body`)}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <div className={`${styles.shell} ${styles.section}`}>
          <section className={styles.detail} aria-labelledby="league-dex">
            <Split
              ratio="1:1"
              gap={5}
              className={styles.split}
              main={
                <div className={styles.detailCopy}>
                  <Heading level={2} id="league-dex">
                    {t("dexTitle")}
                  </Heading>
                  <Text>{t("dexBody")}</Text>
                  <ButtonLink asChild>
                    <NextLink href={leagueDexPath(locale)} prefetch={false}>
                      {game("introOpenDex")} <ArrowRight aria-hidden="true" />
                    </NextLink>
                  </ButtonLink>
                </div>
              }
              aside={<Screenshot locale={locale} name="dex" alt={t("media.dex")} />}
            />
          </section>
          <section className={styles.detail} aria-labelledby="league-rank">
            <Split
              ratio="1:1"
              gap={5}
              className={styles.split}
              main={
                <div className={styles.detailCopy}>
                  <Heading level={2} id="league-rank">
                    {t("rankingTitle")}
                  </Heading>
                  <Text>{t.rich("rankingBody", { phrase })}</Text>
                  <Text>{t("defenseBody")}</Text>
                  <Text>{t("npcBody")}</Text>
                </div>
              }
              aside={<Screenshot locale={locale} name="ranking" alt={t("media.ranking")} />}
            />
          </section>
        </div>

        <section className={styles.season} aria-labelledby="league-season">
          <div className={`${styles.shell} ${styles.section}`}>
            <Heading level={2} id="league-season">
              {t("seasonTitle")}
            </Heading>
            <Text>{t("seasonBody")}</Text>
            <Text>{t("officialBody")}</Text>
          </div>
        </section>
      </main>
      <footer className={`${styles.shell} ${styles.footer}`}>
        <Link href="/game">
          <ArrowLeft size={16} aria-hidden="true" /> {t("intro")}
        </Link>
        <NextLink href={`/${locale}/guide/multiplayer`} prefetch={false}>
          {t("multiplayer")} <ArrowRight size={16} aria-hidden="true" />
        </NextLink>
      </footer>
    </Screen>
  );
}
