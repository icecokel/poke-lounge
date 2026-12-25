import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { designPaths, isEnforcedFile, migratedPaths } from "../designsnitch-scope.mjs";

for (const path of designPaths) {
  if (!existsSync(path)) throw new Error(`검사 경로를 찾을 수 없습니다. ${path}`);
}

const result = spawnSync("designsnitch", ["check", "--format", "json", ...designPaths], {
  encoding: "utf8",
  maxBuffer: 16 * 1024 * 1024,
  stdio: ["ignore", "pipe", "inherit"],
});
if (result.error) throw result.error;
if (result.status !== 0 && result.status !== 1) {
  throw new Error(`DesignSnitch 실행 실패 (종료 ${result.status ?? result.signal})`);
}

const { designSystem, summary, problems, violations } = JSON.parse(result.stdout);
console.log("DesignSnitch", designSystem, summary);
const counts = new Map();
for (const { rule, file, line, message } of violations) {
  counts.set(rule, (counts.get(rule) ?? 0) + 1);
  if (rule === "parse-error") console.error(`${file}:${line} ${message}`);
}
console.table(Object.fromEntries(counts));
if (problems.length || !designSystem.colorTokens || !designSystem.components || !summary.files) {
  throw new Error(`DesignSnitch 설정을 확인하세요. ${problems.join("\n")}`);
}
if (counts.has("parse-error")) throw new Error("DesignSnitch가 소스 파일을 읽지 못했습니다.");

// ESLint가 읽지 않는 CSS 모듈도 완료된 화면에서는 같은 기준으로 검사한다.
const migratedFindings = violations.filter(({ file }) => isEnforcedFile(file));
console.log("이관 파일", migratedPaths.length, "개 + ui-kit · 진단", migratedFindings.length, "건");
if (migratedFindings.length) {
  for (const { file, line, message } of migratedFindings)
    console.error(`${file}:${line} ${message}`);
  process.exitCode = 1;
}
