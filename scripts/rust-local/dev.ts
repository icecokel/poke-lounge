import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createServer } from "node:net";

const root = resolve(__dirname, "../..");
const out = resolve(root, "output/rust-local");
const envPath = resolve(out, "local.env");
const leagueTest = process.argv.includes("--league-test");
const league = leagueTest || process.argv.includes("--league");
mkdirSync(out, { recursive: true });
if (!existsSync(envPath)) {
  writeFileSync(
    envPath,
    `RUST_LOCAL_DB_PASSWORD=${randomBytes(24).toString("hex")}\nBATTLE_WORKER_TOKEN=${randomBytes(32).toString("hex")}\n`,
    { mode: 0o600, flag: "wx" },
  );
}
const config: Record<string, string> = {};
for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
  if (!line.trim() || line.startsWith("#")) continue;
  const match =
    /^(RUST_LOCAL_DB_PASSWORD|BATTLE_WORKER_TOKEN|LEAGUE_JUDGE_TOKEN)=([a-f0-9]{32,128})$/.exec(
      line,
    );
  if (!match) throw new Error("Invalid private local.env; expected generated hexadecimal values");
  config[match[1]!] = match[2]!;
}
if (!config.RUST_LOCAL_DB_PASSWORD || !config.BATTLE_WORKER_TOKEN)
  throw new Error("Incomplete local secrets");
if (league && !config.LEAGUE_JUDGE_TOKEN) {
  config.LEAGUE_JUDGE_TOKEN = randomBytes(32).toString("hex");
  appendFileSync(envPath, `\nLEAGUE_JUDGE_TOKEN=${config.LEAGUE_JUDGE_TOKEN}\n`);
}
// Optional overrides so two checkouts can run their own stacks side by side.
function readPort(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error(`${name} must be a port between 1024 and 65535`);
  return port;
}
// localhost puts the API on the page's site so the Discord login session cookie is sent.
// Local test mode only accepts a 127.0.0.1 API, so it is unavailable with localhost.
const apiHost = process.env.RUST_LOCAL_API_HOST || (leagueTest ? "localhost" : "127.0.0.1");
if (apiHost !== "localhost" && apiHost !== "127.0.0.1")
  throw new Error("RUST_LOCAL_API_HOST must be localhost or 127.0.0.1");
if (leagueTest && apiHost !== "localhost")
  throw new Error(
    "리그 테스트 로그인은 localhost 쿠키를 씁니다. RUST_LOCAL_API_HOST=localhost로 실행하세요.",
  );
if (process.env.DISCORD_REDIRECT_URI) {
  try {
    if (new URL(process.env.DISCORD_REDIRECT_URI).hostname !== apiHost)
      console.warn(
        "DISCORD_REDIRECT_URI host differs from RUST_LOCAL_API_HOST; Discord login requires the same host for its state cookie.",
      );
  } catch {
    console.warn("Invalid DISCORD_REDIRECT_URI; the API will disable Discord login.");
  }
}
const project =
  process.env.RUST_LOCAL_PROJECT ||
  (leagueTest ? "poke-lounge-rust-local-ltest" : "poke-lounge-rust-local");
if (!/^[a-z0-9][a-z0-9_-]*$/.test(project))
  throw new Error("RUST_LOCAL_PROJECT must be a lowercase docker compose project name");
if (leagueTest !== project.endsWith("-ltest"))
  throw new Error("RUST_LOCAL_PROJECT must end in -ltest exactly when --league-test is used");
