"use client";

import { forwardRef, memo, useEffect, useRef, useSyncExternalStore, type RefCallback } from "react";
import type { PokeLoungeCopy } from "../../../poke-lounge-copy";
import {
  getAiActivityLabel,
  isChampionshipFinished,
} from "@/features/poke-lounge/presentation/world/ai-activity-view";
import { BATTLE_INTRO_TIMING, createBattleIntroStripes } from "../battle/battle-intro";
import { localizeTrainerName } from "../i18n/runtime-game-localization";
import { RoundStartController } from "../round/round-start-controller";
import type { GameStateStore } from "../state/game-state-store";
import {
  FIELD_ACTOR_TIE,
  FIELD_LAYER_DEPTH,
  fieldActorDepth,
  fieldCanopyDepth,
} from "./field-layers";
import { FIELD_MAP } from "./field-map";
import { pixelToTile } from "./tile-steps";
import type { PokeLoungeRuntimeAssets } from "../assets/poke-lounge-runtime-assets";
import {
  CANOPY_FADED_OPACITY,
  isInFrontOfCanopy,
  loadCanopyPixels,
  overlapsCanopy,
  readImagePixels,
} from "./world-tree-canopy";
import type { WorldFrameStore } from "./world-frame-store";
import grassEffect from "../../../../../../public/assets/poke-lounge/world/original-rice/step.json";
import {
  getWorldTileSourcePosition,
  type WorldMapLayerModel,
  type WorldMapModel,
  type WorldMapNpcModel,
  type WorldMapTile,
  type WorldPlayerAtlasModel,
} from "./world-map-model";
import { WorldUiLayer } from "./world-ui";
import type { WorldUiStore } from "./world-ui-store";
import {
  getWorldGrassSource,
  WORLD_GRASS_STEP_ASSET,
  WORLD_GRASS_TILES_ASSET,
} from "./world-tile-motion";
import styles from "./world-screen.module.css";

