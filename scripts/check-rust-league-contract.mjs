import { resolve } from "node:path";
import {
  bracedBlock,
  parseTs,
  propertyMembers,
  readRust,
  reportKeyDifference,
  root,
  rustFunctionBody,
  rustObject,
  tokens,
  ts,
  tsVariableDeclarations,
} from "./rust-contract-source.mjs";

// Keys assigned inside checked functions that are not fields of the checked view: the minted mon and
// the stored match measure are separate rows, and heldItemId only fills old public parties.
const INTERNAL_KEYS = ["mon.monId", "measure._response", "member.heldItemId"];
const assignedKeys = [];
const mappedAssignments = [];

const rustLeague = name => readRust("apps/api-rust/src/league/" + name + ".rs");
const webLeague = name => parseTs(resolve(root, "apps/web/src/features/league", name + ".ts"));
const battleLeague = name =>
  parseTs(resolve(root, "packages/poke-lounge-battle/src/league", name + ".ts"));

try {
  const views = rustLeague("views");
  const store = rustLeague("store");
  const growthStore = rustLeague("growth_store");
  const tutorStore = rustLeague("tutor_store");
  const standings = rustLeague("standings");
  const api = ["core", "dex", "growth", "league", "profile", "tutor"].map(name =>
    webLeague("api/" + name),
  );
  const types = tsDeclarations([
    webLeague("contract"),
    ...api,
    battleLeague("contract"),
    battleLeague("growth/contract"),
  ]);
  const check = (label, view, name) =>
    compare(label + " / " + name, view, tsPath(types, name), types);
  const checkRequest = (label, view, name) =>
    compare(label + " / " + name + " response", view, tsRequestType(api, name), types);

  // The two displayName maps are keyed by locale (a TS Record), not by contract fields.
  const [, , season] = rustObjects(views, "season", 3);
  check("season", season, "SeasonView");
  check("run", ...rustObjects(views, "run", 1), "RunView");
  const [summary] = rustObjects(views, "summary", 1);
  check("summary", summary, "AttemptSummary");
  check("current", ...rustObjects(views, "current", 1), "CurrentMatch");
  check("public_party", ...rustObjects(views, "public_party", 1), "LeaguePublicMember");

  check(
    "status",
    merge(
      ...rustObjects(store, "status", 1),
      rustAssignments(store, "status", "status"),
      rustAssignments(rustLeague("routes"), "status", "status"),
    ),
    "StatusView",
  );
  check(
    "TestConfig::view",
    ...rustObjects(rustLeague("test_mode"), "view", 1),
    "LeagueTestModeView",
  );
  check("standings", oneOf(rustObjects(store, "standings", 2)), "StandingsView");
  const opponent = oneOf(rustObjects(standings, "top", 2));
  check("standings meta", opponent, "LeagueOpponentMeta");
  check(
    "Standing::view",
    merge(opponent, rustAssignments(standings, "view", "view")),
    "StandingEntry",
  );
  const [hallSeason, hall] = rustObjects(store, "hall_of_fame", 2);
  check("hall_of_fame season", hallSeason, "HallOfFameView.seasons");
  check("hall_of_fame", hall, "HallOfFameView");
  const [user, ...me] = rustObjects(store, "me", 3);
  check("me user", user, "MeView.user");
  check("me", oneOf(me), "MeView");
  check("personal_seasons", ...rustObjects(store, "personal_seasons", 1), "MySeasonsView");

  const [match] = rustObjects(store, "attempt_view", 1);
  check("attempt_view match", match, "AttemptView.matches");
  check(
    "attempt_view",
    merge(summary, rustAssignments(store, "attempt_view", "view")),
    "AttemptView",
  );
  const [final, response] = rustObjects(store, "apply_match", 2);
  check("apply_match final", final, "FinalView");
  check(
    "apply_match",
    merge(response, rustAssignments(store, "apply_match", "response")),
    "MatchResponse",
  );
  checkRequest("forfeit", oneOf(rustObjects(store, "forfeit", 2)), "forfeitAttempt");

  // The second object is the unsaved run row handed to the judge, not a response.
  const [checkpoint, , started] = rustObjects(growthStore, "growth_start_once", 3);
  check("growth_start_once checkpoint", checkpoint, "LeagueGrowthCheckpoint");
  check(
    "growth start",
    oneOf([started, ...rustObjects(growthStore, "run_started", 1)]),
    "GrowthStart",
  );
  check("growth_save_get", ...rustObjects(growthStore, "growth_save_get", 1), "GrowthSave");
  checkRequest(
    "growth_save_put",
    ...rustObjects(growthStore, "growth_save_put", 1),
    "uploadLeagueSave",
  );
  check("battle_view", ...rustObjects(growthStore, "battle_view", 1), "BadgeBattleView");
  checkRequest(
    "growth_badge_apply",
    ...rustObjects(growthStore, "growth_badge_apply", 1),
    "submitLeagueBadge",
  );

  check("tutor status", ...rustObjects(tutorStore, "status", 1), "LeagueTutorStatus");
  checkRequest(
    "growth_tutor_learn",
    oneOf(rustObjects(tutorStore, "growth_tutor_learn", 2)),
    "learnTutorMove",
  );

  const dex = rustLeague("dex");
  check("dex", ...rustObjects(dex, "dex", 1), "DexView");
  checkRequest("dex seen", ...rustObjects(dex, "seen", 1), "reportLeagueDexSeen");
  checkRequest(
    "set_nickname",
    ...rustObjects(rustLeague("profile"), "set_nickname", 1),
    "setLeagueNickname",
  );
  checkRequest(
    "issue_code",
    ...rustObjects(rustLeague("guest"), "issue_code", 1),
    "issueGuestResumeCode",
  );

  const unmapped = assignedKeys
    .filter(
      assigned =>
        !mappedAssignments.some(
          mapped =>
            mapped.source === assigned.source &&
            mapped.name === assigned.name &&
            mapped.variable === assigned.variable,
        ),
    )
    .map(({ name, variable, key }) => name + ": " + variable + '["' + key + '"]');
  if (unmapped.length) throw new Error("Unmapped response keys: " + unmapped.join(", "));

  if (!process.exitCode) console.log("rust league contract ok");
} catch (error) {
  console.error("Rust league contract extraction failed:", error.message);
  process.exitCode = 1;
}