const ports = {
  web: readPort("RUST_LOCAL_WEB_PORT", 3300),
  api: readPort("RUST_LOCAL_API_PORT", 3011),
  db: readPort("RUST_LOCAL_DB_PORT", 35432),
  redis: readPort("RUST_LOCAL_REDIS_PORT", 36379),
};
// Local default: the current KST week starts on Monday at midnight.
const localSeasonStart = new Date(Date.now() + 9 * 60 * 60 * 1000);
localSeasonStart.setUTCHours(0, 0, 0, 0);
localSeasonStart.setUTCDate(
  localSeasonStart.getUTCDate() - ((localSeasonStart.getUTCDay() + 6) % 7),
);
const env: NodeJS.ProcessEnv = {
  ...process.env,
  ...config,
  RUST_LOCAL_WEB_PORT: String(ports.web),
  RUST_LOCAL_API_PORT: String(ports.api),
  RUST_LOCAL_DB_PORT: String(ports.db),
  RUST_LOCAL_REDIS_PORT: String(ports.redis),
  ...(league
    ? {
        LEAGUE_ENABLED: "true",
        LEAGUE_JUDGE_URL: "http://league-judge:3031",
        LEAGUE_DB_MAX_CONNECTIONS: process.env.LEAGUE_DB_MAX_CONNECTIONS || "2",
        LEAGUE_SETTLE_GRACE_HOURS: process.env.LEAGUE_SETTLE_GRACE_HOURS || "6",
        LEAGUE_SEASON1_STARTS_AT:
          process.env.LEAGUE_SEASON1_STARTS_AT ||
          new Date(localSeasonStart.getTime() - 9 * 60 * 60 * 1000).toISOString(),
        LEAGUE_SEASON1_STARTERS: process.env.LEAGUE_SEASON1_STARTERS || "152,155,158",
        LEAGUE_SEASON1_STARTER_LEVEL: process.env.LEAGUE_SEASON1_STARTER_LEVEL || "10",
      }
    : { LEAGUE_ENABLED: "false" }),
};
delete env.NEXT_PUBLIC_LEAGUE_TEST_MODE;
if (leagueTest) {
  env.LEAGUE_TEST_MODE = "true";
  env.LEAGUE_TEST_LOGIN_TOKEN = randomBytes(32).toString("hex");
} else {
  for (const key of Object.keys(env)) {
    if (key.startsWith("LEAGUE_TEST_")) delete env[key];
  }
}
let child: ChildProcess | null = null;
let stopping = false;
const compose = ["compose", "-p", project, "--env-file", envPath, "-f", "compose.rust-local.yaml"];
if (league) compose.push("--profile", "league");

