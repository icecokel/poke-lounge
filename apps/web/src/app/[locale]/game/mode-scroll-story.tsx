"use client";

import Image from "next/image";
import { BookOpen, Crown, Footprints, Sprout, Swords, Trophy, Users } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, type CSSProperties } from "react";

import { guideCapture } from "../guide/guide-capture";
import styles from "./mode-scroll-story.module.css";

const stories = {
  league: {
    id: "intro-league",
    heading: "introLeagueRoute",
    copy: "introStory",
    media: "LeagueGuide.media",
    transitions: [
      [0, 0],
      [11, 23],
      [33, 45],
      [55, 67],
      [77, 89],
    ],
    scenes: [
      { name: "Starter", capture: "starter", width: 456, height: 460, icon: Sprout },
      { name: "Growth", capture: "badge", width: 480, height: 417, icon: Footprints },
      { name: "Dex", capture: "dex", width: 448, height: 480, icon: BookOpen },
      { name: "Battle", capture: "battle", width: 862, height: 687, icon: Swords },
      { name: "Champion", capture: "ranking", width: 422, height: 498, icon: Crown },
    ],
  },
  multiplayer: {
    id: "intro-multiplayer-journey",
    heading: "introMultiplayerRoute",
    copy: "introMultiStory",
    media: "MultiplayerGuide.images",
    transitions: [
      [0, 0],
      [15, 30],
      [43, 58],
      [72, 87],
    ],
    scenes: [
      { name: "Invite", capture: "lobby", width: 464, height: 616, icon: Users },
      { name: "Train", capture: "field", width: 480, height: 360, icon: Footprints },
      { name: "Match", capture: "battle", width: 480, height: 360, icon: Swords },
      { name: "Results", capture: "results", width: 480, height: 336, icon: Trophy },
    ],
  },
} as const;

export function ModeScrollStory({
  mode,
  motionPaused,
}: {
  mode: keyof typeof stories;
  motionPaused: boolean;
}) {
  const { id, heading, copy, media: mediaNamespace, scenes, transitions } = stories[mode];
  const headingId = `${id}-route`;
  const t = useTranslations("Game");
  const media = useTranslations(mediaNamespace);
  const locale = useLocale();
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const track = trackRef.current;
    const stage = stageRef.current;
    if (
      !track ||
      !stage ||
      motionPaused ||
      (CSS.supports("animation-timeline: view()") &&
        CSS.supports("animation-range: contain 10% contain 20%"))
    )
      return;

    // Older mobile browsers scrub the same CSS keyframes using a paused animation.
    let frame = 0;
    const update = () => {
      frame = 0;
      const range = track.offsetHeight - stage.offsetHeight;
      if (range <= 0) return;
      const top = parseFloat(getComputedStyle(stage).top);
      const progress = ((top - track.getBoundingClientRect().top) / range) * 100;
      transitions.forEach(([start, end], index) => {
        if (index === 0) return;
        const phase = Math.max(0, Math.min(1, (progress - start) / (end - start)));
        (stage.children[index] as HTMLElement).style.setProperty("--scrub-delay", `-${phase}s`);
      });
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        window.addEventListener("scroll", schedule, { passive: true });
        schedule();
      } else {
        window.removeEventListener("scroll", schedule);
      }
    });
    observer.observe(track);
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
    };
  }, [motionPaused, transitions]);

  return (
    <section
      id={id}
      data-mode={mode}
      aria-labelledby={headingId}
      tabIndex={-1}
      className={styles.story}
    >
      <div className={styles.heading}>
        <h2 id={headingId}>{t(heading)}</h2>
      </div>
      <div className={styles.track} ref={trackRef}>
        <ol className={styles.stage} ref={stageRef} role="list">
          {scenes.map(({ name, capture, width, height }, index) => {
            const image = guideCapture(mode, capture, locale);
            const [start, end] = transitions[index];
            return (
              <li
                className={styles.scene}
                data-scene={name}
                key={name}
                style={{ "--from": `${start}%`, "--to": `${end}%` } as CSSProperties}
              >
                <div className={styles.spread}>
                  <div className={styles.route} aria-hidden="true">
                    <span className={styles.counter}>
                      {String(index + 1).padStart(2, "0")} /{" "}
                      {String(scenes.length).padStart(2, "0")}
                    </span>
                    <div className={styles.stops}>
                      {scenes.map(({ name: stop, icon: Icon }, i) => (
                        <span
                          key={stop}
                          data-status={i === index ? "active" : i < index ? "done" : "next"}
                        >
                          <Icon size={16} />
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className={styles.screen}>
                    <Image
                      className={styles.capture}
                      src={image ?? `/assets/poke-lounge/guide/${mode}/${capture}.webp`}
                      width={image?.width ?? width}
                      height={image?.height ?? height}
                      alt={media(capture)}
                      unoptimized
                    />
                  </div>
                  <div className={styles.copy}>
                    <h3>{t(`${copy}${name}Title`)}</h3>
                    <p>{t(`${copy}${name}Body`)}</p>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
