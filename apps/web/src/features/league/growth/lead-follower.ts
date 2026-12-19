import {
  FIELD_ACTOR_TIE,
  fieldActorDepth,
} from "@/components/poke-lounge/runtime/game/world/field-layers";
import { FIELD_MAP } from "@/components/poke-lounge/runtime/game/world/field-map";
import { pixelToTile } from "@/components/poke-lounge/runtime/game/world/tile-steps";
import type { WorldFrameStore } from "@/components/poke-lounge/runtime/game/world/world-frame-store";
import type { WorldMapModel } from "@/components/poke-lounge/runtime/game/world/world-map-model";
import {
  worldPlayerCollides,
  type WorldPosition,
} from "@/components/poke-lounge/runtime/game/world/world-runtime-motion";
import { WORLD_GRASS_STEP_ASSET } from "@/components/poke-lounge/runtime/game/world/world-tile-motion";
import type { WorldUiStore } from "@/components/poke-lounge/runtime/game/world/world-ui-store";
import type { GameStateStore } from "@/features/poke-lounge/contracts/game-state";
import grassEffect from "../../../../public/assets/poke-lounge/world/original-rice/step.json";
import followerSprites from "./follower-sprites.json";
import { resolveLeadPartySlot } from "./lead-slot";

const FIRST_FRAME = { back: 0, front: 2, left: 4, right: 6 };
// One tile behind the trainer for each facing ("back" faces north, so behind is south).
const BEHIND_TILE = { back: [0, 1], front: [0, -1], left: [1, 0], right: [-1, 0] } as const;
const WALK_FRAME_DISTANCE = 12;
const PLAYER_FEET_OFFSET = FIELD_MAP.player.displaySize.height / 2;
// The trainer's 32px art is drawn at the field display size; the follower uses the same scale so
// the two read as one set, as they do in the source game.
const FOLLOWER_SCALE = FIELD_MAP.player.displaySize.width / 32;
const [GRASS_WIDTH, GRASS_HEIGHT] = grassEffect.projectSize as [number, number];
const [GRASS_X, GRASS_Y] = grassEffect.playerOriginOffset as [number, number];

function paintGrass(grass: HTMLElement, position: WorldPosition, model: WorldMapModel) {
  const tile = pixelToTile(position, model.tileWidth);
  const { x, y } = tile;
  const { tallGrassCoordinates: coordinates, tileWidth, tileHeight } = model;
  grass.hidden = !coordinates.has(`${x},${y}`);
  if (grass.hidden) return;

  const left = position.x + GRASS_X;
  const top = position.y + GRASS_Y;
  // Use the same exposed-edge inset as the trainer's foreground grass.
  const clipLeft = coordinates.has(`${x - 1},${y}`) ? 0 : Math.max(0, x * tileWidth + 2 - left);
  const clipRight = coordinates.has(`${x + 1},${y}`)
    ? 0
    : Math.max(0, left + GRASS_WIDTH - (x + 1) * tileWidth + 2);
  const clipBottom = coordinates.has(`${x},${y + 1}`)
    ? 0
    : Math.max(0, top + GRASS_HEIGHT - (y + 1) * tileHeight + 2);
  grass.style.clipPath = `inset(${grassEffect.foregroundTop}px ${clipRight}px ${clipBottom}px ${clipLeft}px)`;
}

