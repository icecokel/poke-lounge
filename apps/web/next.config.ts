import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { HTML_LIMITED_BOT_UA_RE } from "next/dist/shared/lib/router/utils/html-bots";
import path from "node:path";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");
const monorepoRoot = path.resolve(process.cwd(), "../..");

export function normalizeConnectSource(value: string | undefined) {
  if (!value) return undefined;

  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

export function toWebSocketConnectSource(value: string | undefined) {
  const origin = normalizeConnectSource(value);
  if (!origin) return undefined;

  const url = new URL(origin);
  url.protocol = url.protocol === "http:" ? "ws:" : "wss:";
  return url.origin;
}

export function createConnectSources(apiUrl: string | undefined) {
  const apiOrigin = normalizeConnectSource(apiUrl);
  return ["'self'", apiOrigin, toWebSocketConnectSource(apiOrigin)].filter(
    function filterItem(source): source is string {
      return Boolean(source);
    },
  );
}

const connectSources = createConnectSources(process.env.NEXT_PUBLIC_API_URL);

// Only directives that cannot block the page's own scripts, styles or media. A full policy with
// script-src needs nonces and room for the proxy's injected beacon; it is a separate change.
const contentSecurityPolicy = [
  `connect-src ${connectSources.join(" ")}`,
  "object-src 'none'",
  "base-uri 'self'",
  // No form posts anywhere: every form submits through fetch in an onSubmit handler.
  "form-action 'self'",
  // Nothing embeds the site; the admin tool's iframe loads the map editor, not this app.
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: `${contentSecurityPolicy};` },
  // Local dev serves plain http; HSTS there would pin localhost to https in the browser.
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]
    : []),
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Fullscreen, autoplay and gamepad stay at the browser default: the game uses them.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
];

const nextConfig: NextConfig = {
  reactStrictMode: false,
  poweredByHeader: false,
  devIndicators: false,
  // This option replaces Next's list. Extend the installed default so other crawlers retain head metadata.
  // Review the installed default list when upgrading Next.
  htmlLimitedBots: new RegExp(
    `${HTML_LIMITED_BOT_UA_RE.source}|kakaotalk-scrap|kakaostory-og-reader`,
    HTML_LIMITED_BOT_UA_RE.flags,
  ),
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  typescript: {
    tsconfigPath: process.env.NEXT_TYPESCRIPT_CONFIG_PATH ?? "tsconfig.json",
  },
  outputFileTracingRoot: monorepoRoot,
  transpilePackages: ["@poke-lounge/battle"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      // No browser or proxy cache may keep these past a deploy: the proxy in front of the site
      // otherwise stretches the default lifetime of public files to hours.
      ...["/sw.js", "/offline.html"].map(source => ({
        source,
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
      })),
    ];
  },
};

export default withNextIntl(nextConfig);
