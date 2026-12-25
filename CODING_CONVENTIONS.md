# Poke Lounge 코딩 컨벤션

새 코드와 변경한 부분에 적용한다. 기존 코드의 스타일만 일괄 수정하지 않는다. 설정 파일로 판정할 수 있는 항목은 해당 패키지의 포매터·린터·컴파일러 결과를 우선한다.

AI 리뷰는 위반한 규칙 ID와 변경 위치, 영향, 수정 방법을 함께 제시한다. 컨벤션 위반은 ORANGE로 분류한다. 위반이 심각한 장애나 보안 문제를 일으키고 실제 실행 경로와 피해를 설명할 수 있을 때만 RED로 올린다. 규칙에 없는 취향 차이와 변경 전부터 있던 문제는 보고하지 않는다. 병합 조건은 [AI 리뷰와 자동 병합](BRANCHING.md#ai-리뷰와-자동-병합)을 따른다.

## [FORMAT] 포맷과 정적 검사

- [Prettier 설정](.prettierrc.json)의 기본값은 들여쓰기 2칸, 줄 너비 100, 큰따옴표, 세미콜론, 후행 쉼표다. `apps/db`의 JS·TS는 줄 너비 80, 작은따옴표, 화살표 함수 인자 괄호를 적용한다. 줄 너비는 포맷 기준이며 기계적인 글자 수 제한으로 판정하지 않는다.
- 웹과 DB는 각자의 ESLint 설정을 따른다. 사용하지 않는 코드는 제거한다. 웹에서 콜백 규격상 남겨야 하는 미사용 인자는 `_event`처럼 표시한다.
- Rust는 `cargo fmt --all --check`와 `cargo clippy --workspace --all-targets --locked -- -D warnings`를 기준으로 한다. 예외가 필요하면 적용 범위를 좁히고 이유를 남긴다.

## [NAME] 파일과 식별자

- 새 웹 모듈은 `room-lobby-view.tsx`, `room-lobby-layout.module.css`처럼 기능을 드러내는 kebab-case를 쓴다. Next.js 예약 파일명, 생성 파일, 기존 공개 경로는 해당 규칙을 유지한다.
- TypeScript 변수·함수는 camelCase, 타입·React 컴포넌트는 PascalCase, 훅은 `use`로 시작한다. Rust 모듈·함수·변수는 snake_case, 타입·열거형 항목은 PascalCase다. 고정된 정책 상수는 두 언어 모두 UPPER_SNAKE_CASE를 쓴다.
- 값의 의미와 단위를 이름에 담는다. 예를 들어 `roomCode`는 입장 코드, `roomInstanceId`는 특정 방의 생성 회차다. 외부 계약의 필드명은 직렬화 경계에서 보존한다.

## [TYPE] 입력과 오류 처리

- 네트워크 응답, 저장 데이터, JSON은 경계에서 구조와 범위를 확인한 뒤 사용한다. TypeScript에서는 `unknown`에서 타입을 좁히고, Rust에서는 역직렬화 후 도메인 제약을 확인한다. 타입 단언만으로 검증을 대신하지 않는다.
- 실패 가능한 비동기 작업은 호출자가 성공·실패를 구분할 수 있게 한다. Rust에서 복구 가능한 입력 오류는 `Result`로 전달한다. 부가 작업의 실패를 무시해도 된다면 이유와 복구 방법을 남긴다.

## [LAYER] 기능 경계와 공통 규칙

- 웹의 `domain`은 입력을 직접 바꾸지 않는 규칙과 상태 변환을 맡는다. React·DOM·HTTP·저장소 구현은 밖에서 연결한다. `application`은 작업 순서, `contracts`는 데이터 계약, `presentation`은 화면에 표시할 값, `adapters`는 실행 환경 연결을 맡는다. [웹 기능 경계](apps/web/src/features/poke-lounge/README.md)
- 웹과 계산 워커가 공유하는 전투·대진·성장 규칙은 `@poke-lounge/battle`에서 가져온다. 예를 들어 전투 결과 화면은 확정된 경험치를 표시하고, 보상 계산식을 별도로 구현하지 않는다.
- 함수와 모듈은 변경 이유와 책임에 따라 분리한다. 주석은 재시도 조건, 저장 순서, 호환성처럼 코드에서 알기 어려운 이유를 설명한다.

## [STATE] 서버 상태와 재시도

- 멀티플레이의 방 상태, 승패, 점수, 라운드와 명령 처리는 Rust 서버가 확정한다. 계산 워커는 계산 결과를 반환하고 클라이언트는 서버가 확정한 상태를 표시한다. [서버 책임](apps/api-rust/README.md#책임과-안정성-규칙)
- 결과가 불확실한 같은 명령을 재시도할 때는 기존 명령 ID를 사용한다. 방 생성 회차와 버전을 확인하고, 늦게 도착한 이전 방·화면의 응답이 새 상태를 덮어쓰지 않게 한다.
- 기존 저장 데이터와 메시지에 필드가 없을 때의 처리 방식을 정한다. 스키마 변경은 배포 순서와 이전 버전의 읽기·쓰기 호환성을 확인한다.

## [TIME] 시간과 라운드 설정

- 웹과 TypeScript 워커의 게임 진행·재접속·저장·연출 시간은 [timing.ts](packages/poke-lounge-battle/src/timing.ts)에 정의하고 `@poke-lounge/battle/timing`에서 가져온다. 상수의 `_MS`는 밀리초, `_SECONDS`는 초다. 예를 들어 대전 턴 제한은 `COMPETITIVE_TURN_DEADLINE_MS`를 참조한다.
- Rust 쪽 대응 값은 [domain.rs](apps/api-rust/src/domain.rs)에서 관리한다. 공유 제한시간을 바꾸면 `pnpm check:rust-ts-constants`로 대조한다. 경험치 배율과 파티 공유율은 `round-settings.ts`에서 관리한다.
- ROM 프레임, CSS 키프레임, 개발 도구의 타임아웃은 해당 모듈에 둔다.
- `timing.ts`는 리그 엔진 지문([engine-fingerprint.json](packages/poke-lounge-battle/src/league/engine-fingerprint.json))에 들어 있어, 값을 더하거나 고치면 진행 중인 리그 도전이 무효가 된다. 리그 엔진 변경을 승인받지 않은 PR에서는 새 연출·입력 시간을 `timing.ts`에 더하지 않는다. 전투 메시지 표시 시간은 [battle-presentation.ts](packages/poke-lounge-battle/src/battle-presentation.ts)에, 한 연출이나 화면에서만 쓰는 시간은 그 모듈에 두고 이유를 주석으로 적는다. Rust와 공유하는 제한시간은 이 예외에 해당하지 않는다.

## [UI] 화면과 접근성

- 일반 화면은 [UI 키트](apps/web/src/components/poke-lounge/ui-kit/index.ts)의 버튼·패널·대화상자와 디자인 토큰을 우선 사용한다. DesignSnitch 강제 범위는 [enforcedPaths](apps/web/designsnitch-scope.mjs)를 따른다. 필드·전투의 픽셀 연출에 일반 화면 기준을 일괄 적용하지 않는다.
- 아이콘 버튼에는 동작을 설명하는 접근 가능한 이름을 제공한다. 키보드 포커스, 비활성 상태, 터치 입력을 함께 고려한다. 화면을 닫거나 교체할 때 리스너·타이머·구독을 해제한다.
- Storybook은 앱의 공통 UI 원본을 가져와 카탈로그로만 사용한다.

## [I18N] 사용자 문구

- 사용자에게 보이는 문구는 해당 기능의 번역·문구 모듈에서 관리한다. 한국어·영어·일본어의 어순과 대체 문구를 확인한다.
- 한국어 동적 이름과 숫자에는 [조사 함수](packages/poke-lounge-battle/src/battle-message-text.ts)를 재사용한다. 예를 들어 주어는 `withSubjectParticle(name)`으로 만든다. 숫자 표기는 유지하고 발음에 맞춰 조사를 고른다.

## [DATA] 생성물과 민감 정보

- 생성 데이터와 음원은 원본 설정·생성기를 함께 확인하고 해당 생성 절차로 갱신한다. 원본 ROM, 로컬 추출물, 실행 기록은 저장소의 [Git 제외 정책](.gitignore)을 따른다.
- API 키, 토큰, 비밀번호를 소스·클라이언트 번들·로그·PR 본문에 넣지 않는다. 방 코드와 세션 식별자는 캡처와 보고서에서 가린다. CI 비밀값은 필요한 환경과 단계에서만 읽는다.

## [CHECK] 변경 확인

- 변경한 영역에 맞춰 [CI](.github/workflows/ci.yml)의 포맷·린트·타입·빌드·계약·정적 자산 검사를 선택한다. 새 규칙을 추가할 때 자동으로 판정할 수 있는 부분은 기존 검사에 반영한다.
- 게임 테스트는 [플레이어 테스트 지침](PLAYER_TESTING.md)에 따라 화면을 보고 한 동작씩 직접 수행한다. 자동 테스트, 모의 데이터, 게임 상태 주입을 추가하거나 실행하지 않는다. PR에 정적 검사 결과와 직접 확인한 동작, 미확인 조건을 구분해 적는다.
