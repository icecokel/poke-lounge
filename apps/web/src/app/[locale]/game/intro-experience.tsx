"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import NextLink from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRight, Gamepad2, Pause, Play, Trophy } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { getPathname, Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";

import { guideCapture } from "../guide/guide-capture";
import { ModeScrollStory } from "./mode-scroll-story";
import styles from "./page.module.css";

function DrawLoading() {
  const t = useTranslations("Game");
  return (
    <div className={styles.drawLoading}>
      <p role="status">{t("introDrawLoading")}</p>
    </div>
  );
}

const RandomDraw = dynamic(() => import("./intro-random-draw"), {
  ssr: false,
  loading: DrawLoading,
});

const leagueRules = [
  ["introLeagueDefenseTitle", "introLeagueDefenseDescription"],
  ["introLeaguePaceTitle", "introLeaguePaceDescription"],
  ["introLeagueRankingTitle", "introLeagueRankingDescription"],
  ["introLeagueGuestTitle", "introLeagueGuestDescription"],
] as const;

const multiplayerRules = [
  ["introMultiInviteTitle", "introMultiInviteDescription"],
  ["introMultiAiTitle", "introMultiAiDescription"],
  ["introMultiRoundsTitle", "introMultiRoundsDescription"],
  ["introMultiStarterTitle", "introMultiStarterDescription"],
] as const;

type Mode = "league" | "multiplayer";

function StartLink({ mode }: { mode: Mode }) {
  const t = useTranslations("Game");
  const locale = useLocale();

  return mode === "league" ? (
    <Button asChild className={styles.cta} data-mode="league">
      <NextLink href={`/${locale}/league`} prefetch={false}>
        <Trophy aria-hidden="true" />
        {t("introPlayLeague")}
      </NextLink>
    </Button>
  ) : (
    <Button asChild className={styles.cta} data-mode="multiplayer">
      <Link href="/game/poke-lounge" prefetch={false}>
        <Gamepad2 aria-hidden="true" />
        {t("introPlayTogether")}
      </Link>
    </Button>
  );
}

function Languages({ footer = false }: { footer?: boolean }) {
  const t = useTranslations("Game");
  const locale = useLocale();
  return (
    <nav
      className={styles.languages}
      aria-label={t(footer ? "introFooterLanguages" : "introLanguages")}
    >
      {routing.locales.map(language => (
        <a
          key={language}
          href={getPathname({ href: "/game", locale: language })}
          hrefLang={language}
          aria-current={locale === language ? "page" : undefined}
        >
          {t(`introLanguage-${language}`)}
        </a>
      ))}
    </nav>
  );
}

function Brand() {
  const t = useTranslations("Game");
  return (
    <Link href="/game" className={styles.brand}>
      <span className={styles.brandMark} aria-hidden="true" />
      {t("introBrand")}
    </Link>
  );
}

function ModeDetails({ mode }: { mode: Mode }) {
  const t = useTranslations("Game");
  const locale = useLocale();
  const league = mode === "league";
  const rules = league ? leagueRules : multiplayerRules;

  return (
    <div className={styles.modeDetails} data-mode={mode}>
      <div className={styles.shell}>
        <div className={styles.actions}>
          <StartLink mode={mode} />
          <NextLink className={styles.guideLink} href={`/${locale}/guide/${mode}`}>
            {t(league ? "introModesLeagueLink" : "introModesMultiplayerLink")}{" "}
            <ArrowRight size={18} aria-hidden="true" />
          </NextLink>
        </div>
        <details>
          <summary>{t(league ? "introStoryDetails" : "introMultiRules")}</summary>
          <dl>
            {rules.map(([heading, description]) => (
              <div key={heading}>
                <dt>{t(heading)}</dt>
                <dd>{t(description)}</dd>
              </div>
            ))}
          </dl>
          {league && <p>{t("introLeaguePartyNote")}</p>}
        </details>
      </div>
    </div>
  );
}

