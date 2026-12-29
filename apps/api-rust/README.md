# Rust 게임 백엔드

구현 대조: 2026-10-11 KST. 아래는 현재 실행 구성을 설명한다.

Rust API는 로컬과 운영의 실제 게임 서버다. 방 생성·참가·준비, 스타터 준비 장벽, 3라운드 탐험·토너먼트, AI, 누적 점수·최종 결과, WebSocket 구독·재접속을 실제 실행 경로에서 처리한다.

운영 `compose.yaml`은 Rust API와 `apps/battle-worker` 계산 워커를 실행한다. PostgreSQL migration과 ROM 데이터 import는 `apps/db`(TypeORM CLI 전용)가 배포 시 한 번 실행한다. 기존 외부 API 포트 계약은 유지한다.

## 로컬 실행

저장소 루트에서 Docker Desktop, Node.js 22+, pnpm 및 설치된 워크스페이스 의존성을 준비한 뒤 실행한다. 호스트에 Rust를 설치하지 않아도 컴파일러와 서버는 Docker에서 실행된다.

```sh
pnpm install --frozen-lockfile
pnpm dev:rust
```

브라우저: `http://localhost:3300/ko-KR`

명령은 공통 엔진·계산 워커·마이그레이션 도구·Rust를 빌드하고, 독립 PostgreSQL·Redis를 준비한 뒤 스키마/정적 게임 데이터를 가져온다. 계산 워커와 Rust 준비 상태를 확인한 후 Next.js를 Rust 연결 모드로 시작한다. 기존 NestJS API나 BullMQ 게임 워커는 실행하지 않는다. 현재 TypeScript 기반 스키마/정적 데이터 가져오기 명령만 개발 준비 도구로 재사용한다.

| 구성                 | 로컬 주소 / 역할                                 |
| -------------------- | ------------------------------------------------ |
| 웹                   | `localhost:3300`                                 |
| Rust API / WebSocket | `127.0.0.1:3011`                                 |
| 로컬 PostgreSQL      | `127.0.0.1:35432`, 독립 DB·볼륨                  |
| 로컬 Redis           | `127.0.0.1:36379`, 독립 볼륨                     |
| TypeScript 계산 워커 | Compose 내부 `battle-worker:3021`, 호스트 비공개 |

환경은 `compose.rust-local.yaml`에 정의한다. `compose.rust.yaml`은 이 파일을 포함하는 이전 이름 호환용이다. 운영 `compose.yaml`과 겹쳐 실행하는 오버레이가 아니다. 이미 3300 포트를 사용 중이면 그 웹 프로세스를 먼저 종료한다. 재실행 시 새 빌드를 반영하도록 이 로컬 스택의 API·계산 워커를 재생성하므로 진행 중인 로컬 플레이를 먼저 끝내는 것이 좋다.

`Ctrl+C`로 웹을 끝낸 뒤 다음 명령으로 로컬 컨테이너도 중지한다. 볼륨은 삭제하지 않는다.

```sh
pnpm dev:rust:stop
```

개발 DB 비밀번호와 워커 토큰은 Git 제외 경로 `output/rust-local/local.env`에 최초 자동 생성된다. 파일 권한은 `0600`이고 기존 파일은 덮어쓰지 않는다. 이 파일을 지우고 기존 DB 볼륨만 남기면 생성된 비밀번호와 DB 비밀번호가 달라질 수 있다. 토큰을 브라우저 번들·`NEXT_PUBLIC_*`에 넣지 않는다.

웹은 네이티브 WebSocket 어댑터로 Rust API에 연결한다. 로컬 `pnpm dev:rust`도 같은 연결 모드를 사용하지만 출력·타입 설정은 `.next-rust-local`, `tsconfig.rust-local.json`으로 분리한다. 웹은 `localhost`에 바인딩하며 임시 `LOCAL_TEST_AUTH_TOKEN`을 실행마다 생성해 로컬 테스트 모드 시작·계속·종료를 제공한다. 실행기가 종료되면 `next-env.d.ts`의 Next 자동 생성 참조만 원래 내용으로 복원하고 외부 편집은 덮어쓰지 않는다.

