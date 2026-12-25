import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

export const root = resolve(import.meta.dirname, "..");
// TypeScript sources are read through the compiler's parser so formatting never matters.
export const ts = createRequire(resolve(root, "packages/poke-lounge-battle/package.json"))(
  "typescript",
);
const rustTokenPattern =
  /"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\/|[A-Za-z_][A-Za-z_0-9]*|[^\s]/g;

export function onlyMatch(source, pattern, label) {
  const matches = [...source.matchAll(pattern)];
  if (matches.length !== 1) throw new Error("Expected exactly one " + label);
  return matches[0];
}

export function tokens(source) {
  return source.matchAll(rustTokenPattern);
}

export function readRust(path) {
  const source = readFileSync(resolve(root, path), "utf8");
  return source.replace(rustTokenPattern, token =>
    token.startsWith("//") || token.startsWith("/*") ? " " : token,
  );
}

export function bracedBlock(source, start) {
  let depth = 0;
  for (const token of tokens(source.slice(start))) {
    if (token[0] === "{") depth += 1;
    if (token[0] === "}" && --depth === 0) {
      return source.slice(start, start + token.index + 1);
    }
  }
  throw new Error("Unclosed Rust block");
}

export function parseTs(path) {
  return ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
}

// `returns`를 주면 반환 타입까지 정확히 그 모양이고 제네릭이 없는 함수만 센다.
export function rustFunctionBody(source, name, returns) {
  const signature =
    returns && new RegExp("^fn\\s+" + name + "\\([^)]*\\)\\s*->\\s*" + returns + "\\s*$");
  const header = new RegExp("\\bfn\\s+" + name + "\\s*(?:<[^>]*>)?\\s*\\(", "g");
  const functions = [...source.matchAll(header)].filter(
    match =>
      !signature || signature.test(source.slice(match.index, rustBodyStart(source, match, name))),
  );
  if (functions.length !== 1) throw new Error("Expected exactly one " + name + " function");
  return bracedBlock(source, rustBodyStart(source, functions[0], name));
}

function rustBodyStart(source, header, name) {
  const start = header.index + header[0].length - 1;
  let depth = 0;
  for (const token of tokens(source.slice(start))) {
    if (token[0] === "(") depth += 1;
    else if (token[0] === ")") depth -= 1;
    else if (token[0] === "{" && depth === 0) return start + token.index;
  }
  throw new Error("Missing body of " + name);
}

// Maps each key of a json! object to { always, nested }, where nested is the view of an object
// literal value. Anything but a literal key throws, so no member can be skipped silently.
export function rustObject(object, label) {
  const keys = new Map();
  let depth = 0;
  let generics = 0;
  let previous = "";
  let expectKey = false;
  for (const token of tokens(object)) {
    const text = token[0];
    if (expectKey && text !== "}") {
      const colon = /^\s*:/.exec(object.slice(token.index + text.length));
      if (!text.startsWith('"') || !colon) {
        throw new Error("Expected a literal json! key in " + label + ", received " + text);
      }
      const valueStart = token.index + text.length + colon[0].length;
      const value = object.slice(valueStart);
      const brace = value.search(/\S/);
      const key = JSON.parse(text);
      if (keys.has(key)) throw new Error("Duplicate key " + key + " in " + label);
      // An empty object literal is an empty map, so it has no fields to compare.
      const nested =
        value[brace] === "{" && !/^\{\s*\}/.test(value.slice(brace))
          ? rustObject(bracedBlock(object, valueStart + brace), label + "." + key)
          : undefined;
      keys.set(key, { always: true, nested });
    }
    expectKey = false;
    // Commas inside a turbofish such as try_get::<_, i16> do not separate members.
    if (text === "<" && previous === ":") generics += 1;
    else if (text === ">" && generics) generics -= 1;
    else if (["{", "[", "("].includes(text)) depth += 1;
    else if (["}", "]", ")"].includes(text)) depth -= 1;
    if (depth === 1 && !generics && (text === "," || (text === "{" && !previous))) expectKey = true;
    previous = text;
  }
  if (keys.size === 0) throw new Error(label + " json! has no keys");
  return keys;
}

// `conditional`은 Rust에서 조건부인데 TS에서는 필수인 키다. 이 구분이 없는 검사는 넘기지 않는다.
export function reportKeyDifference(name, rustKeys, tsKeys, conditional) {
  const missing = rustKeys.filter(key => !tsKeys.includes(key)).sort();
  const extra = tsKeys.filter(key => !rustKeys.includes(key)).sort();
  if (!missing.length && !extra.length && !conditional?.length) return;
  console.error(
    name +
      " differs: missing=" +
      JSON.stringify(missing) +
      ", extra=" +
      JSON.stringify(extra) +
      (conditional
        ? ", required in TS but conditional in Rust=" + JSON.stringify(conditional)
        : ""),
  );
  process.exitCode = 1;
}

export function propertyMembers(members, label) {
  return members.map(member => {
    if (
      !ts.isPropertySignature(member) ||
      !(ts.isIdentifier(member.name) || ts.isStringLiteral(member.name))
    ) {
      throw new Error("Unsupported member in TS type " + label);
    }
    return [member.name.text, { optional: Boolean(member.questionToken), type: member.type }];
  });
}

export function tsVariableDeclarations(files, name) {
  return files
    .flatMap(file => [...file.statements])
    .filter(ts.isVariableStatement)
    .flatMap(statement => [...statement.declarationList.declarations])
    .filter(declaration => ts.isIdentifier(declaration.name) && declaration.name.text === name);
}

export function tsExportedInitializer(file, name) {
  const declarations = tsVariableDeclarations([file], name);
  if (declarations.length !== 1 || !declarations[0].initializer) {
    throw new Error("Expected exactly one TS constant " + name);
  }
  let initializer = declarations[0].initializer;
  while (ts.isAsExpression(initializer) || ts.isParenthesizedExpression(initializer)) {
    initializer = initializer.expression;
  }
  return initializer;
}

export function tsStringArray(file, name) {
  const initializer = tsExportedInitializer(file, name);
  if (
    !ts.isArrayLiteralExpression(initializer) ||
    !initializer.elements.every(element => ts.isStringLiteral(element))
  ) {
    throw new Error("Expected a string array literal for TS constant " + name);
  }
  return initializer.elements.map(element => element.text);
}
