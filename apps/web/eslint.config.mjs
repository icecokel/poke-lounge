/**
 * ESLint Configuration (Flat Config - ESLint 9+)
 *
 * Next.js 프로젝트 ESLint 설정
 * - next/core-web-vitals: Next.js 권장 규칙 + Core Web Vitals 최적화 규칙
 * - next/typescript: TypeScript 관련 규칙
 *
 * @see https://nextjs.org/docs/app/api-reference/config/eslint
 * @see https://eslint.org/docs/latest/use/configure/configuration-files
 */
import { dirname } from "path";
import { fileURLToPath } from "url";
import designsnitch from "designsnitch";
import designSystem from "./designsnitch.config.json" with { type: "json" };
import { designPaths, enforcedPaths } from "./designsnitch-scope.mjs";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// FlatCompat: 기존 eslintrc 스타일 설정을 flat config로 변환
const compat = new FlatCompat({
  baseDirectory: __dirname,
});

function scriptPatterns(paths) {
  return paths
    .filter(path => !path.endsWith(".css"))
    .map(path => {
      const pattern = path.replace("[locale]", "[[]locale[]]");
      return /\.[jt]sx?$/.test(pattern) ? pattern : pattern + "/**/*.{js,jsx,ts,tsx}";
    });
}

function designRules(severity) {
  return {
    "designsnitch/color-use-token": severity,
    "designsnitch/color-unknown": severity,
    "designsnitch/use-ds-component": severity,
    "designsnitch/radius-use-token": severity,
    "designsnitch/radius-unknown": severity,
    "designsnitch/font-size-use-token": severity,
    "designsnitch/font-size-unknown": severity,
  };
}

const eslintConfig = [
  {
    ignores: [
      ".next/**",
      ".next-*/**",
      "node_modules/**",
      "playwright-report/**",
      "storybook-static/**",
      "test-results/**",
      "**/*.d.ts",
    ],
  },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          args: "after-used",
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrors: "all",
          caughtErrorsIgnorePattern: "^_",
          ignoreRestSiblings: true,
        },
      ],
    },
  },
  {
    files: scriptPatterns(designPaths),
    plugins: { designsnitch },
    settings: { designsnitch: { ...designSystem, root: __dirname } },
    rules: designRules("warn"),
  },
  {
    files: scriptPatterns(enforcedPaths),
    rules: designRules("error"),
  },
];

export default eslintConfig;