export function WorldScreen({
  atlas,
  assets,
  competitiveRoundsEnabled,
  onPreparationReady,
  frameStore,
  gameStateStore,
  model,
  copy,
  onResultLobby,
  onResultNewGame,
  uiStore,
}: {
  atlas: WorldPlayerAtlasModel;
  assets: PokeLoungeRuntimeAssets;
  competitiveRoundsEnabled: boolean;
  /** @deprecated The desktop rank/score HUD was removed; this prop is ignored. */
  showRankScoreHud?: boolean;
  onPreparationReady?: (roundIndex: number) => Promise<void>;
  frameStore: WorldFrameStore;
  gameStateStore: GameStateStore;
  model: WorldMapModel;
  copy: PokeLoungeCopy;
  /** @deprecated The world screen has a single layout; this prop is ignored. */
  desktop?: boolean;
  onResultLobby(): void;
  onResultNewGame(): void;
  uiStore: WorldUiStore;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const canopyRefs = useRef(new Map<number, HTMLDivElement>());
  const localPlayerRef = useRef<HTMLDivElement>(null);
  const remotePlayerRefs = useRef(new Map<string, HTMLDivElement>());
  const localGrassStepRef = useRef<HTMLDivElement>(null);
  const remoteGrassStepRefs = useRef(new Map<string, HTMLDivElement>());
  const transitionRef = useRef<HTMLDivElement>(null);
  const transitionStripeRefs = useRef(new Map<number, HTMLDivElement>());
  const transitionStartedAtRef = useRef<number | null>(null);
  useSyncExternalStore(
    frameStore.subscribe,
    frameStore.getActorsRevision,
    frameStore.getActorsRevision,
  );
  const remotePlayers = frameStore.read().remotePlayers;
  const completed = useSyncExternalStore(
    gameStateStore.subscribe,
    () => isChampionshipFinished(gameStateStore.getState()),
    () => isChampionshipFinished(gameStateStore.getState()),
  );

  const previousResultOpen = useSyncExternalStore(
    uiStore.subscribe,
    () => uiStore.getSnapshot().previousRoundResult !== null,
    () => false,
  );

  useEffect(
    function runEffect() {
      const player = readImagePixels(assets.playerAtlas.image);
      const crowns: (ImageData | null)[] = model.canopies.map(() => null);
      let disposed = false;
      model.canopies.forEach((tree, index) => {
        void loadCanopyPixels(tree.imageUrl).then(pixels => {
          if (!disposed) crowns[index] = pixels;
        });
      });
      let animationFrame = 0;
      const renderFrame = (now: number) => {
        const viewport = viewportRef.current;
        const stage = stageRef.current;
        const map = mapRef.current;
        const localPlayer = localPlayerRef.current;
        const frame = frameStore.read();
        if (viewport && stage && map && localPlayer) {
          const scale = Math.min(
            viewport.clientWidth / frame.camera.width,
            viewport.clientHeight / frame.camera.height,
          );
          stage.style.width = `${frame.camera.width}px`;
          stage.style.height = `${frame.camera.height}px`;
          stage.style.transform = `scale(${scale})`;
          map.style.transform = `translate3d(${-frame.camera.x}px, ${-frame.camera.y}px, 0)`;
          const sprite = updatePlayerStyle(
            localPlayer,
            frame.localPlayer,
            atlas,
            FIELD_ACTOR_TIE.localPlayer,
          );
          model.canopies.forEach((tree, index) => {
            const crown = canopyRefs.current.get(index);
            if (!crown || !sprite) return;
            const occluded =
              !isInFrontOfCanopy(frame.localPlayer, tree) &&
              overlapsCanopy(tree, crowns[index] ?? null, player, frame.localPlayer, sprite);
            const opacity = occluded ? String(CANOPY_FADED_OPACITY) : "1";
            if (crown.style.opacity !== opacity) crown.style.opacity = opacity;
          });
          updateGrassStepStyle(localGrassStepRef.current, frame.localPlayer, model);
          const labels = [];
          for (const remote of frame.remotePlayers) {
            const label = remotePlayerRefs.current.get(remote.sessionId)?.firstElementChild;
            if (!(label instanceof HTMLElement)) continue;
            const width = label.offsetWidth;
            const bottom = remote.y - FIELD_MAP.player.displaySize.height / 2 + 2;
            labels.push({
              label,
              left: remote.x - width / 2,
              right: remote.x + width / 2,
              bottom,
              top: bottom - label.offsetHeight,
            });
          }
          placeRemotePlayerLabels(labels);
          for (const remote of frame.remotePlayers) {
            const node = remotePlayerRefs.current.get(remote.sessionId);
            if (node) updatePlayerStyle(node, remote, atlas, FIELD_ACTOR_TIE.remotePlayer);
            updateGrassStepStyle(remoteGrassStepRefs.current.get(remote.sessionId), remote, model);
          }
        }
        renderBattleTransition(
          now,
          frame.battleIntroPlaying,
          transitionRef.current,
          transitionStripeRefs.current,
          transitionStartedAtRef,
        );
        animationFrame = requestAnimationFrame(renderFrame);
      };
      animationFrame = requestAnimationFrame(renderFrame);
      return function callback() {
        disposed = true;
        return cancelAnimationFrame(animationFrame);
      };
    },
    [assets, atlas, frameStore, model],
  );

  return (
    <div
      className="pointer-events-none absolute inset-0 z-30 overflow-hidden bg-[var(--rom-screen-background)] [image-rendering:pixelated]"
      data-poke-lounge-world-screen="true"
    >
      <WorldViewport ref={viewportRef} aria-hidden="true">
        <div ref={stageRef} className="absolute inset-0 origin-top-left">
          <WorldMap ref={mapRef} model={model}>
            <WorldTileLayer
              model={model}
              layer={model.layers[0]}
              depth={FIELD_LAYER_DEPTH.ground}
            />
            <WorldTileLayer
              model={model}
              layer={model.layers[3]}
              depth={FIELD_LAYER_DEPTH.groundDecor}
            />
            <WorldTileLayer
              model={model}
              layer={model.layers[1]}
              depth={FIELD_LAYER_DEPTH.structures}
            />
            <TallGrassBaseLayer model={model} />
            <WorldActorLayer>
              {model.npcs.map(function mapItem(npc) {
                return <NpcActor key={npc.name} npc={npc} />;
              })}
              <LocalPlayerActor ref={localPlayerRef} />
              {remotePlayers.map(function mapItem(player) {
                return (
                  <RemotePlayerActor
                    key={player.sessionId}
                    ref={registerMapRef(remotePlayerRefs.current, player.sessionId)}
                    displayName={
                      player.controller === "ai"
                        ? `${localizeTrainerName(player.displayName, copy.locale)} · ${getAiActivityLabel(player.activity, completed, copy)}`
                        : localizeTrainerName(player.displayName, copy.locale)
                    }
                  />
                );
              })}
              {model.canopies.map((tree, index) => (
                <div
                  key={`${tree.x},${tree.y}`}
                  ref={element => {
                    if (element) canopyRefs.current.set(index, element);
                    else canopyRefs.current.delete(index);
                  }}
                  className={styles.treeCanopy}
                  style={{
                    zIndex: fieldCanopyDepth(tree.rootY),
                    left: tree.x,
                    top: tree.y,
                    width: tree.width,
                    height: tree.height,
                    backgroundImage: `url(${tree.imageUrl})`,
                  }}
                />
              ))}
            </WorldActorLayer>
            <TallGrassForegroundLayer model={model} />
            <div
              className="absolute inset-auto size-full"
              style={{ zIndex: FIELD_LAYER_DEPTH.grassStep }}
            >
              <GrassStepEffect ref={localGrassStepRef} />
              {remotePlayers.map(function mapItem(player) {
                return (
                  <GrassStepEffect
                    key={player.sessionId}
                    ref={registerMapRef(remoteGrassStepRefs.current, player.sessionId)}
                  />
                );
              })}
            </div>
            <WorldTileLayer
              model={model}
              layer={model.layers[2]}
              depth={FIELD_LAYER_DEPTH.overhead}
            />
          </WorldMap>
          <WorldEffectLayer>
            <WorldBattleTransition
              ref={transitionRef}
              viewport={frameStore.read().camera}
              registerStripe={function handleEvent(index, node) {
                if (node) transitionStripeRefs.current.set(index, node);
                else transitionStripeRefs.current.delete(index);
              }}
            />
          </WorldEffectLayer>
        </div>
      </WorldViewport>
      {competitiveRoundsEnabled ? (
        <RoundStartController
          copy={copy}
          gameStateStore={gameStateStore}
          frameStore={frameStore}
          onPreparationReady={onPreparationReady}
          covered={previousResultOpen}
        />
      ) : null}
      <WorldUiLayer
        copy={copy}
        gameStateStore={gameStateStore}
        onResultLobby={onResultLobby}
        onResultNewGame={onResultNewGame}
        uiStore={uiStore}
      />
    </div>
  );
}

export const WorldViewport = forwardRef<
  HTMLDivElement,
  { children: React.ReactNode; "aria-hidden"?: "true" }
>(function WorldViewport({ children, ...props }, ref) {
  return (
    <div ref={ref} className="absolute inset-0 overflow-hidden" {...props}>
      {children}
    </div>
  );
});

export const WorldMap = forwardRef<
  HTMLDivElement,
  { children: React.ReactNode; model: WorldMapModel }
>(function WorldMap({ children, model }, ref) {
  return (
    <div
      ref={ref}
      className="absolute inset-auto [will-change:transform]"
      style={{ width: model.widthInPixels, height: model.heightInPixels }}
    >
      {children}
    </div>
  );
});

// The map is static: the camera moves the parent with a transform, so a layer only needs to
// reconcile its (≈1,500 in total) tile elements again when the map model itself changes.
export const WorldTileLayer = memo(function WorldTileLayer({
  depth,
  layer,
  model,
}: {
  depth: number;
  layer: WorldMapLayerModel | undefined;
  model: WorldMapModel;
}) {
  if (!layer) return null;
  return (
    <div
      className="absolute inset-auto size-full"
      data-world-layer={layer.name}
      style={{ zIndex: depth }}
    >
      {layer.tiles.map(function mapItem(tile) {
        return <WorldTile key={tile.key} model={model} tile={tile} />;
      })}
    </div>
  );
});

export function TallGrassBaseLayer({ model }: { model: WorldMapModel }) {
  return (
    <WorldGrassLayer
      depth={FIELD_LAYER_DEPTH.grassBase}
      model={model}
      name="Tall Grass"
      tiles={model.tallGrassBase}
    />
  );
}

export function TallGrassForegroundLayer({ model }: { model: WorldMapModel }) {
  return (
    <WorldGrassLayer
      depth={FIELD_LAYER_DEPTH.grassForeground}
      model={model}
      name="Tall Grass Foreground"
      tiles={model.tallGrassForeground}
    />
  );
}

const WorldGrassLayer = memo(function WorldGrassLayer({
  depth,
  model,
  name,
  tiles,
}: {
  depth: number;
  model: WorldMapModel;
  name: string;
  tiles: WorldMapTile[];
}) {
  return (
    <div
      className="absolute inset-auto size-full"
      data-world-layer={name}
      style={{ zIndex: depth }}
    >
      {tiles.map(function mapItem(tile) {
        return <WorldTile key={tile.key} model={model} tile={tile} />;
      })}
    </div>
  );
});

function WorldTile({ model, tile }: { model: WorldMapModel; tile: WorldMapTile }) {
  const grass = getWorldGrassSource(tile, model.tallGrassCoordinates);
  const source = grass ?? getWorldTileSourcePosition(model, tile.gid);
  return (
    <span
      className="absolute block bg-no-repeat [image-rendering:pixelated]"
      style={{
        backgroundImage: `url(${grass ? WORLD_GRASS_TILES_ASSET.path : model.tileset.imageUrl})`,
        backgroundPosition: `${-source.x}px ${-source.y}px`,
        // Cover fractional camera seams with the atlas's extruded edge.
        height: model.tileHeight + 1,
        left: tile.x * model.tileWidth,
        top: tile.y * model.tileHeight,
        width: model.tileWidth + 1,
      }}
    />
  );
}

const grassEffectLastTick = grassEffect.frameKeys[grassEffect.frameKeys.length - 1];
const grassEffectDuration = (grassEffectLastTick / grassEffect.tickRate) * 1000;
const grassEffectKeyframes = grassEffect.frameKeys.map((tick, index) => ({
  backgroundPositionX: `${-index * grassEffect.projectSize[0]}px`,
  easing: "steps(1, end)",
  offset: tick / grassEffectLastTick,
}));

const GrassStepEffect = forwardRef<HTMLDivElement>(function GrassStepEffect(_, ref) {
  return (
    <div
      ref={ref}
      className={styles.grassStep}
      style={{
        backgroundImage: `url(${WORLD_GRASS_STEP_ASSET.path})`,
        backgroundSize: `${grassEffect.projectSize[0] * grassEffect.frameKeys.length}px ${grassEffect.projectSize[1]}px`,
        backgroundPosition: `${-(grassEffect.frameKeys.length - 1) * grassEffect.projectSize[0]}px 0`,
        width: grassEffect.projectSize[0],
        height: grassEffect.projectSize[1],
        clipPath: `inset(${grassEffect.foregroundTop}px 0 0)`,
        visibility: "hidden",
      }}
    />
  );
});

const grassStepStates = new WeakMap<
  HTMLDivElement,
  {
    tileKey: string;
    animation: Animation | undefined;
  }
>();

function updateGrassStepStyle(
  node: HTMLDivElement | null | undefined,
  player: { x: number; y: number },
  model: WorldMapModel,
) {
  if (!node) return;
  const tile = pixelToTile(player, model.tileWidth);
  const tileKey = `${tile.x},${tile.y}`;
  const initial = !grassStepStates.has(node);
  const state = grassStepStates.get(node) ?? { tileKey: "", animation: undefined };
  grassStepStates.set(node, state);
  if (state.tileKey !== tileKey) {
    state.tileKey = tileKey;
    state.animation?.cancel();
    state.animation = undefined;
    const inGrass = model.tallGrassCoordinates.has(tileKey);
    node.style.visibility = inGrass ? "visible" : "hidden";
    // Reduced motion stops the sway only; the grass still covers the feet.
    if (inGrass && !initial && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      state.animation = node.animate(grassEffectKeyframes, {
        duration: grassEffectDuration,
        fill: "forwards",
      });
    }
  }
  // Anchor foreground grass to the feet so tile boundaries never cover the actor's face.
  const left = player.x + grassEffect.playerOriginOffset[0];
  const top = player.y + grassEffect.playerOriginOffset[1];
  const coordinates = model.tallGrassCoordinates;
  // Keep footstep foliage inside exposed tile edges so it cannot follow the actor onto the path.
  const clipLeft = coordinates.has(`${tile.x - 1},${tile.y}`)
    ? 0
    : Math.max(0, tile.x * model.tileWidth + 2 - left);
  const clipRight = coordinates.has(`${tile.x + 1},${tile.y}`)
    ? 0
    : Math.max(0, left + grassEffect.projectSize[0] - (tile.x + 1) * model.tileWidth + 2);
  const clipBottom = coordinates.has(`${tile.x},${tile.y + 1}`)
    ? 0
    : Math.max(0, top + grassEffect.projectSize[1] - (tile.y + 1) * model.tileHeight + 2);
  node.style.clipPath = `inset(${grassEffect.foregroundTop}px ${clipRight}px ${clipBottom}px ${clipLeft}px)`;
  node.style.transform = `translate3d(${left}px, ${top}px, 0)`;
}

export function WorldActorLayer({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute inset-auto size-full" style={{ zIndex: FIELD_LAYER_DEPTH.actors }}>
      {children}
    </div>
  );
}

export const LocalPlayerActor = forwardRef<HTMLDivElement>(function LocalPlayerActor(_, ref) {
  return (
    <div
      ref={ref}
      className="absolute block size-10 bg-no-repeat [image-rendering:pixelated] [will-change:transform,background-position]"
      data-world-local-player="true"
    />
  );
});

export const RemotePlayerActor = forwardRef<HTMLDivElement, { displayName: string }>(
  function RemotePlayerActor({ displayName }, ref) {
    return (
      <div
        ref={ref}
        className="absolute block size-10 bg-no-repeat [image-rendering:pixelated] [will-change:transform,background-position] [filter:sepia(0.18)_saturate(1.45)_hue-rotate(174deg)_brightness(1.08)]"
      >
        <PlayerNameLabel>{displayName}</PlayerNameLabel>
      </div>
    );
  },
);

export function PlayerNameLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="absolute bottom-[38px] left-1/2 -translate-x-1/2 rounded border border-[#304550] bg-[#fffdf0] px-[3px] py-px font-mono text-[10px] leading-[12px] font-bold whitespace-nowrap text-[#304550]">
      {children}
    </span>
  );
}

