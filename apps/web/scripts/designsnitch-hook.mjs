import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isEnforcedFile } from "../designsnitch-scope.mjs";

const web = fileURLToPath(new URL("../", import.meta.url));
const root = dirname(dirname(web));
// 의존성을 설치하지 않은 작업 트리에서는 검사하지 않는다. 차단은 CI(verify)가 맡는다.
if (!existsSync(resolve(web, "node_modules/designsnitch/bin/designsnitch.js"))) process.exit(0);
const event = JSON.parse(readFileSync(0, "utf8") || "{}");
const name = event.hook_event_name ?? event.hookEventName;
const input = event.tool_input ?? event.toolInput;
const edited = input?.file_path ?? input?.filePath;

// 0.8.1은 Git의 저장소 상대 경로를 cwd에서 다시 푼다. 기준선과 검사 모두 루트에서 실행한다.
function forward(payload) {
  const result = spawnSync(
    process.execPath,
    [
      "apps/web/node_modules/designsnitch/bin/designsnitch.js",
      "hook",
      "--config",
      "apps/web/designsnitch.config.json",
    ],
    { cwd: root, input: JSON.stringify(payload), stdio: ["pipe", "inherit", "inherit"] },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = 2;
}

function changedFiles() {
  // 이름 변경은 삭제와 추가로 분리해 새 이름만 검사한다.
  const output = execFileSync(
    "git",
    [
      "status",
      "--porcelain=v1",
      "-z",
      "--no-renames",
      "--untracked-files=all",
      "--",
      "apps/web/src",
    ],
    { cwd: root, encoding: "utf8" },
  );
  return output
    .split("\0")
    .filter(Boolean)
    .map(entry => resolve(root, entry.slice(3)));
}

if (name === "SessionStart") {
  forward(event);
} else if (
  name === "PostToolUse" ||
  (name === "Stop" && !(event.stop_hook_active ?? event.stopHookActive))
) {
  const files =
    name === "PostToolUse" && typeof edited === "string" && edited
      ? [resolve(event.cwd || process.cwd(), edited)]
      : changedFiles();
  for (const path of files) {
    if (!existsSync(path) || !statSync(path).isFile()) continue;
    const file = realpathSync(path);
    if (!isEnforcedFile(relative(web, file).split(sep).join("/"))) continue;
    forward({ ...event, tool_input: { ...input, file_path: file } });
  }
}
