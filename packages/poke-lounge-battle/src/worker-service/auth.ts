// 서버 전용: 계산 워커 두 개(battle-worker, league-judge)만 쓴다. 웹과 전투 코드에서 가져오지 않는다.
import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";

/** `name`은 오류 문구의 주어다. */
export function parseServiceToken(token: string, name: string): string {
  if (token.length < 32 || token.length > 256 || !/^[\x20-\x7e]+$/.test(token))
    throw new Error(`${name} must contain 32..256 printable ASCII characters`);
  return token;
}

export function createAuthorizer(
  token: string,
  header: string,
): (request: IncomingMessage) => boolean {
  const tokenHash = createHash("sha256").update(token).digest();
  return request => {
    const supplied = request.headers[header];
    return (
      typeof supplied === "string" &&
      supplied.length <= 256 &&
      timingSafeEqual(tokenHash, createHash("sha256").update(supplied).digest())
    );
  };
}
