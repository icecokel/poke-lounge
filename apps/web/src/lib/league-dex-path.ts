export function leagueDexPath(locale: string): string {
  return `/${locale}/league?view=dex`;
}

export function isLeagueDexEntry(search: string): boolean {
  return new URLSearchParams(search).get("view") === "dex";
}