// --- Rust response objects ---------------------------------------------------------------
// rustObject in rust-contract-source.mjs describes the shape of a view.

// Error details and judge requests are json! objects too, but never a response view.
function withoutErrorsAndJudgeCalls(body) {
  let result = "";
  let copied = 0;
  let depth = 0;
  for (const token of tokens(body)) {
    if (depth === 0) {
      if (token[0] !== "(" || !/\.\s*(?:detail|call)\s*$/.test(body.slice(copied, token.index)))
        continue;
      result += body.slice(copied, token.index);
      depth = 1;
    } else if (token[0] === "(") depth += 1;
    else if (token[0] === ")" && --depth === 0) copied = token.index + 1;
  }
  if (depth) throw new Error("Unclosed Rust call");
  return result + body.slice(copied);
}

// The exact count makes a new json! object in a checked function fail until it is mapped above.
function rustObjects(source, name, count) {
  const body = withoutErrorsAndJudgeCalls(rustFunctionBody(source, name));
  for (const [, variable, key] of body.matchAll(/\b(\w+)\s*\[\s*"([^"]+)"\s*\]\s*=(?![=>])/g)) {
    if (!INTERNAL_KEYS.includes(variable + "." + key)) {
      assignedKeys.push({ source, name, variable, key });
    }
  }
  const objects = [...body.matchAll(/\bjson!\s*\(\s*\{/g)].map(match =>
    rustObject(bracedBlock(body, match.index + match[0].length - 1), name),
  );
  if (objects.length !== count) {
    throw new Error(
      "Expected " + count + " json! objects in " + name + ", found " + objects.length,
    );
  }
  return objects;
}

// variable["key"] = ... ; an assignment nested in any block is conditional.
function rustAssignments(source, name, variable) {
  mappedAssignments.push({ source, name, variable });
  const body = rustFunctionBody(source, name);
  const keys = new Map();
  for (const match of body.matchAll(
    new RegExp("\\b" + variable + '\\s*\\[\\s*"([^"]+)"\\s*\\]\\s*=(?![=>])', "g"),
  )) {
    let depth = 0;
    for (const token of tokens(body.slice(0, match.index))) {
      if (token[0] === "{") depth += 1;
      else if (token[0] === "}") depth -= 1;
    }
    keys.set(match[1], { always: keys.get(match[1])?.always || depth === 1 });
  }
  if (keys.size === 0) throw new Error("No " + variable + " assignments in " + name);
  return keys;
}

function merge(...views) {
  const merged = new Map();
  for (const [key, { always, nested }] of views.flatMap(view => [...view])) {
    const previous = merged.get(key);
    merged.set(key, {
      always: always || previous?.always,
      nested: nested ?? previous?.nested,
    });
  }
  return merged;
}

function oneOf(views) {
  return new Map(
    [...merge(...views).keys()].map(key => {
      const nested = views.flatMap(view => view.get(key)?.nested ?? []);
      return [
        key,
        {
          always: views.every(view => view.get(key)?.always),
          nested: nested.length ? oneOf(nested) : undefined,
        },
      ];
    }),
  );
}

function compare(name, view, type, types) {
  const members = tsMembers(types, type, name);
  const conditional = [...view]
    .filter(([key, { always }]) => !always && members.get(key)?.optional === false)
    .map(([key]) => key)
    .sort();
  reportKeyDifference(name, [...view.keys()], [...members.keys()], conditional);
  for (const [key, { nested }] of view) {
    if (nested && members.has(key)) compare(name + "." + key, nested, members.get(key).type, types);
  }
}

// --- TypeScript declarations -------------------------------------------------------------

function tsDeclarations(files) {
  const declarations = new Map();
  for (const statement of files.flatMap(file => [...file.statements])) {
    if (!ts.isInterfaceDeclaration(statement) && !ts.isTypeAliasDeclaration(statement)) continue;
    const name = statement.name.text;
    if (declarations.has(name)) throw new Error("Duplicate TS type " + name);
    declarations.set(name, statement);
  }
  return declarations;
}

function tsDeclaration(types, name) {
  const declaration = types.get(name);
  if (!declaration) throw new Error("Missing TS type " + name);
  return declaration;
}

// "MeView.user" names the type of one member.
function tsPath(types, path) {
  const [name, ...keys] = path.split(".");
  return keys.reduce(
    (type, key) => {
      const member = tsMembers(types, type, path).get(key);
      if (!member) throw new Error("Missing TS member " + path);
      return member.type;
    },
    tsDeclaration(types, name),
  );
}

// Members of an object type, looking through null, arrays, aliases, extends and intersections.
function tsMembers(types, type, label) {
  if (ts.isInterfaceDeclaration(type)) {
    const inherited = (type.heritageClauses ?? []).flatMap(clause => [...clause.types]);
    return new Map([
      ...inherited.flatMap(base => {
        if (base.typeArguments) throw new Error("Unsupported base type of " + label);
        return [...tsMembers(types, tsDeclaration(types, base.expression.text), label)];
      }),
      ...propertyMembers(type.members, label),
    ]);
  }
  if (ts.isTypeAliasDeclaration(type)) return tsMembers(types, type.type, label);
  if (ts.isTypeLiteralNode(type)) return new Map(propertyMembers(type.members, label));
  if (ts.isArrayTypeNode(type)) return tsMembers(types, type.elementType, label);
  if (ts.isIntersectionTypeNode(type)) {
    return new Map(type.types.flatMap(part => [...tsMembers(types, part, label)]));
  }
  if (ts.isUnionTypeNode(type)) {
    const parts = type.types.filter(
      part => !(ts.isLiteralTypeNode(part) && part.literal.kind === ts.SyntaxKind.NullKeyword),
    );
    if (parts.length === 1) return tsMembers(types, parts[0], label);
  }
  if (ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName)) {
    if (type.typeName.text === "Array") return tsMembers(types, type.typeArguments[0], label);
    if (!type.typeArguments) {
      return tsMembers(types, tsDeclaration(types, type.typeName.text), label);
    }
  }
  throw new Error("Unsupported TS type in " + label);
}

// T of the single leagueRequest<T>(...) call inside an exported API function.
function tsRequestType(files, name) {
  const declarations = tsVariableDeclarations(files, name);
  if (declarations.length !== 1) throw new Error("Expected exactly one TS function " + name);
  const calls = [];
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "leagueRequest"
    ) {
      calls.push(node);
    }
    ts.forEachChild(node, visit);
  }
  visit(declarations[0]);
  if (calls.length !== 1 || calls[0].typeArguments?.length !== 1) {
    throw new Error("Expected exactly one typed leagueRequest call in " + name);
  }
  return calls[0].typeArguments[0];
}
