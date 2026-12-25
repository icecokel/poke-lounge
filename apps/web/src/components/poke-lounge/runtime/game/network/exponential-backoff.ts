export function exponentialBackoffDelayMs(baseMs: number, attempt: number, maxMs: number): number {
  return Math.min(baseMs * 2 ** attempt, maxMs);
}