async function run(command: string, args: string[], extra: NodeJS.ProcessEnv = {}): Promise<void> {
  if (stopping) throw new Error("Stopped");
  await new Promise<void>((done, fail) => {
    const spawned = spawn(command, args, {
      cwd: root,
      env: { ...env, ...extra },
      stdio: "inherit",
      detached: process.platform !== "win32",
    });
    child = spawned;
    spawned.once("error", fail);
    spawned.once("exit", (code, signal) => {
      if (child === spawned) child = null;
      if (code === 0 || stopping) done();
      else fail(new Error(`${command} failed (${code ?? signal})`));
    });
  });
}
async function requireFreeWebPort(): Promise<void> {
  await new Promise<void>((done, fail) => {
    const server = createServer();
    server.once("error", () =>
      fail(
        new Error(
          `Port ${ports.web} is already in use; stop that frontend or set RUST_LOCAL_WEB_PORT`,
        ),
      ),
    );
    server.listen(ports.web, "127.0.0.1", () =>
      server.close(error => (error ? fail(error) : done())),
    );
  });
}
function stop(): void {
  stopping = true;
  const pid = child?.pid;
  if (!pid) return;
  try {
    if (process.platform === "win32") child?.kill("SIGTERM");
    else process.kill(-pid, "SIGTERM");
  } catch {
    /* The child may have exited between signal delivery and cleanup. */
  }
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

async function main(): Promise<void> {
  if (process.argv.includes("--stop")) {
    await run("docker", [
      ...compose,
      "stop",
      "api-rust",
      "battle-worker",
      "postgres",
      "redis",
      ...(league ? ["league-judge"] : []),
    ]);
    return;
  }
  await requireFreeWebPort();
  await run("pnpm", ["build:poke-lounge-battle"]);
  await run("pnpm", ["--filter", "@poke-lounge/battle-worker", "build"]);
  if (league) await run("pnpm", ["--filter", "@poke-lounge/league-judge", "build"]);
  // The db package is a build-time schema/ROM import tool, not a running server.
  await run("pnpm", ["--filter", "@poke-lounge/db", "build"]);
  await run("docker", [
    "run",
    "--rm",
    "-v",
    `${root}:/workspace`,
    "-w",
    "/workspace",
    "-e",
    "CARGO_HOME=/workspace/output/rust-local/cargo",
    "-e",
    "CARGO_BUILD_JOBS=4",
    "rust:1.98.1-bookworm",
    "cargo",
    "build",
    "--workspace",
    "--release",
    "--locked",
  ]);
  await run("docker", [...compose, "up", "-d", "--wait", "postgres", "redis"]);
  const database = {
    DB_HOST: "127.0.0.1",
    DB_PORT: String(ports.db),
    DB_USERNAME: "poke_rust_local",
    DB_PASSWORD: config.RUST_LOCAL_DB_PASSWORD,
    DB_DATABASE: "poke_rust_local",
    DB_SYNCHRONIZE: "false",
  };
  await run("pnpm", ["--filter", "@poke-lounge/db", "migration:run"], database);
  await run("pnpm", ["--filter", "@poke-lounge/db", "rom-data:import"], database);
  // Recreate only the two owned game services so rebuilt bind-mounted binaries are loaded.
  await run("docker", [
    ...compose,
    "up",
    "-d",
    "--wait",
    "--force-recreate",
    "api-rust",
    "battle-worker",
    ...(league ? ["league-judge"] : []),
  ]);
  console.log(`Rust local game: http://localhost:${ports.web}/ko-KR (compose project ${project})`);
  console.log("Local Rust development uses isolated containers and does not touch production.");
  if (leagueTest) {
    const starter = env.LEAGUE_TEST_STARTER_LEVEL?.trim()
      ? Number(env.LEAGUE_TEST_STARTER_LEVEL)
      : "-";
    const badges = Number(env.LEAGUE_TEST_BADGES_REQUIRED?.trim() || "8");
    const cooldown = Number(env.LEAGUE_TEST_ENTRY_COOLDOWN_MINUTES?.trim() || "480");
    const drop = Number(env.LEAGUE_TEST_OPPONENT_LEVEL_DROP?.trim() || "0");
    const accounts = Number(env.LEAGUE_TEST_ACCOUNTS?.trim() || "4");
    console.log(
      `League test mode: +test.s${starter}.b${badges}.d${drop} (accounts ${accounts}, entry cooldown ${cooldown} min) — http://localhost:${ports.web}/ko-KR/league`,
    );
  }
  const nextEnvPath = resolve(root, "apps/web/next-env.d.ts");
  const originalNextEnv = readFileSync(nextEnvPath, "utf8");
  try {
    await run(
      "pnpm",
      [
        "--filter",
        "@poke-lounge/web",
        "exec",
        "next",
        "dev",
        "--hostname",
        "localhost",
        "--port",
        String(ports.web),
      ],
      {
        NEXT_PUBLIC_API_URL: `http://${apiHost}:${ports.api}`,
        LOCAL_TEST_AUTH_TOKEN: randomBytes(32).toString("hex"),
        NEXT_DIST_DIR: ".next-rust-local",
        NEXT_TYPESCRIPT_CONFIG_PATH: "tsconfig.rust-local.json",
        NEXT_TELEMETRY_DISABLED: "1",
        ...(leagueTest ? { NEXT_PUBLIC_LEAGUE_TEST_MODE: "1" } : {}),
      },
    );
  } finally {
    // Restore only Next-generated route-reference changes, not concurrent user edits.
    const current = readFileSync(nextEnvPath, "utf8");
    const withoutRoute = (text: string) =>
      text
        .split(/\r?\n/)
        .filter(
          line =>
            !(
              line.startsWith('/// <reference path="./.next') &&
              line.endsWith('/types/routes.d.ts" />')
            ),
        )
        .join("\n");
    if (withoutRoute(current) === withoutRoute(originalNextEnv))
      writeFileSync(nextEnvPath, originalNextEnv);
    else console.warn("next-env.d.ts contains external edits; preserved without overwriting.");
  }
  console.log(
    `Frontend stopped. Local containers/data remain; use pnpm dev:rust:stop${leagueTest ? " -- --league-test" : ""} to stop them without deleting volumes.`,
  );
}
void main().catch(error => {
  console.error(error instanceof Error ? error.message : "Rust local startup failed");
  process.exitCode = stopping ? 0 : 1;
});
