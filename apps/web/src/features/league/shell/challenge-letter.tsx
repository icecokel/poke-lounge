"use client";

import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { PixelButton } from "@/components/poke-lounge/ui/poke-lounge-ui-primitives";
import type { LeagueLocale } from "../contract";
import { leagueText } from "./copy";
import styles from "./league-frame.module.css";

/** Invites a friend to the league: the share sheet on a phone, a copied link elsewhere. */
export function ChallengeLetter({ locale, sender }: { locale: LeagueLocale; sender?: string }) {
  const [message, setMessage] = useState("");
  const lastMessage = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function send() {
    const url = new URL(`/${locale}/league/challenge`, window.location.origin).href;
    const text = leagueText(
      locale,
      `${sender ? `${sender}의 도전장! ` : "도전장! "}포케 라운지 리그에서 챔피언 자리를 두고 겨루자!`,
      `${sender ? `A challenge from ${sender}! ` : "A challenge! "}Race me to become Champion in the Poke Lounge League!`,
      `${sender ? `${sender}からの挑戦状！` : "挑戦状！"}ポケラウンジリーグでチャンピオンの座を競おう！`,
    );
    clearTimeout(timer.current);
    setMessage("");
    // Desktop share sheets rarely list a messenger, so a copied link is the surer way there.
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ text, url });
        return;
      } catch (error) {
        // Closing the share sheet is a choice; anything else still gets a copied link.
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      let copied = leagueText(
        locale,
        "도전장을 복사했어요. 친구에게 붙여넣어 보내세요.",
        "Challenge copied. Paste it to a friend.",
        "挑戦状をコピーしました。友だちに貼り付けて送りましょう。",
      );
      // Screen readers skip a status that repeats the previous one.
      if (copied === lastMessage.current) copied += " ";
      lastMessage.current = copied;
      setMessage(copied);
      timer.current = setTimeout(() => setMessage(""), 5000);
    } catch {
      // The address stays on screen so it can be copied by hand.
      setMessage(url);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="league-challenge-letter">
      <h2 id="league-challenge-letter" className={styles.panelTitle}>
        <span>
          {leagueText(locale, "친구를 리그로 부르자", "Invite a friend", "友だちをリーグに呼ぼう")}
        </span>
        <PixelButton type="button" className={styles.small} onClick={() => void send()}>
          <Send size={14} aria-hidden="true" />
          {leagueText(locale, "도전장 보내기", "Send a challenge", "挑戦状を送る")}
        </PixelButton>
      </h2>
      <p
        role="status"
        className={`${styles.meta} select-text [overflow-wrap:anywhere] empty:sr-only`}
      >
        {message}
      </p>
    </section>
  );
}