## 책임과 안정성 규칙

Rust가 방·참가자·라운드·대진·점수·명령 기록의 저장을 결정한다. 기존 `@poke-lounge/battle` / `@pkmn/sim@0.10.11`은 `apps/battle-worker`의 계산 전용 프로세스에서 재사용한다. 계산 워커는 방을 저장하거나 다음 라운드를 시작하지 않는다. 요청·응답의 요청 ID, 방 생성 회차 ID, 저장 버전, 엔진 버전을 확인한 뒤 Rust가 결과를 반영한다.

방 코드는 입장용이고, 생성 회차마다 새 `roomInstanceId`를 발급한다. 프런트는 이를 저장하고 HTTP/소켓 재접속에도 전달한다. 참가 신원은 `localStorage`에, 새 방의 복구 정보는 `sessionStorage` 탭 ID로 구분한 쿠키에 저장하며 쿠키 만료를 복구 기준으로 사용한다. 같은 코드를 다른 방이 재사용해도 이전 생성 회차의 명령을 적용하지 않는다. 기존/새 백엔드의 브라우저 세션 저장 키도 분리했다.

같은 방은 상한이 있는 전담 태스크 큐에서 순차 처리한다. 상태와 중복 방지 기록은 Redis Lua로 함께 저장하며 저장 버전 비교와 서버 소유권 검사를 거친다. 공개 revision과 내부 저장 버전을 분리했다. 결과를 받지 못한 명령은 같은 ID로 재시도하고, 불확실한 메모리 상태를 다음 저장의 기준으로 삼지 않는다.

현재는 단일 활성 Rust 서버 구성이다. 15초 임대를 3초마다 갱신하고 실제 저장 시 소유자를 다시 검사한다. Redis failover·다중 서버 분산 합의까지 보장하는 구현은 아니다.

활성 세션 상한 2시간은 탐험 시간과 독립적이다. 대기실 상한은 10분, 첫 구독 유예 15초, 재접속 유예 60초다. 종료 방 문서는 최초 종료 시각부터 완료(`completed`) 15분, 폐쇄(`closed`) 60초 보관하며 늦은 퇴장으로 기한을 연장하지 않는다. 마지막 사람이 퇴장하면 활성 방은 폐쇄하지만 이미 완료된 방은 완료 상태를 유지한다. AI 채움을 끈 방에 사람이 1명만 남아 끝나면 `closeReason`은 `not-enough-participants`이며, 끝난 라운드가 있으면 `completed`, 없으면 `closed`다. 3라운드 대진을 몰수로 마친 방은 정상 완료이므로 `closeReason`이 없다. AI 참가자·파티는 종료 문서에 남을 수 있으며 방 문서의 TTL로 정리한다. 기한에는 Redis 시각을 사용한다. 종료된 방은 다시 진행 상태로 바꾸지 않는다. 전투 턴 제한은 30초다.