export function NpcActor({ npc }: { npc: WorldMapNpcModel }) {
  const config = FIELD_MAP.npcs[npc.name];
  return (
    // Sprite sheets must retain their original pixel dimensions and nearest-neighbor rendering.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      alt=""
      className="absolute block object-fill [image-rendering:pixelated]"
      data-world-npc={npc.name}
      draggable={false}
      src={npc.imageUrl}
      style={{
        height: config.displaySize.height,
        left: npc.x - config.displaySize.width / 2,
        top: npc.y - config.displaySize.height,
        width: config.displaySize.width,
        zIndex: fieldActorDepth(npc.y),
      }}
    />
  );
}

export function WorldEffectLayer({ children }: { children: React.ReactNode }) {
  return <div className="absolute inset-0 z-[30000] overflow-hidden">{children}</div>;
}

export const WorldBattleTransition = forwardRef<
  HTMLDivElement,
  {
    registerStripe(index: number, node: HTMLDivElement | null): void;
    viewport: { height: number; width: number };
  }
>(function WorldBattleTransition({ registerStripe, viewport }, ref) {
  return (
    <div
      ref={ref}
      className="absolute inset-0 overflow-hidden bg-[#101820] opacity-0"
      data-world-battle-transition="true"
    >
      {createBattleIntroStripes({
        width: viewport.width,
        height: viewport.height,
        stripeCount: 8,
      }).map(function mapItem(stripe, index) {
        return (
          <div
            key={index}
            ref={function handleEvent(node) {
              return registerStripe(index, node);
            }}
            className="absolute bg-[#101820] [will-change:transform]"
            style={{
              height: stripe.height,
              left: stripe.x,
              top: stripe.y,
              width: stripe.width,
            }}
          />
        );
      })}
    </div>
  );
});

