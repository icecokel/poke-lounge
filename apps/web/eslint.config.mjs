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
import { designPaths } from "./designsnitch-scope.mjs";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// FlatCompat: 기존 eslintrc 스타일 설정을 flat config로 변환
const compat = new FlatCompat({
  baseDirectory: __dirname,
});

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
    files: designPaths
      .filter(path => !path.endsWith(".css"))
      .map(path => {
        const pattern = path.replace("[locale]", "[[]locale[]]");
        return path.endsWith(".tsx") ? pattern : pattern + "/**/*.{js,jsx,ts,tsx}";
      }),
    plugins: { designsnitch },
    settings: { designsnitch: { ...designSystem, root: __dirname } },
    rules: {
      "designsnitch/color-use-token": "warn",
      "designsnitch/color-unknown": "warn",
      "designsnitch/use-ds-component": "warn",
      "designsnitch/radius-use-token": "warn",
      "designsnitch/radius-unknown": "warn",
      "designsnitch/font-size-use-token": "warn",
      "designsnitch/font-size-unknown": "warn",
    },
  },
];

export default eslintConfig;
