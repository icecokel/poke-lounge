import { Dex } from "@pkmn/sim";
import type { BattlerForm } from "./battle-presentation";
import { isRecord } from "./shared/is-record";
import type { Gen4Session } from "./gen4/types";

/** The simulator saves a species as a reference to its id. */
const SPECIES_REFERENCE = /^\[Species:([a-z0-9]+)\]$/;

/**
 * What the simulator holds about the two Pokémon on the field, in the order of its sides. Null when
 * the session cannot be read: this is for pictures only, and the battle itself reports that.
 */
export function readBattlerForms(session: Gen4Session): [BattlerForm, BattlerForm] | null {
  let snapshot: unknown;
  try {
    snapshot = JSON.parse(session.snapshot);
  } catch {
    return null;
  }
  if (!isRecord(snapshot) || !Array.isArray(snapshot.sides)) return null;
  const [first, second] = snapshot.sides.map(readSideForm);
  return first && second ? [first, second] : null;
}

function readSideForm(side: unknown): BattlerForm | null {
  if (!isRecord(side) || !Array.isArray(side.pokemon)) return null;
  const active: unknown = side.pokemon.find(
    (pokemon: unknown) => isRecord(pokemon) && pokemon.isActive === true,
  );
  // Between a faint and the replacement nobody is on the field.
  if (!isRecord(active)) return { substitute: false, speciesId: null };
  const reference =
    active.transformed === true && typeof active.species === "string"
      ? SPECIES_REFERENCE.exec(active.species)
      : null;
  const speciesId = reference ? Dex.species.get(reference[1]!).num : 0;
  return {
    substitute: isRecord(active.volatiles) && Object.hasOwn(active.volatiles, "substitute"),
    speciesId: speciesId > 0 ? speciesId : null,
  };
}