function MultiplayerSection({ motionPaused }: { motionPaused: boolean }) {
  const t = useTranslations("Game");

  return (
    <section
      id="intro-multiplayer"
      aria-labelledby="multiplayer-title"
      className={styles.multiplayer}
      tabIndex={-1}
    >
      <div className={styles.duelIntro}>
        <div className={styles.matchup} aria-hidden="true">
          <div className={styles.contender}>
            <span className={styles.ownPokemon} />
            <span>{t("introMultiYourTeam")}</span>
          </div>
          <strong className={styles.versus}>VS</strong>
          <div className={styles.contender}>
            <span className={styles.rivalPokemon} />
            <span>{t("introMultiFriendTeam")}</span>
          </div>
        </div>
        <div className={styles.shell}>
          <h2 id="multiplayer-title">{t("introMultiHeadline")}</h2>
          <p>{t("introMultiSummary")}</p>
          <div className={styles.actions}>
            <StartLink mode="multiplayer" />
            <a className={styles.guideLink} href="#intro-multiplayer-journey">
              {t("introMultiplayerRoute")} <ArrowDown size={16} aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
      <ModeScrollStory mode="multiplayer" motionPaused={motionPaused} />
      <ModeDetails mode="multiplayer" />
      <div className={styles.extras}>
        <div className={styles.shell}>
          <PartnerPreview />
          <GameplayVideo motionPaused={motionPaused} />
        </div>
      </div>
    </section>
  );
}

function useNearby() {
  const ref = useRef<HTMLElement>(null);
  const [nearby, setNearby] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setNearby(true);
          observer.disconnect();
        }
      },
      { rootMargin: "400px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, nearby };
}

function PartnerPreview() {
  const t = useTranslations("Game");
  const { ref, nearby } = useNearby();
  return (
    <section ref={ref} className={styles.drawSection}>
      <div className={styles.drawIntro}>
        <h3>{t("introDrawTitle")}</h3>
        <p>{t("introDrawDescription")}</p>
        <div className={styles.levelNote}>
          <span>{t("introKnownLevel")}</span>
          <strong>{t("introMysteryLevel")}</strong>
        </div>
        <p className={styles.mysteryNote}>{t("introMysteryRule")}</p>
      </div>
      {nearby ? <RandomDraw /> : <DrawLoading />}
    </section>
  );
}

function GameplayVideo({ motionPaused }: { motionPaused: boolean }) {
  const t = useTranslations("Game");
  const locale = useLocale();
  const videoPath =
    locale === "en-US"
      ? new URL("./media/gameplay-en.mp4", import.meta.url).pathname
      : locale === "ja-JP"
        ? new URL("./media/gameplay-ja.mp4", import.meta.url).pathname
        : "/assets/poke-lounge/video/gameplay.mp4";
  const poster =
    guideCapture("multiplayer", "starter", locale)?.src ??
    "/assets/poke-lounge/video/gameplay-poster.jpg";
  const video = useRef<HTMLVideoElement>(null);
  const film = useNearby();
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (motionPaused) video.current?.pause();
  }, [motionPaused]);

  const showVideoError = () => {
    setPlaying(false);
    setError(true);
  };

  const toggleVideo = () => {
    const player = video.current;
    if (!player) return;

    setError(false);
    if (player.error) player.load();
    if (!player.paused) player.pause();
    else
      void player.play().catch((reason: unknown) => {
        if (!(reason instanceof DOMException && reason.name === "AbortError")) showVideoError();
      });
  };

  return (
    <section className={styles.videoSection}>
      <div className={styles.videoCopy}>
        <h3>{t("introVideoTitle")}</h3>
        <p>{t("introVideoDescription")}</p>
        <button
          type="button"
          className={styles.textLink}
          onClick={toggleVideo}
          aria-controls="intro-video"
        >
          {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
          {t(playing ? "introPauseVideo" : "introWatch")}
        </button>
        {error && (
          <p role="alert">
            {t("introVideoError")} <a href={videoPath}>{t("introVideoFallback")}</a>
          </p>
        )}
      </div>
      <figure ref={film.ref} className={styles.film}>
        <video
          ref={video}
          id="intro-video"
          src={videoPath}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={showVideoError}
          width={480}
          height={824}
          controls
          playsInline
          muted
          preload="none"
          poster={film.nearby ? poster : undefined}
          aria-label={t("introVideoLabel")}
        >
          <a href={videoPath}>{t("introVideoFallback")}</a>
        </video>
        <figcaption>{t("introVideoCaption")}</figcaption>
      </figure>
    </section>
  );
}

