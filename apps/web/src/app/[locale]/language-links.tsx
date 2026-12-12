import { routing, type Locale } from "@/i18n/routing";

export function LanguageLinks({
  locale,
  label,
  hrefFor,
  nameFor,
}: {
  locale: string;
  label: string;
  hrefFor: (language: Locale) => string;
  nameFor: (language: Locale) => string;
}) {
  return (
    <nav className="flex items-center" aria-label={label}>
      {routing.locales.map(language => (
        <a
          key={language}
          href={hrefFor(language)}
          hrefLang={language}
          className="grid min-h-11 min-w-11 place-items-center border-b-2 border-transparent text-xs hover:text-gold aria-[current=page]:border-gold aria-[current=page]:text-gold"
          aria-current={locale === language ? "page" : undefined}
        >
          {nameFor(language)}
        </a>
      ))}
    </nav>
  );
}
