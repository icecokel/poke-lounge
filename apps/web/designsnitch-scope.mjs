// 일반 화면과 전투·필드에서 공유하는 파일은 실제 이관을 마친 뒤에만 추가한다.
export const migratedPaths = [
  "src/components/poke-lounge/runtime/game/ui/entry-language-selector.tsx",
  "src/components/poke-lounge/runtime/game/ui/poke-lounge-runtime-screen.tsx",
  "src/components/poke-lounge/runtime/game/ui/room-code-copy-button.tsx",
  "src/components/poke-lounge/runtime/game/ui/room-controls-guide.tsx",
  "src/components/poke-lounge/runtime/game/ui/room-game-guide.tsx",
  "src/components/poke-lounge/runtime/game/ui/room-invitation-screen.tsx",
  "src/components/poke-lounge/runtime/game/ui/room-lobby-view.tsx",
  "src/components/poke-lounge/runtime/game/ui/room-resume-panel.tsx",
  "src/components/poke-lounge/runtime/game/ui/starter-selection-panel.tsx",
  "src/components/poke-lounge/runtime/game/ui/trainer-name-entry.tsx",
  "src/components/poke-lounge/runtime/game/ui/room-entry-layout.module.css",
  "src/components/poke-lounge/runtime/game/ui/room-lobby-layout.module.css",
  "src/components/poke-lounge/runtime/game/ui/starter-selection-layout.module.css",
  "src/components/poke-lounge/runtime/game/ui/trainer-name-entry.module.css",
  "src/components/poke-lounge/runtime/game/ui/room-game-guide.module.css",
  "src/components/poke-lounge/ui/site-gnb.tsx",
  "src/components/poke-lounge/ui/site-gnb.module.css",
  "src/app/[locale]/game/intro-experience.tsx",
  "src/app/[locale]/game/intro-random-draw.tsx",
  "src/app/[locale]/game/page.module.css",
  "src/app/[locale]/game/poke-lounge/page.tsx",
  "src/app/[locale]/guide/league/page.module.css",
  "src/app/[locale]/guide/league/page.tsx",
  "src/app/[locale]/guide/multiplayer/page.module.css",
  "src/app/[locale]/guide/multiplayer/page.tsx",
  "src/app/[locale]/language-links.tsx",
  "src/app/[locale]/league/page.tsx",
  "src/components/poke-lounge/ui/discord-account-button.tsx",
  "src/features/league/attempt/attempt-flow.tsx",
  "src/features/league/attempt/entry-screen.tsx",
  "src/features/league/attempt/final-result.tsx",
  "src/features/league/attempt/match-result.tsx",
  "src/features/league/dex/dex-detail.tsx",
  "src/features/league/dex/dex-entry.tsx",
  "src/features/league/dex/dex-screen.tsx",
  "src/features/league/dex/dex.module.css",
  "src/features/league/growth/growth-session.ts",
  "src/features/league/growth/initial-save.ts",
  "src/features/league/growth/league-growth-screen.tsx",
  "src/features/league/growth/nickname-form.tsx",
  "src/features/league/growth/save-conflict-panel.tsx",
  "src/features/league/guest/guest-login-panel.tsx",
  "src/features/league/guest/guest-resume-code.tsx",
  "src/features/league/records/party-card.module.css",
  "src/features/league/records/party-card.tsx",
  "src/features/league/records/records-screen.tsx",
  "src/features/league/shell/challenge-letter.tsx",
  "src/features/league/shell/league-account-screen.tsx",
  "src/features/league/shell/league-app.tsx",
  "src/features/league/shell/league-frame.module.css",
  "src/features/league/shell/league-guide.module.css",
  "src/features/league/shell/league-guide.tsx",
  "src/features/league/shell/league-home.tsx",
  "src/features/league/shell/league-loading.tsx",
  "src/features/league/test-mode/login-panel.tsx",
  "src/components/bug-report.tsx",
  "src/components/poke-lounge/ui/page-reload-button.tsx",
  "src/components/poke-lounge/poke-lounge-game-overlays.tsx",
  "src/components/poke-lounge/runtime/game/world/tournament-result-panel.tsx",
  "src/components/poke-lounge/mobile/mobile-settings-screen.tsx",
];

// 키트에 추가되는 소스도 같은 기준으로 검사한다.
const kitPath = "src/components/poke-lounge/ui-kit";
export const enforcedPaths = [...migratedPaths, kitPath];

export function isEnforcedFile(file) {
  return (
    migratedPaths.includes(file) ||
    (file.startsWith(kitPath + "/") && /\.(?:[jt]sx?|css)$/.test(file))
  );
}

// 전투·필드·지도·스프라이트를 빼고 일반 UI만 CLI와 ESLint에서 함께 검사한다.
export const designPaths = [
  ...enforcedPaths,
  "src/components/poke-lounge/ui/hydration-conflict-dialog.tsx",
  "src/app/[locale]/guide/guide-capture.ts",
  "src/features/league/attempt/entry-key.ts",
  "src/features/league/records/copy.ts",
  "src/features/league/records/role.ts",
  "src/components/poke-lounge/runtime/game/ui/starter-selection-screen.tsx",
  "src/features/league/shell/league-app-loader.tsx",
  "src/features/league/growth/starter-select.tsx",
];
