import { DialogueBox } from "@/components/poke-lounge/ui-kit";
import Image from "next/image";
import type { ReactNode } from "react";
import type { LeagueLocale } from "../contract";
import { leagueText } from "./copy";
import styles from "./league-frame.module.css";
import entry from "./league-guide.module.css";

export function LeagueGuideScene({ locale }: { locale: LeagueLocale }) {
  const label = leagueText(locale, "라운지 안내원", "Lounge guide", "ラウンジ案内人");
  return (
    <div className={`${entry.scene} ${styles.scene}`}>
      <div className={entry.horizon} aria-hidden="true" />
      <div className={styles.portrait}>
        <Image
          src="/assets/poke-lounge/lounge-guide.webp"
          alt={label}
          width={256}
          height={256}
          priority
          fetchPriority="high"
          unoptimized
          className={entry.guide}
        />
      </div>
      <span className={entry.guideLabel}>{label}</span>
    </div>
  );
}

/** The dialogue changes while the front desk scene stays mounted. */
export function LeagueGuide({ lead, line }: { lead?: ReactNode; line: ReactNode }) {
  return (
    <DialogueBox
      className={styles.dialogue}
      lead={lead}
      speaker={line}
      level={2}
      indicator={<span className={entry.advance}>▼</span>}
    />
  );
}
