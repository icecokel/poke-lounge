// 서버 전용: 계산 워커 두 개(battle-worker, league-judge)만 쓴다. 웹과 전투 코드에서 가져오지 않는다.
import type { IncomingMessage, Server } from "node:http";
import type { Worker } from "node:worker_threads";

/**
 * 본문이 `limit`을 넘으면 `onTooLarge`를 부르고 null을 돌려준다. 순회를 끝내면 요청 소켓이 닫히므로
 * 거절 응답은 반드시 `onTooLarge` 안에서 보내야 한다.
 */
export async function readBody(
  request: IncomingMessage,
  limit: number,
  onTooLarge: (bytes: number) => void,
): Promise<string | null> {
  let bytes = 0;
  const chunks: Buffer[] = [];
  for await (const part of request) {
    const buffer = Buffer.isBuffer(part) ? part : Buffer.from(part as string);
    bytes += buffer.length;
    if (bytes > limit) {
      onTooLarge(bytes);
      return null;
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * 진행 중인 요청이 끝나면 0으로, `graceMs`가 지나면 연결을 끊고 1로 종료한다. 대기 중인 작업은
 * 호출자가 먼저 정리한다. 그사이 워커가 바뀔 수 있어 `workers`는 종료 시점에 읽는다.
 */
export function closeAndExit(
  server: Server,
  workers: () => readonly Worker[],
  graceMs: number,
): void {
  const exit = (code: number) =>
    void Promise.all(workers().map(worker => worker.terminate())).then(() => process.exit(code));
  server.close(() => exit(0));
  const timer = setTimeout(() => {
    server.closeAllConnections();
    exit(1);
  }, graceMs);
  timer.unref();
}
