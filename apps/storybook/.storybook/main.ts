import { fileURLToPath } from "node:url";
import { mergeConfig } from "vite";
import tailwindcss from "@tailwindcss/postcss";
import type { StorybookConfig } from "@storybook/react-vite";

export default {
  framework: "@storybook/react-vite",
  stories: ["../stories/**/*.stories.tsx"],
  core: { disableTelemetry: true },
  features: {
    sidebarOnboardingChecklist: false,
    menuOnboardingChecklist: false,
    interactions: false,
  },
  viteFinal(config) {
    const web = fileURLToPath(new URL("../../web/", import.meta.url));
    return mergeConfig(config, {
      // Next의 jsx: preserve 설정을 웹 소스에도 적용하면 브라우저에 JSX가 남는다.
      oxc: { jsx: { runtime: "automatic" } },
      resolve: {
        alias: { "@ui-kit": web + "src/components/poke-lounge/ui-kit" },
        dedupe: ["react", "react-dom"],
      },
      css: { postcss: { plugins: [tailwindcss({ base: web })] } },
    });
  },
  staticDirs: [
    { from: "../../web/public/assets/poke-lounge/league/trainer-card/faces", to: "/faces" },
    { from: "../../web/public/fonts/galmuri", to: "/fonts/galmuri" },
    { from: "../../web/public/assets/pokemon/front", to: "/sprites" },
    { from: "../../web/public/assets/poke-lounge/league/badges", to: "/badges" },
    { from: "../../web/public/assets/poke-lounge/intro", to: "/landscape" },
  ],
} satisfies StorybookConfig;