function placeRemotePlayerLabels(
  labels: Array<{ label: HTMLElement; left: number; right: number; top: number; bottom: number }>,
): void {
  const gap = 2;
  for (const [index, current] of labels.entries()) {
    const originalTop = current.top;
    for (let otherIndex = index - 1; otherIndex >= 0;) {
      const other = labels[otherIndex]!;
      const overlaps =
        current.left < other.right + gap &&
        current.right > other.left - gap &&
        current.top < other.bottom + gap &&
        current.bottom > other.top - gap;
      if (overlaps) {
        current.top -= current.bottom - other.top + gap;
        current.bottom = other.top - gap;
        // Moving up can put this label against one we already passed.
        otherIndex = index - 1;
      } else {
        otherIndex--;
      }
    }
    const offset = current.top - originalTop;
    current.label.style.transform = offset === 0 ? "" : `translateY(${offset}px)`;
  }
}

function updatePlayerStyle(
  node: HTMLDivElement,
  frame: { frameName: string; x: number; y: number },
  atlas: WorldPlayerAtlasModel,
  tie: typeof FIELD_ACTOR_TIE.localPlayer | typeof FIELD_ACTOR_TIE.remotePlayer,
) {
  const source =
    atlas.frames.get(frame.frameName) ?? atlas.frames.get(FIELD_MAP.player.frameNames.front);
  if (!source) return;
  const depth = String(fieldActorDepth(frame.y + FIELD_MAP.player.displaySize.height / 2, tie));
  if (node.style.zIndex !== depth) node.style.zIndex = depth;
  const scaleX = FIELD_MAP.player.displaySize.width / source.width;
  const scaleY = FIELD_MAP.player.displaySize.height / source.height;
  node.style.backgroundImage = `url(${atlas.imageUrl})`;
  node.style.backgroundPosition = `${-source.x * scaleX}px ${-source.y * scaleY}px`;
  node.style.backgroundSize = `${atlas.width * scaleX}px ${atlas.height * scaleY}px`;
  node.style.transform = `translate3d(${frame.x - FIELD_MAP.player.displaySize.width / 2}px, ${frame.y - FIELD_MAP.player.displaySize.height / 2}px, 0)`;
  return source;
}