첫 출발과 2·3라운드 출발 모두 전원 준비 후 3초 카운트다운으로 탐험 시간을 확정한다. 후속 라운드는 앞 토너먼트 완료 후 8초 결과 표시를 거치며 스타터를 재선택하지 않는다. 탐험 종료 후에는 별도 5초 집결 시간과 종료 준비를 확인해 토너먼트로 전환한다. 자세한 규칙은 [Poke Lounge 문서](https://github.com/users/icecokel/projects/5)의 「현재 게임 동작」을 따른다.

토너먼트 경험치는 경기 종료 시 서버가 한 번 정산한다. 기술 선택에는 전투 턴 제한과 별도로 다음 두 기한이 적용된다.

- **서버의 다음 경기 배정 대기**는 경기 종료 시점부터 최대 40초다. 해당 참가자의 성장 처리가 끝나면 남은 시간을 기다리지 않는다. 서버 마감 시각에 도달했거나 이미 다음 경기가 배정된 뒤에 기술 선택이 도착하면 변경을 적용하지 않고 현재 파티를 반환한다.
- **플레이어의 기술 선택 시간**은 선택 화면이 열린 뒤 최대 25초다. 서버 마감 시각을 받은 경우에는 25초가 다 지나지 않았어도 서버 마감 2초 전에 선택을 마친다. 예를 들어 경기 종료 20초 뒤에 화면이 열리면 18초 동안 선택할 수 있다.

성장 결과 조회는 인증된 `GET /poke-lounge/rooms/{code}/matches/{battle}/progression-party`에서 버전 검사나 조회 명령의 커밋 없이 `progressionParty`를 반환한다. `party-snapshot` 명령에 `progressionMatchId`와 파티를 전달하면 서버가 허용된 기술 변경만 반영한다. 기존 클라이언트의 `competitiveParty: null` 명령도 조회 응답을 유지한다. 레벨·경험치·능력치·아이템은 클라이언트 제안으로 덮어쓰지 않는다.

탐험 종료 준비는 위 경기 후 처리와 별개다. 탐험 종료 후 25초가 지나면 서버는 연결되어 있고 파티가 저장된 참가자를 준비 신호 없이도 준비 완료로 처리한다.

기준은 [서버의 방 진행 처리](src/domain.rs), [공통 시간 상수](../../packages/poke-lounge-battle/src/timing.ts), [웹의 기술 선택 마감 계산](../web/src/components/poke-lounge/runtime/game/scenes/battle-scene-move-learning.ts)을 따른다.

실시간 전송은 Rust 네이티브 WebSocket이다. 구독 시 세션/참가자/생성 회차를 확인하고 Origin, 메시지 크기, 연결 수, 입력 빈도, 보내기 제한시간을 적용한다. 지연된 수신자는 전체 스냅샷으로 복원하고 이전 연결의 이동 입력을 무제한 버퍼링하지 않는다. WebRTC는 추가하지 않았다.

ROM 자료는 기존 PostgreSQL 스키마에서 읽으며 원래 정적 데이터 해시의 JSON 속성 순서를 맞춰 검증한다. 공개 기록 조회 경로는 이식했지만 전체 기록 API 실사용 검증은 별도다. 계정 인증 비활성 정책은 유지한다.

## 공개방 수동 참가

공개방 생성·목록·직접 참가와 프런트 복구 흐름이 구현되어 있다. 현재 계약은 다음과 같다.

- `POST /poke-lounge/rooms`: `visibility: private | public`을 받으며 생략 시 `private`이다. `public`이어도 기존 공개방을 자동 탐색하지 않고 새 방을 만든다.
- `GET /poke-lounge/rooms/public`: 활성 공개방의 방 코드, 생성 회차, 상태, revision, 참가자 수, 정원, 탐험 시간, 만료 시각과 `joinable` 요약을 반환한다. 비공개·완료·폐쇄·만료 방은 제외한다.
- `POST /poke-lounge/rooms/:code/join`: 공개방 목록에서 선택한 특정 방에 직접 참가하는 기존 경로를 재사용한다.
- `POST /poke-lounge/rooms/quick-play`: 기존 호환 경로로 격리되어 있으며 공개방 목록/직접 참가 흐름이 안정된 뒤 마지막 단계에서 자동 참가 UX에 연결한다.

공개방 생성과 자동 참가는 서로 다른 동작이다. 현재 UI는 공개방 목록·새로고침·직접 참가·새 공개방 만들기를 제공하며 자동 참가를 연결하지 않는다. 목록 참가에는 `roomInstanceId`를 함께 전달하고, 정원 초과·참가 불가 경쟁 실패는 안내 후 최신 목록으로 복귀한다.

## 개발 검사

```sh
cargo fmt --all --check
cargo check --workspace --locked
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo build --workspace --release --locked
pnpm --filter @poke-lounge/battle-worker type:check
pnpm --filter @poke-lounge/web exec tsc --noEmit -p tsconfig.rust-local.json
```

컴파일·타입·린트·포맷은 개발 검사이지 플레이어 테스트를 대신하지 않는다. 실제 검증 방법은 루트 `PLAYER_TESTING.md`를 따른다. API 직접 조작, 상태 주입, 자동 플레이 루프, 단위/API/E2E 테스트 runner를 추가하거나 실행하지 않았다.