export function mountLeadFollower({
  mount,
  frame,
  model,
  store,
  ui,
}: {
  mount: HTMLElement;
  frame: WorldFrameStore;
  model: WorldMapModel;
  store: GameStateStore;
  ui: WorldUiStore;
}) {
  const trainer = mount.querySelector('[data-world-local-player="true"]');
  const doc = mount.ownerDocument;
  const view = doc.defaultView;
  if (!trainer || !view) return;

  const actor = doc.createElement("div");
  actor.setAttribute("aria-hidden", "true");
  actor.dataset.leagueLeadFollower = "true";
  actor.className = "pointer-events-none absolute top-0 left-0 [image-rendering:pixelated]";
  actor.hidden = true;

  const sprite = doc.createElement("div");
  sprite.className = "absolute overflow-hidden";
  const grass = doc.createElement("div");
  grass.className = "absolute bg-no-repeat";
  const grassFrame = grassEffect.frameKeys.length - 1;
  Object.assign(grass.style, {
    backgroundImage: `url(${WORLD_GRASS_STEP_ASSET.path})`,
    backgroundPosition: `${-grassFrame * GRASS_WIDTH}px 0`,
    width: `${GRASS_WIDTH}px`,
    height: `${GRASS_HEIGHT}px`,
    left: `${GRASS_X}px`,
    top: `${GRASS_Y - PLAYER_FEET_OFFSET}px`,
  });
  actor.append(sprite, grass);
  // The trainer and follower share the map's actor layer, camera and scale.
  trainer.before(actor);

  let speciesId: number | undefined;
  let sheet: HTMLImageElement | null = null;
  let frameSize = followerSprites.defaultFrameSize;
  const syncLead = () => {
    const next = resolveLeadPartySlot(store.getCurrentLocalPlayer())?.pokemon?.speciesId;
    if (next === speciesId) return;
    speciesId = next;
    actor.hidden = true;
    sprite.replaceChildren();
    sheet = null;
    if (
      next === undefined ||
      !Number.isInteger(next) ||
      next < 1 ||
      next > followerSprites.speciesCount
    )
      return;

    frameSize = followerSprites.largeSpecies.includes(next)
      ? followerSprites.largeFrameSize
      : followerSprites.defaultFrameSize;
    const size = frameSize * FOLLOWER_SCALE;
    Object.assign(sprite.style, {
      left: `${-size / 2}px`,
      top: `${-size}px`,
      width: `${size}px`,
      height: `${size}px`,
    });
    sheet = doc.createElement("img");
    sheet.alt = "";
    sheet.draggable = false;
    sheet.decoding = "async";
    sheet.className = "block max-w-none";
    sheet.width = size * 8;
    sheet.height = size;
    sheet.src = `/assets/poke-lounge/league/followers/${next}.png`;
    sprite.append(sheet);
  };
  const unsubscribe = store.subscribe(syncLead);
  syncLead();

  const trail: Array<WorldPosition & { distance: number }> = [];
  const motion = view.matchMedia("(prefers-reduced-motion: no-preference)");
  let facing: keyof typeof FIRST_FRAME = "front";
  let animationFrame: number;
  const paint = () => {
    animationFrame = view.requestAnimationFrame(paint);
    const { localPlayer: player, battleIntroPlaying } = frame.read();
    if (battleIntroPlaying) {
      actor.hidden = true;
      trail.length = 0;
      return;
    }

    const last = trail.at(-1);
    const step = last ? Math.hypot(player.x - last.x, player.y - last.y) : 0;
    const jumped = step > model.tileWidth || (step > 0 && !player.walking);
    if (!last || jumped) {
      trail.length = 0;
      facing = player.facing;
      // Start a tile behind the trainer: on the trainer's own tile the follower is drawn
      // underneath them and stays hidden until they walk away (after battles, talks and
      // map changes). A blocked tile behind keeps the old start on the trainer.
      const [dx, dy] = BEHIND_TILE[facing];
      const behind = { x: player.x + dx * model.tileWidth, y: player.y + dy * model.tileHeight };
      if (!worldPlayerCollides(behind, model)) trail.push({ ...behind, distance: 0 });
      trail.push({ x: player.x, y: player.y, distance: trail.length ? model.tileWidth : 0 });
    } else if (step > 0) {
      trail.push({ x: player.x, y: player.y, distance: last.distance + step });
    }

    // Consume the sampled path by distance so corners and reversals stay in the trail.
    const target = trail.at(-1)!.distance - model.tileWidth;
    while (trail.length > 1 && trail[1]!.distance <= target) trail.shift();
    const start = trail[0]!;
    const end = trail[1];
    let position: WorldPosition = start;
    const moving = !jumped && step > 0 && target > 0;
    if (end && target > start.distance) {
      const progress = (target - start.distance) / (end.distance - start.distance);
      position = {
        x: start.x + (end.x - start.x) * progress,
        y: start.y + (end.y - start.y) * progress,
      };
    }
    if (moving && end) {
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      facing =
        Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? "left" : "right") : dy < 0 ? "back" : "front";
    }

    const { mobile, pokemonStatusSlotIndex } = ui.getSnapshot();
    const exploring = mobile?.screen === "explore" && pokemonStatusSlotIndex === null;
    const currentSheet = sheet;
    const loaded =
      currentSheet?.naturalWidth === frameSize * 8 && currentSheet.naturalHeight === frameSize;
    actor.hidden = !exploring || !loaded;
    if (!exploring || !loaded) return;
    const frameIndex =
      FIRST_FRAME[facing] +
      (moving && motion.matches ? Math.floor(target / WALK_FRAME_DISTANCE) % 2 : 0);
    currentSheet.style.transform = `translateX(${-frameIndex * frameSize * FOLLOWER_SCALE}px)`;
    actor.style.transform = `translate3d(${position.x}px, ${position.y + PLAYER_FEET_OFFSET}px, 0)`;
    // Sorted by feet like every actor. A tie leaves the trainer in front.
    actor.style.zIndex = String(
      fieldActorDepth(position.y + PLAYER_FEET_OFFSET, FIELD_ACTOR_TIE.follower),
    );
    paintGrass(grass, position, model);
  };
  animationFrame = view.requestAnimationFrame(paint);
  return () => {
    view.cancelAnimationFrame(animationFrame);
    unsubscribe();
    actor.remove();
  };
}