function registerMapRef(
  refs: Map<string, HTMLDivElement>,
  key: string,
): RefCallback<HTMLDivElement> {
  return function callback(node) {
    if (node) refs.set(key, node);
    else refs.delete(key);
  };
}

function renderBattleTransition(
  now: number,
  active: boolean,
  overlay: HTMLDivElement | null,
  stripes: Map<number, HTMLDivElement>,
  startedAt: { current: number | null },
) {
  if (!overlay) return;
  overlay.toggleAttribute("data-active", active);
  if (!active) {
    startedAt.current = null;
    overlay.style.opacity = "0";
    return;
  }
  startedAt.current ??= now;
  const elapsed = now - startedAt.current;
  overlay.style.opacity = elapsed < BATTLE_INTRO_TIMING.flashMs ? "0.86" : "1";
  stripes.forEach(function visitItem(stripe, index) {
    const progress = Math.min(
      1,
      Math.max(
        0,
        (elapsed - BATTLE_INTRO_TIMING.flashMs - index * 16) /
          Math.max(120, BATTLE_INTRO_TIMING.stripeMs - index * 16),
      ),
    );
    stripe.style.transform = `translate3d(${(1 - progress) * (index % 2 === 0 ? -100 : 100)}%, 0, 0)`;
  });
}
