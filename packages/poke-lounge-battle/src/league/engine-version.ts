import { COMPETITIVE_RULESET_HASH } from "../competitive-ruleset-config";
import { LEAGUE_ROSTER_VERSION } from "./roster/index";

// Rises with any fingerprinted source change, even when results stay the same. The server voids an
// attempt or badge battle started on another revision ("engine_retired") without an entry cooldown.
// Growth, badges and finished records stay as they are, so stored data needs no migration.
export const LEAGUE_ENGINE_REVISION = 14;
export const LEAGUE_ENGINE_VERSION = `league1:r${LEAGUE_ENGINE_REVISION}:sim0.10.11:${COMPETITIVE_RULESET_HASH.slice(0, 12)}:${LEAGUE_ROSTER_VERSION.slice(-12)}`;
