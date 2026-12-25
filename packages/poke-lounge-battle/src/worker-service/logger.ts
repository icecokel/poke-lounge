// 서버 전용: 계산 워커 두 개(battle-worker, league-judge)만 쓴다. 웹과 전투 코드에서 가져오지 않는다.

export type ServiceLogger = (
  level: "info" | "warn" | "error",
  event: string,
  fields: Record<string, unknown>,
) => void;

export function releaseSha(): string {
  const release = process.env.RELEASE_SHA ?? "";
  return /^[a-f0-9]{40}$/i.test(release) ? release : "local";
}

/** One structured line per event; `level` lets log tooling filter like the Rust API's levels. */
export function createLogger(release: string): ServiceLogger {
  return (level, event, fields) => {
    const line =
      JSON.stringify({ level, event, timestamp: new Date().toISOString(), release, ...fields }) +
      "\n";
    (level === "info" ? process.stdout : process.stderr).write(line);
  };
}