export function IntroExperience() {
  const t = useTranslations("Game");
  const locale = useLocale();
  const [motionOff, setMotionOff] = useState(false);
  const [systemReduced, setSystemReduced] = useState(true);
  const paused = motionOff || systemReduced;

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncPreference = () => setSystemReduced(preference.matches);
    syncPreference();
    try {
      setMotionOff(localStorage.getItem("poke-lounge-intro-motion-disabled") === "true");
    } catch {
      /* The toggle still works when browser storage is unavailable. */
    }
    preference.addEventListener("change", syncPreference);
    return () => preference.removeEventListener("change", syncPreference);
  }, []);

  const toggleMotion = () => {
    const next = !motionOff;
    setMotionOff(next);
    try {
      localStorage.setItem("poke-lounge-intro-motion-disabled", String(next));
    } catch {
      /* Keep the current preference for this page even without storage. */
    }
  };

  return (
    <div className={styles.page} lang={locale} data-motion={paused ? "paused" : "playing"}>
      <NextLink href="#intro-main" className={styles.skipLink}>
        {t("introSkipToContent")}
      </NextLink>
      <header className={styles.header}>
        <div className={`${styles.shell} ${styles.headerInner}`}>
          <Brand />
          <div className={styles.headerTools}>
            <Languages />
            <Button
              type="button"
              variant="ghost"
              className={styles.motionButton}
              role="switch"
              aria-checked={!paused}
              disabled={systemReduced}
              onClick={toggleMotion}
              aria-describedby={systemReduced ? "intro-motion-system" : undefined}
            >
              <span>{t("introMotionLabel")}</span>
              <span className={styles.motionState} aria-hidden="true">
                {t(paused ? "introMotionOff" : "introMotionOn")}
              </span>
              <span className={styles.toggleTrack} aria-hidden="true" />
            </Button>
          </div>
        </div>
        {systemReduced && (
          <span id="intro-motion-system" className={styles.srOnly}>
            {t("introSystemMotion")}
          </span>
        )}
      </header>
      <main id="intro-main" tabIndex={-1}>
        <section className={styles.hero}>
          <Image
            src="/assets/poke-lounge/intro/autumn-village.webp"
            alt={t("introHeroAlt")}
            fill
            priority
            fetchPriority="high"
            sizes="(max-width: 480px) 100vw, 480px"
            className={styles.heroImage}
          />
          <div className={styles.travellers} aria-hidden="true">
            <span className={styles.trainer} />
            <span className={styles.partner} />
          </div>
          <div className={styles.shell}>
            <div className={styles.dialogue}>
              <div className={styles.leagueLabel}>
                <Trophy size={18} aria-hidden="true" />
                {t("introLeagueLabel")}
              </div>
              <h1>{t("introTitle")}</h1>
              <p>{t("introDescription")}</p>
              <div className={styles.actions}>
                <StartLink mode="league" />
                <span className={styles.guestHint}>{t("introGuestHint")}</span>
              </div>
            </div>
            <nav className={styles.heroNav} aria-label={t("introModesTitle")}>
              <a href="#intro-league">
                <ArrowDown size={20} aria-hidden="true" />
                {t("introStoryTitle")}
              </a>
              <a href="#intro-multiplayer">
                {t("introModesMultiplayerTitle")} <ArrowRight size={16} aria-hidden="true" />
              </a>
            </nav>
          </div>
        </section>
        <ModeScrollStory mode="league" motionPaused={paused} />
        <ModeDetails mode="league" />
        <MultiplayerSection motionPaused={paused} />
        <section className={styles.finalCta}>
          <h2>{t("introFinalTitle")}</h2>
          <div className={styles.actions}>
            <StartLink mode="league" />
            <StartLink mode="multiplayer" />
          </div>
        </section>
      </main>
      <footer className={styles.footer}>
        <div className={styles.shell}>
          <Brand />
          <p>{t("introFanNotice")}</p>
          <Languages footer />
        </div>
      </footer>
    </div>
  );
}
