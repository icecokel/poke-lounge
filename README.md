# Poke Lounge

Poke Lounge는 같은 마을에서 포켓몬을 탐색·포획·육성하고 3라운드 챔피언십을 진행하는 브라우저형 비공식 Pokémon 팬 게임이다. 규칙·문구·연출은 한국어판 하트골드를 따르며, 기준과 예외는 [게임 정책](GAME_POLICY.md)에 있다.

게임 화면별 동작·수치·리그 규칙의 전체 설명은 비공개 GitHub Project [Poke Lounge 문서](https://github.com/users/icecokel/projects/5)의 「현재 게임 동작」에 있다. 원작과 다르게 둔 규칙은 [게임 정책](GAME_POLICY.md), 리그 규칙은 [LEAGUE.md](LEAGUE.md)를 따른다.

## 구조

| 경로                                  | 역할                                                          |
| ------------------------------------- | ------------------------------------------------------------- |
| `apps/web/src/components/poke-lounge` | React 화면, 입력, 연출, Rust 런타임 연결부                    |
| `apps/web/src/features/poke-lounge`   | 분리한 도메인·응용·표시 모델·어댑터                           |
| `apps/api-rust`                       | 운영 REST/WebSocket, 방·서버 권위 경기 상태                   |
| `apps/battle-worker`                  | Rust가 호출하는 TypeScript 전투 계산 워커                     |
| `apps/db`                             | PostgreSQL migration·ROM import 도구 (TypeORM CLI, 서버 아님) |
| `packages/poke-lounge-battle`         | Web/계산 워커가 공유하는 전투·대진·라운드 규칙                |

Redis는 방·경기·실시간 상태, 방 코드, 명령 처리 기록, 서버 소유권 임대를, PostgreSQL은 ROM 문서와 영속 스키마를 담당한다. Rust API는 계산 워커를 큐 없이 내부 HTTP로 직접 호출하고 동시 호출 수만 제한한다.

### 시간 상수

Web·TypeScript 계산 워커의 게임 진행·재접속·저장·표시/연출 시간은 `packages/poke-lounge-battle/src/timing.ts`에서 관리한다. 전투 메시지 표시 시간은 예외로 같은 폴더의 `battle-presentation.ts`에 두고, 쓰러짐·포획 볼 연출과 메시지 연속 터치 방지 시간은 사용하는 모듈에 둔다. `timing.ts`는 리그 엔진 지문에 들어 있어 값을 바꾸면 진행 중인 도전이 무효가 되기 때문이다. `@poke-lounge/battle/timing`으로 참조하고 기존 공개 상수 경로는 재내보내기로 호환한다. `*_MS`는 밀리초, `*_SECONDS`는 초다. Rust 서버의 시간은 `apps/api-rust/src/domain.rs`에 별도로 정의되어 있다. 두 정의는 `pnpm check:rust-ts-constants`로 CI에서 대조한다. 토너먼트 전 집결과 중간 결과 표시는 양쪽 모두 각각 5초이며 탐험 시간에 포함하지 않는다. 종료 방 보관은 [Rust 서버의 수명 정책](apps/api-rust/README.md#책임과-안정성-규칙)을 따르며, TypeScript의 기존 종료 방 보관 상수 60초와 구분한다. 경험치 배율과 파티 공유율은 `round-settings.ts`에서 라운드 시간 프리셋 기준으로 관리한다. ROM 프레임 데이터·CSS 키프레임과 플레이 테스트 도구 자체의 타임아웃은 각각의 모듈에 유지한다.

## 로컬 실행

Docker Desktop, Node.js 22와 pnpm 9.12.0을 준비한 뒤 저장소 루트에서 실행한다.

```bash
pnpm install --frozen-lockfile
pnpm dev:rust
```

브라우저 주소는 `http://localhost:3300/ko-KR`다. 실행기가 격리된 PostgreSQL·Redis, Rust API와 TypeScript 계산 워커를 준비하고 스키마 migration·ROM import 후 웹을 Rust 연결 모드로 실행한다. 기존 환경 파일을 복사하거나 운영 DB·Redis 설정을 바꿀 필요는 없다. 로컬 비밀번호와 워커 토큰은 Git 제외 경로 `output/rust-local/local.env`에 최초 생성하며 기존 파일과 볼륨은 유지한다.

웹에서 Ctrl+C 후 `pnpm dev:rust:stop`으로 로컬 컨테이너를 중지한다. 다른 체크아웃이 이미 3300·3011을 쓰고 있으면 `RUST_LOCAL_PROJECT=poke-lounge-rust-local-2 RUST_LOCAL_WEB_PORT=3400 RUST_LOCAL_API_PORT=3012 RUST_LOCAL_DB_PORT=35433 RUST_LOCAL_REDIS_PORT=36380 pnpm dev:rust`처럼 프로젝트명과 포트를 바꿔 나란히 띄울 수 있다(볼륨은 프로젝트별로 분리되며, 중지할 때도 같은 변수를 준다). 세부 주소·생성 파일·재실행 주의사항은 [Rust 백엔드 문서](apps/api-rust/README.md#로컬-실행)를 따른다.

`pnpm dev:rust`는 웹 개발 서버에 임시 로컬 테스트 토큰을 전달하므로 입장 화면에서 테스트 모드로 시작·계속·종료할 수 있다. 토큰은 프로세스를 다시 시작할 때 새로 생성된다. 중지해도 로컬 볼륨은 유지한다.

Rust 게임의 개발 절차는 `pnpm dev:rust`뿐이다. 운영 구성의 Docker 실행과 배포·DB 변경 주의사항은 [Poke Lounge 문서](https://github.com/users/icecokel/projects/5)의 「배포 가이드」를 따른다.

## 플레이어 테스트와 개발 확인

테스트는 실제 브라우저의 화면을 보고 플레이어처럼 한 동작씩 조작하는 방식만 허용한다. 기준은 [플레이어 직접 조작 지침](PLAYER_TESTING.md)이다. 기본 도구는 `agent-browser`이며 기존 `pnpm player:browser`는 로컬 HTTP용 대안이다. Playwright는 브라우저 API로만 사용한다. 자동 E2E·API/통합 실행기와 Storybook 실행 환경은 제거했다. 단위 검사는 루트 `pnpm test:korean-messages`(한국어 조사·현지화 문구를 `node:test`로 검사, CI 미실행)만 남아 있다. fixture·게임 상태 주입을 통한 검증은 금지한다.

모든 버튼 확인 요청에서는 화면·버튼·조건별 미검증이 남으면 전체 완료/PASS로 보고하지 않는다. 3라운드 최종 결과와 UI 퇴장까지가 전체 한 회이며 우승 여부는 조건이 아니다.

다음은 테스트가 아닌 빌드·정적 개발 확인이다. CI도 이 범위만 실행하며 성공을 플레이어 테스트 PASS로 해석하지 않는다.

```sh
pnpm lint
pnpm build
pnpm type:check:web
```

## 문서

Git에서 추적하는 기준 문서는 다음과 같다.

- [작업 지침](AGENTS.md): 에이전트 작업 시 필수 기준
- [코딩 컨벤션](CODING_CONVENTIONS.md) — 코드 작성과 AI 리뷰의 공통 기준
- [플레이어 테스트 지침](PLAYER_TESTING.md): 허용 도구·실제 조작·모든 버튼 확인·판정
- 이 README: 제품 개요·구조·로컬 실행
- [브랜치 운영](BRANCHING.md): 브랜치·PR·AI 리뷰·자동 병합·배포 범위
- [게임 정책](GAME_POLICY.md): 원작 기준과 일부러 다르게 둔 규칙, 문구 속도, 결정 기록
- [필드 레이어 규칙](FIELD_LAYERS.md): 지도 레이어의 역할·그리는 순서·구역·계절판 교체 기준
- [기능 경계](apps/web/src/features/poke-lounge/README.md): UI와 비즈니스 로직의 책임 분리
- [에이전트 브라우저 테스트](.agents/skills/poke-lounge-agent-browser-test/SKILL.md): 직접 플레이 절차·안전한 관찰

저장소에는 에이전트가 읽는 지침만 둔다. 배포 가이드·리그 운영 절차·운영 오류 추적과 정책·설계 기록은 비공개 GitHub Project [Poke Lounge 문서](https://github.com/users/icecokel/projects/5)에 초안 항목으로 있으며, `gh project item-list 5 --owner icecokel --format json`으로 읽는다. `docs/`는 Git에서 제외된 폴더로, 진행 중인 작업의 계획과 실행 기록만 둔다.

## 라이선스

Copyright (C) 2026 Poke Lounge contributors.

별도 표시가 없는 Poke Lounge 자체 작성 소스 코드는 **GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)**로 제공합니다. 적용 버전은 3으로 한정하며, 전문은 [LICENSE](LICENSE)를 참고하세요. 이 범위에는 자체 작성한 웹·API·전투 엔진 코드와 빌드·운영 스크립트가 포함됩니다.

소스 저장소는 [icecokel/poke-lounge](https://github.com/icecokel/poke-lounge)입니다. 수정판을 네트워크 서비스로 제공할 때는 AGPL 제13조에 따라 원격 이용자가 그 수정판의 대응 소스(Corresponding Source)를 무료로 받을 수 있는 방법을 눈에 띄게 제공해야 합니다. 배포 버전의 소스와 빌드·설치에 필요한 자료를 제공하고, 기존 저작권·라이선스 고지와 변경 사항을 보존하세요. 구체적인 조건은 LICENSE 전문을 따릅니다.

### 외부 코드·데이터·에셋

위 라이선스 선언은 다음 자료의 권리를 새로 부여하거나 기존 라이선스를 변경하지 않습니다.

- 외부 라이브러리와 제3자 코드에는 각 원저작자의 라이선스가 적용됩니다. 해당 코드의 저작권·라이선스 고지를 유지해야 합니다.
- Pokémon 관련 명칭·캐릭터·상표, 이미지·스프라이트·음원·폰트 및 ROM에서 추출한 자료는 자체 코드의 AGPL 적용 대상에서 제외합니다. 저장소에 포함되어 있다는 이유만으로 재사용 권한이 부여되지 않습니다.
- 출처에 사용 조건이 명시되지 않은 자료를 AGPL 또는 다른 자유 이용 라이선스가 적용된 자료로 간주하지 마세요. 개별 사용 권한과 조건은 원권리자의 고지에 따릅니다.

이 프로젝트는 비공식 팬 게임이며, 위 코드를 공개하는 것은 원권리자의 공식 승인이나 제휴를 뜻하지 않습니다.
