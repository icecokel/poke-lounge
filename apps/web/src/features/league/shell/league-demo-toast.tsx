import { PixelButton, PixelPanel } from "@/components/poke-lounge/ui/poke-lounge-ui-primitives";
import styles from "./league-frame.module.css";
import type { LeagueLocale } from "../contract";
import { getLeagueCopy } from "./copy";

export function LeagueDemoToast({ locale, onClose }: { locale: LeagueLocale; onClose(): void }) {
  const text = getLeagueCopy(locale);
  return (
    <PixelPanel role="status" data-league-demo-toast="true" className={styles.demoToast}>
      <p className="min-w-0 flex-1">{text.demo}</p>
      <PixelButton
        type="button"
        className={styles.demoClose}
        aria-label={text.demoClose}
        onClick={onClose}
      >
        ×
      </PixelButton>
    </PixelPanel>
  );
}
