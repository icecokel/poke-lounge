import type { FieldChallengerOption } from "@/components/poke-lounge/runtime/game/scenes/world-scene";
import { fieldActorDepth } from "@/components/poke-lounge/runtime/game/world/field-layers";
import { FIELD_MAP } from "@/components/poke-lounge/runtime/game/world/field-map";
import type {
  WorldMapModel,
  WorldMapNpcModel,
} from "@/components/poke-lounge/runtime/game/world/world-map-model";
import type { WorldPosition } from "@/components/poke-lounge/runtime/game/world/world-runtime-motion";

// Reuse the field challenger collision profile. The tutor has its own node in the actor layer.
const tutor: WorldMapNpcModel = {
  name: "soloChallenger",
  role: "moveTutor",
  displayName: "Move Tutor",
  imageUrl: "/assets/poke-lounge/textures/a_0_8_1_0189/instructor_5.png",
  x: 752,
  y: 400,
};

export function withTutorNpc(model: WorldMapModel): WorldMapModel {
  return { ...model, npcs: [...model.npcs, tutor] };
}

export function mountTutorNpc(mount: HTMLElement) {
  const trainer = mount.querySelector('[data-world-local-player="true"]');
  if (!trainer) return;
  const image = mount.ownerDocument.createElement("img");
  const { width, height } = FIELD_MAP.npcs[tutor.name].displaySize;
  image.alt = "";
  image.dataset.leagueMoveTutor = "true";
  image.src = tutor.imageUrl;
  image.draggable = false;
  image.className = "absolute block object-fill [image-rendering:pixelated]";
  Object.assign(image.style, {
    width: `${width}px`,
    height: `${height}px`,
    left: `${tutor.x - width / 2}px`,
    top: `${tutor.y - height}px`,
    zIndex: String(fieldActorDepth(tutor.y)),
  });
  trainer.before(image);
  return () => image.remove();
}

export function createLeagueFieldChallenger({
  gym,
  tutorHint,
  getPlayerPosition,
  pauseField,
  onTutorInteract,
}: {
  gym?: FieldChallengerOption;
  tutorHint: string;
  getPlayerPosition(): WorldPosition;
  pauseField(): void;
  onTutorInteract(): void;
}): FieldChallengerOption {
  const tutorPosition = { x: tutor.x, y: tutor.y };
  function nearerActor() {
    const player = getPlayerPosition();
    const gymPosition = gym?.getPosition?.();
    const distance = (point: WorldPosition) => Math.hypot(player.x - point.x, player.y - point.y);
    return gym && gymPosition && distance(gymPosition) <= distance(tutorPosition)
      ? { position: gymPosition, actor: gym }
      : { position: tutorPosition, actor: tutorActor };
  }
  const tutorActor = { hint: tutorHint, onInteract: onTutorInteract };
  let gymContact = false;
  return {
    get hint() {
      return nearerActor().actor.hint;
    },
    getPosition: () => nearerActor().position,
    consumeContact() {
      gymContact = gym?.consumeContact?.() ?? false;
      return gymContact;
    },
    onInteract() {
      const actor = gymContact ? gym! : nearerActor().actor;
      gymContact = false;
      pauseField();
      actor.onInteract();
    },
  };
}
