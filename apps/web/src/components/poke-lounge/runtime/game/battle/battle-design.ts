import type { BattleAssetManifestEntry } from "./battle-types";

export const BATTLE_BACKGROUND_ASSET_KEY = "battle-background-candidate";
export const EVOLUTION_BACKGROUND_ASSET_KEY = "evolution-background";
export const BATTLE_WINDOW_FRAME_ASSET_KEY = "battle-window-frame-candidate";

export const ROM_BATTLE_DESIGN_ASSETS = {
  pokeball: {
    key: "rom-pokeball",
    path: "/assets/pokemon/battle/balls/pokeball.png",
    role: "battle-ball",
    sourceArchivePath: "a/0/1/8",
    candidate: false,
    notes: [
      "Korean HeartGold item 4: NCGR 8, NCLR 9; transparent margin trimmed without resampling.",
    ],
  },
  ultraBall: {
    key: "rom-ultra-ball",
    path: "/assets/pokemon/battle/balls/ultraBall.png",
    role: "battle-ball",
    sourceArchivePath: "a/0/1/8",
    candidate: false,
    notes: [
      "Korean HeartGold item 2: NCGR 4, NCLR 5; transparent margin trimmed without resampling.",
    ],
  },
  substituteFront: {
    key: "rom-substitute-front",
    path: "/assets/pokemon/battle/substitute/front.png",
    role: "battle-substitute",
    sourceArchivePath: "a/1/1/4",
    candidate: false,
    notes: ["Korean HeartGold Substitute doll: NCGR 257, NCLR 258."],
  },
  substituteBack: {
    key: "rom-substitute-back",
    path: "/assets/pokemon/battle/substitute/back.png",
    role: "battle-substitute",
    sourceArchivePath: "a/1/1/4",
    candidate: false,
    notes: ["Korean HeartGold Substitute doll: NCGR 256, NCLR 258."],
  },
  background: {
    key: BATTLE_BACKGROUND_ASSET_KEY,
    path: "/assets/poke-lounge/screens/pbr_b_plist_gra.narc/screen_0010_gfx_0022_pal_0023.png",
    role: "battle-background",
    sourceArchivePath: "pbr/b_plist_gra.narc",
    candidate: true,
    notes: ["Selected battle screen candidate from ROM extraction screen 0010."],
  },
  evolutionBackground: {
    key: EVOLUTION_BACKGROUND_ASSET_KEY,
    path: "/assets/pokemon/battle/evolution-background.png",
    role: "evolution-background",
    sourceArchivePath: "a/1/1/5",
    candidate: false,
    notes: [
      "Exact Korean HeartGold evolution background from NCGR member 0, NSCR member 1, and NCLR member 8.",
    ],
  },
  windowFrame: {
    key: BATTLE_WINDOW_FRAME_ASSET_KEY,
    path: "/assets/poke-lounge/dump/pbr_winframe.narc/file_0000_pal_0024.png",
    role: "battle-window-frame-candidate",
    sourceArchivePath: "pbr/winframe.narc",
    candidate: true,
    notes: ["Candidate window frame tile from ROM extraction."],
  },
} as const satisfies Record<string, BattleAssetManifestEntry>;

export const ROM_BATTLE_PRELOAD_ASSETS = Object.values(ROM_BATTLE_DESIGN_ASSETS).map(
  function mapItem({ key, path }) {
    return [key, path] as const;
  },
);
