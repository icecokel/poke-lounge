# Rust 게임 백엔드

구현 대조: `13f230f`와 현재 작업 트리 · 2026-10-11 KST. 전환 작업의 시작점은 `main@cfcd039`이며 아래는 현재 실행 구성을 설명한다.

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

활성 세션 상한 2시간은 탐험 시간과 독립적이다. 대기실 상한은 10분, 첫 구독 유예 15초, 재접속 유예 60초다. 종료 방 문서는 최초 종료 시각부터 완료(`completed`) 15분, 폐쇄(`closed`) 60초 보관하며 늦은 퇴장으로 기한을 연장하지 않는다. 마지막 사람이 퇴장하면 활성 방은 폐쇄하지만 이미 완료된 방은 완료 상태를 유지한다. AI 참가자·파티는 종료 문서에 남을 수 있으며 방 문서의 TTL로 정리한다. 기한에는 Redis 시각을 사용한다. 종료된 방은 다시 진행 상태로 바꾸지 않는다. 전투 턴 제한은 30초다.

첫 출발과 2·3라운드 출발 모두 전원 준비 후 3초 카운트다운으로 탐험 시간을 확정한다. 후속 라운드는 앞 토너먼트 완료 후 8초 결과 표시를 거치며 스타터를 재선택하지 않는다. 탐험 종료 후에는 별도 5초 집결 시간과 종료 준비를 확인해 토너먼트로 전환한다. 자세한 규칙은 [현재 게임 흐름](../../README.md#라운드-시작-규칙)을 따른다.

토너먼트 경험치는 경기 종료 시 서버가 한 번 정산한다. 기술 선택을 위한 다음 경기 대기는 최대 25초이며 전투 턴 제한과 별개다. 성장 결과 조회는 인증된 `GET /poke-lounge/rooms/{code}/matches/{battle}/progression-party`에서 버전 검사나 조회 명령의 커밋 없이 `progressionParty`를 반환한다. `party-snapshot` 명령에 `progressionMatchId`와 파티를 전달하면 서버가 허용된 기술 변경만 반영한다. 기존 클라이언트의 `competitiveParty: null` 명령도 조회 응답을 유지한다. 레벨·경험치·능력치·아이템은 클라이언트 제안으로 덮어쓰지 않는다. 25초가 지나거나 다음 경기가 배정됐다면 현재 파티를 반환하고 늦은 기술 선택을 반영하지 않는다. 탐험 종료 준비도 파티 저장·기술 선택 완료를 기다리며, 종료 후 최대 25초가 지나면 준비 장벽을 해제한다.

실시간 전송은 Rust 네이티브 WebSocket이다. 구독 시 세션/참가자/생성 회차를 확인하고 Origin, 메시지 크기, 연결 수, 입력 빈도, 보내기 제한시간을 적용한다. 지연된 수신자는 전체 스냅샷으로 복원하고 이전 연결의 이동 입력을 무제한 버퍼링하지 않는다. WebRTC는 추가하지 않았다.

ROM 자료는 기존 PostgreSQL 스키마에서 읽으며 원래 정적 데이터 해시의 JSON 속성 순서를 맞춰 검증한다. 공개 기록 조회 경로는 이식했지만 전체 기록 API 실사용 검증은 별도다. 계정 인증 비활성 정책은 유지한다.

## 공개방 수동 참가

공개방 생성·목록·직접 참가와 프런트 복구 흐름이 구현되어 있다. 현재 계약은 다음과 같다.

- `POST /poke-lounge/rooms`: `visibility: private | public`을 받으며 생략 시 `private`이다. `public`이어도 기존 공개방을 자동 탐색하지 않고 새 방을 만든다.
- `GET /poke-lounge/rooms/public`: 활성 공개방의 방 코드, 생성 회차, 상태, revision, 참가자 수, 정원, 탐험 시간, 만료 시각과 `joinable` 요약을 반환한다. 비공개·완료·폐쇄·만료 방은 제외한다.
- `POST /poke-lounge/rooms/:code/join`: 공개방 목록에서 선택한 특정 방에 직접 참가하는 기존 경로를 재사용한다.
- `POST /poke-lounge/rooms/quick-play`: 기존 호환 경로로 격리되어 있으며 공개방 목록/직접 참가 흐름이 안정된 뒤 마지막 단계에서 자동 참가 UX에 연결한다.

공개방 생성과 자동 참가는 서로 다른 동작이다. 현재 UI는 공개방 목록·새로고침·직접 참가·새 공개방 만들기를 제공하며 자동 참가를 연결하지 않는다. 목록 참가에는 `roomInstanceId`를 함께 전달하고, 정원 초과·참가 불가 경쟁 실패는 안내 후 최신 목록으로 복귀한다.

## 게임 이용 DAU·MAU

운영 웹은 방 신원과 별개인 익명 UUID를 브라우저 `localStorage`에 저장한다. 최초 생성 시 기존 플레이어 ID의 UUID를 이어받아 이전 로그와 같은 브라우저로 집계한다. 이후 방 신원을 지워도 이용 ID는 유지한다. 성공한 방 생성·참가·인증된 WebSocket 연결과 연결 중 30분 간격으로만 활동을 기록한다. Rust API는 UUID를 SHA-256으로 해시해 PostgreSQL의 `poke_lounge_active_visitor`에 한국 날짜별 한 행만 저장한다. 원본 UUID, IP, 방 코드, 세션 ID는 이 테이블에 저장하지 않는다. AI와 단순 페이지 방문은 제외한다.

DAU는 한국 날짜의 고유 익명 브라우저 수, MAU는 오늘을 포함한 최근 30일의 고유 익명 브라우저 수다. 같은 사람이 브라우저나 저장소를 바꾸면 다른 이용자로 계산되며, 저장소를 사용할 수 없는 브라우저는 새로고침 후 새 ID가 될 수 있다. 집계 저장 실패는 게임 진행을 막지 않고 `usage.record_failed` 로그를 남긴다.

API는 시작 시와 이후 1시간마다 만료된 인증 세션을 정리한다. 방문자 기록은 과거 DAU·MAU 이력이라 자동으로 지우지 않는다(한국 날짜·해시당 한 행이라 증가량이 작다). 리그 기록은 이 정리 대상에 포함하지 않는다.

기존 Rust API 로그에서 `socket.connected`·`socket.closed`·성공한 `room.command`·`room.command_replayed`에 유효한 플레이어 UUID가 있는 날짜만 [백필 스크립트](../../scripts/metrics/backfill-active-visitors.py)로 복원할 수 있다. 스크립트는 표준 입력의 JSON 로그 줄만 읽으므로 Docker 로그와 `api.jsonl`을 이어 붙여 넣는다. 날짜·해시별 중복을 제거하고, `--sql`을 주면 멱등 PostgreSQL 적재 SQL을 출력한다. 플레이어 ID가 없던 초기 로그와 단순 방문은 복원하지 않으므로 과거 DAU·MAU는 하한값이다. 동일한 입력을 다시 적재해도 중복 행은 추가하지 않는다.

운영 호스트에서 다음 읽기 전용 쿼리로 현재 값을 확인한다. `docker compose` 환경변수를 출력하지 않도록 PostgreSQL 컨테이너의 환경을 사용한다.

```sh
docker exec -i poke-lounge-prod-postgres-1 sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' <<'SQL'
WITH day AS (SELECT (now() AT TIME ZONE 'Asia/Seoul')::date AS today)
SELECT day.today AS as_of_kst,
       count(DISTINCT a.visitor_hash) FILTER (WHERE a.activity_date = day.today) AS dau,
       count(DISTINCT a.visitor_hash) AS mau_30d
FROM day
LEFT JOIN poke_lounge_active_visitor a
  ON a.activity_date BETWEEN day.today - 29 AND day.today
GROUP BY day.today;
SQL
```

## 서버 헬스 기록

API가 1분마다 Redis·DB·전투 워커·리그 판정·웹의 응답과 서버 메모리·부하·디스크를 확인해 `poke-lounge-runtime-logs` 볼륨의 `health/<날짜>.jsonl`에 남긴다. 재배포해도 유지되고 30일이 지난 파일은 자동으로 지운다. DB가 멈춰도 기록할 수 있게 DB에는 저장하지 않는다. API나 서버가 멈춘 동안은 "기록 없음" 구간으로 표시된다.

```sh
docker exec poke-lounge-prod-api-1 poke-lounge-api-rust health
```

현재 상태, 날짜별 확인 횟수, 문제 구간을 출력한다. 지금 이상이 있으면 종료 코드가 1이다.

## 실제 확인한 범위

`output/rust-local-play-20260916/`에 로컬 빌드·실행 로그와 브라우저 캡처를 보존했다. 실제 UI에서 비공개 방 생성 → 준비 → 스타터 선택 → 탐험 중 새로고침/같은 파티와 시간으로 복귀 → 1~3라운드 → 최종 결과 → 설정/방 나가기/확인 → 입장 화면 복귀를 확인했다.

첫 전체 경로에서 플레이어는 공동 3위·누적 135점으로 완료했다. 전투 제한시간 기본 행동이 포함돼 있으며, 이를 수동 기술 제출 성공 실적으로 세지 않았다. 모든 버튼·브라우저·다인 접속·모바일 잠금/네트워크 변경·서버 장애 복구까지 검증한 결과는 아니다. 최종 결과가 수신된 후 종료 데이터가 정리되면 연결 끊김 표시가 나타날 수 있지만 확인한 화면에서는 결과가 유지됐다.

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

## 운영 전환과 남은 검증

운영 이미지는 Rust API, TypeScript 계산 워커, Rust 연결 모드 웹으로 구성한다. 배포 게이트는 Rust `/health/ready`와 공개방 목록 경로까지 확인해 기존 Nest 런타임이 남아 있는 경우 성공으로 처리하지 않는다. 기존 PostgreSQL·Redis 볼륨과 외부 API 포트는 유지한다.

수동 기술·강제 교체·취소·중복 입력, 여러 사람이 동시에 참가하는 경우, Safari·삼성 인터넷·카카오 브라우저, 화면 잠금과 네트워크 전환, 서버/워커 재기동은 계속 운영 검증 대상이다. 배포 전 존재하던 Nest 방 상태는 Rust 전용 Redis namespace로 승계하지 않으므로 전환 이후 새 방을 기준으로 검증한다.
