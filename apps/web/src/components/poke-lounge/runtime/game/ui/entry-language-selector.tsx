import { useRef, useState } from "react";
import { Languages } from "lucide-react";
import { Button, IconButton, Overlay, Stack } from "../../../ui-kit";
import { routing } from "@/i18n/routing";
import type { PokeLoungeCopy, PokeLoungeLocale } from "../../../poke-lounge-copy";

import { saveMultiplayerDisplayName } from "../network/room-entry-screen";
import { saveEntryLanguageDraft, type EntryLanguageProfile } from "./entry-language-state";

const LANGUAGE_NAMES = {
  "ko-KR": "한국어",
  "en-US": "English",
  "ja-JP": "日本語",
} as const;

const LANGUAGE_SWITCHING = {
  "ko-KR": "언어를 변경하는 중...",
  "en-US": "Changing language...",
  "ja-JP": "言語を切り替えています...",
} satisfies Record<PokeLoungeLocale, string>;

export function EntryLanguageSelector({
  copy,
  displayName,
  disabled,
  profile,
  onLanguageSwitch,
}: {
  copy: PokeLoungeCopy;
  displayName: string;
  disabled: boolean;
  profile?: EntryLanguageProfile;
  onLanguageSwitch(): void;
}) {
  const [open, setOpen] = useState(false);
  const [switchingLocale, setSwitchingLocale] = useState<PokeLoungeLocale | null>(null);
  const submitted = useRef(false);
  return (
    <Overlay
      open={open}
      onOpenChange={setOpen}
      title={
        <span aria-live="polite">
          {switchingLocale ? LANGUAGE_SWITCHING[copy.locale] : copy.roomEntry.languageLabel}
        </span>
      }
      aria-busy={Boolean(switchingLocale)}
      closeLabel={copy.settingsClose}
      trigger={
        <IconButton
          bar
          label={copy.roomEntry.languageLabel}
          icon={<Languages size={18} aria-hidden />}
          disabled={disabled || Boolean(switchingLocale)}
          data-room-entry-language-trigger
        />
      }
    >
      <Stack gap={3}>
        {routing.locales.map(locale => (
          <Button
            key={locale}
            full
            selected={(switchingLocale ?? copy.locale) === locale}
            aria-pressed={(switchingLocale ?? copy.locale) === locale}
            lang={locale}
            disabled={disabled || Boolean(switchingLocale)}
            onClick={() => {
              if (disabled || submitted.current) return;
              if (locale === copy.locale) {
                setOpen(false);
                return;
              }
              submitted.current = true;
              saveMultiplayerDisplayName(displayName);
              const url = new URL(window.location.href);
              const segments = url.pathname.split("/");
              segments[1] = locale;
              url.pathname = segments.join("/");
              saveEntryLanguageDraft(url, displayName, profile);
              setSwitchingLocale(locale);
              onLanguageSwitch();
              // Runtime controllers capture their locale at startup, so start a new document.
              requestAnimationFrame(() => window.location.replace(url.href));
            }}
            data-room-entry-language={locale}
          >
            {LANGUAGE_NAMES[locale]}
          </Button>
        ))}
      </Stack>
    </Overlay>
  );
}
