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
  // Serve only the artwork and type used by the catalog.
  staticDirs: [
    { from: "../../web/public/fonts/galmuri", to: "/fonts" },
    { from: "../../web/public/assets/pokemon/front", to: "/sprites" },
    { from: "../../web/public/assets/poke-lounge/league/badges", to: "/badges" },
    { from: "../../web/public/assets/poke-lounge/intro", to: "/landscape" },
  ],
} satisfies StorybookConfig;
