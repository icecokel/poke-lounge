import type { PokemonGender } from "@poke-lounge/battle/adventure/battle/pokemon-gender";
import { getMobileUiCopy } from "../mobile/mobile-ui-copy";
import type { PokeLoungeLocale } from "../poke-lounge-copy";

export interface NamedPokemon {
  name: string;
  gender?: PokemonGender;
}

// Localized Nidoran names already include a symbol. Old saves may omit gender entirely.
function visibleGender({ name, gender }: NamedPokemon) {
  if (/[♂♀]/u.test(name)) return null;
  return gender === "male" || gender === "female" ? gender : null;
}

export function pokemonNameLabel(pokemon: NamedPokemon, locale: PokeLoungeLocale) {
  const gender = visibleGender(pokemon);
  return gender ? `${pokemon.name} ${getMobileUiCopy(locale)[gender]}` : pokemon.name;
}

export function PokemonName({
  pokemon,
  locale,
}: {
  pokemon: NamedPokemon;
  locale: PokeLoungeLocale;
}) {
  const gender = visibleGender(pokemon);

  return (
    <>
      <span className="min-w-0 overflow-hidden text-ellipsis">{pokemon.name}</span>
      {gender ? (
        <>
          {" "}
          <span className="shrink-0" role="img" aria-label={getMobileUiCopy(locale)[gender]}>
            {gender === "male" ? "♂" : "♀"}
          </span>
        </>
      ) : null}
    </>
  );
}
