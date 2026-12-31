# 브랜치 운영

## 브랜치 역할과 병합 흐름

| 브랜치      | 역할                     | 작업 시작 기준 | PR 대상 |
| ----------- | ------------------------ | -------------- | ------- |
| `main`      | 기능 통합·운영 배포 기준 | 최신 원격 상태 | —       |
| `feature/*` | 개별 기능·수정·문서 작업 | 최신 `main`    | `main`  |

```text
main에서 feature/<작업명> 생성 → PR: feature/* → main → 운영 배포
```

`main`에 직접 커밋하지 않는다. 브랜치 이름은 소문자 영문과 하이픈으로 작성한다. 예: `feature/tournament-experience`, `feature/fix-room-reconnect`, `feature/branch-flow-docs`. 기능·버그 수정·문서 작업 모두 같은 흐름을 사용한다.

원격 이름은 `upstream`이다. 아래 커밋·푸시·PR 생성·병합 명령과 절차는 사용자가 해당 작업을 요청한 범위에서 실행한다.

## 새 작업 시작

먼저 `git status`로 현재 브랜치와 변경을 확인한다. 진행 중인 작업이 있으면 해당 feature 브랜치에서 마무리한다. 작업 트리가 깨끗한 상태에서 최신 `main`을 기준으로 새 브랜치를 만든다.

```bash
git status --short --branch
git fetch upstream --prune
git switch main
git pull --ff-only upstream main
git switch -c feature/room-reconnect
```

`--ff-only`가 실패하면 로컬과 원격의 차이를 확인하고 해결한다. 강제 푸시나 작업 삭제로 맞추지 않는다.

## 기능 작업과 PR

1. feature 브랜치에서 작업하고 변경 범위에 맞는 개발 확인을 수행한다. 플레이 확인이 필요하면 [플레이어 테스트 지침](PLAYER_TESTING.md)을 따른다.
2. 관련 파일만 스테이징하고 목적별로 커밋한다. 커밋 제목은 `feat: 토너먼트 경험치 지급 추가`, `fix: 방 재접속 처리 수정`, `docs: 브랜치 운영 절차 정리`처럼 작성한다.
3. 요청받은 feature 브랜치를 원격에 등록한다.

   ```bash
   git push -u upstream HEAD
   ```

4. GitHub에서 base를 `main`, compare를 해당 `feature/*`로 지정해 PR을 만든다. PR에는 변경 목적, 확인한 항목, 미확인 항목을 적는다.
5. 필요한 플레이 확인을 끝낼 때까지 PR을 Draft로 둔다. 같은 저장소의 `feature/*` PR은 AI 리뷰가 GREEN이면 아래 조건에 따라 **merge commit**으로 자동 병합된다. 병합된 feature 브랜치는 GitHub에서 자동 삭제한다.
6. `main`을 갱신하고 병합된 로컬 feature 브랜치를 정리한다.

   ```bash
   git fetch upstream --prune
   git switch main
   git pull --ff-only upstream main
   git branch -d feature/room-reconnect
   ```

PR 충돌은 feature 브랜치에 최신 `upstream/main`을 병합해 해결한다. `main`에서 직접 커밋하거나 다른 작업의 미커밋 변경을 함께 스테이징하지 않는다.

`main`에 병합되면 CI의 `verify`와 `rust` 성공 후 운영 배포가 실행된다. `main`에서 CI를 수동 실행한 경우에도 배포 조건을 만족한다. 배포 조건과 실행 절차는 [Poke Lounge 문서](https://github.com/users/icecokel/projects/5)의 「배포 가이드」를 따른다.

## GitHub 저장소 설정

- 기본 브랜치와 기능 PR의 base는 `main`이다.
- 모든 PR은 merge commit으로 병합한다. squash/rebase merge와 auto-merge는 비활성화한다. merge commit을 유지하므로 linear history를 요구하지 않는다.
- `main`에는 활성 Ruleset을 적용한다. PR, 최신 브랜치 유지(Require branches to be up to date before merging), `verify`·`rust`·`pr-flow`·`ai-review` 성공, 리뷰 대화 해결을 요구한다. 승인 인원은 0명이며 관리자 우회도 허용하지 않는다. 강제 push와 브랜치 삭제는 금지한다.
- `feature/*`는 직접 push할 수 있다. 병합된 브랜치 자동 삭제를 사용한다.
- [PR 경로 검사](.github/workflows/pr-flow.yml)는 `feature/* → main`만 허용한다. PR 대상이 변경되어도 다시 검사한다.
- [PR 템플릿](.github/PULL_REQUEST_TEMPLATE.md)에 작업 목적, 변경사항, 정적 확인, 플레이 확인·미확인 항목을 기록한다.

## push 전 RED 검토

`git push` 때 [pre-push 훅](scripts/git-hooks/pre-push)이 `main`과 비교한 변경을 로컬 Claude CLI로 검토하고, RED 문제가 있으면 push를 막는다. 저장소를 복제한 뒤 한 번 설치한다. 모든 작업 트리가 함께 쓴다.

```bash
cp scripts/git-hooks/* "$(git rev-parse --git-path hooks)/"
```

- RED만 확인하며 기준은 아래 AI 리뷰와 같다. ORANGE와 최종 판정은 PR의 `ai-review`가 맡는다. 로컬 검토는 저장소의 다른 코드까지 읽고 CI는 변경 파일만 보므로 결과가 다를 수 있다.
- 어느 브랜치에서 push해도 설치한 파일만 실행하고, push하는 브랜치의 코드는 실행하지 않는다. `main`에서 `scripts/git-hooks`가 바뀌면 같은 명령으로 다시 설치한다.
- push할 커밋의 파일만 임시 폴더에 꺼내 검토한다. 커밋하지 않은 변경과 `.env` 같은 Git 제외 파일은 읽지 않고, 커밋에 든 Claude 설정도 적용하지 않는다.
- 로그인된 Claude 계정의 사용량을 쓰고 공용 API 키는 쓰지 않는다. 같은 `main`을 기준으로 한 같은 변경은 다시 검토하지 않고 이전 결과를 그대로 쓴다.
- Claude CLI가 없거나 로그인하지 않았을 때, `main`을 가져오지 못했을 때, 전체 검토가 100초를 넘기거나 diff가 120,000바이트를 넘을 때는 이유를 알리고 push를 계속한다. Claude Code 2.1.354에서 확인했으며, 필요한 옵션이 없는 버전도 이렇게 처리한다.
- 잘못된 판정이면 저장소 관리자가 판단해 `git push --no-verify`로 건너뛴다. 에이전트는 사용자가 요청하지 않으면 건너뛰지 않는다.

## AI 리뷰와 자동 병합

최초 도입 시에는 기존 필수 검사로 워크플로를 먼저 병합한다. 기본 브랜치에 워크플로가 등록된 뒤에만 Ruleset에 GitHub Actions의 `ai-review`를 필수 검사로 추가한다.

[AI 리뷰 워크플로](.github/workflows/ai-review.yml)는 `main` 대상 PR의 CI 성공 후 실행한다. 같은 저장소의 열린 `feature/*` PR만 처리하며 Draft는 제외한다. 포크의 변경은 담당자가 검토한 뒤 저장소 내 브랜치로 가져온다.

AI는 문제별 등급과 근거만 반환하고, 최종 결과는 검토 스크립트가 정한다. RED가 있으면 RED, RED 없이 ORANGE가 있거나 내용을 검토하지 않은 자동 생성 데이터가 있으면 ORANGE, 모두 없으면 GREEN이다.

| 결과      | 해당하는 경우                                                       | `ai-review` 검사  | 병합                                                |
| --------- | ------------------------------------------------------------------- | ----------------- | --------------------------------------------------- |
| 🔴 RED    | 장애, 보안, 데이터 손실, 잘못된 승패·보상, 상태 불일치, 중대한 회귀 | `failure`         | 차단. 승인할 수 없으며 코드를 수정해 push한다       |
| 🟠 ORANGE | 잠재적 버그, 컨벤션 위반, 설계·성능·유지보수 문제                   | `action_required` | 차단. 저장소 관리자가 승인한 뒤 직접 병합한다       |
| 🟢 GREEN  | RED와 ORANGE가 0건                                                  | `success`         | merge commit으로 자동 병합한다                      |
| ⚪ ERROR  | API 오류·한도 초과·시간 초과·잘못된 응답·검토 범위 초과·설정 누락   | `failure`         | 차단. 원인을 해결하고 Actions에서 검토를 재실행한다 |

AI가 볼 수 없는 코드나 작성자의 의도를 확인해 달라는 항목은 🔵 NOTE로 남긴다. 보이는 코드만으로는 변경이 올바를 때만 쓰며, 결과와 병합에 영향을 주지 않는다. 지운 이름을 쓰는 다른 파일이 남았는지, 규칙이나 속도를 일부러 바꿨는지가 예다.

다음은 확인이 더 필요해도 NOTE로 낮추지 않고 ORANGE로 남긴다.

- 변경 전에 있던 검사·오류 처리·알림·초기화·콜백 호출이 이유 설명 없이 빠지는 문제
- 주석이나 이름이 밝힌 의도와 코드의 동작이 다른 문제
- 예상과 다르면 플레이어가 저장한 진행이나 보상을 잃거나 더 진행할 수 없게 되는 문제
- 보안, 저장 데이터와 서버 메시지의 형식에 관한 문제
- 리그 엔진 리비전이나 지문이 바뀌는 변경
- 크기 한도 때문에 AI가 전체를 보지 못한 코드 파일의 문제
- 컨벤션 위반

취향 차이, 근거 없는 추측, 변경 전부터 있던 문제는 등급을 매기지 않는다.

### ORANGE 승인

1. PR의 AI 리뷰 댓글에서 문제를 검토한다. 수정이 필요하면 새 커밋을 push해 재검토를 받는다.
2. 그대로 병합해도 된다면 댓글에 표시된 `/approve-orange <40자리 커밋 SHA>`를 PR의 새 댓글로 남긴다.
3. [승인 워크플로](.github/workflows/ai-review-approve.yml)가 `ai-review`를 통과시키면 승인한 담당자가 merge commit으로 직접 병합한다.

PR 작성자는 GitHub에서 자기 PR을 승인할 수 없어 댓글 명령을 사용한다. 워크플로는 작성자의 저장소 `admin` 권한, PR 번호, 최신 커밋 SHA, 기준 `main`, 해당 커밋의 ORANGE 판정을 모두 확인한다. 댓글 수정, PR 본문, 승인 워크플로 재실행으로는 승인되지 않는다. 승인은 `ai-review` 검사만 통과시키며 나머지 필수 검사와 대화 해결 조건은 그대로 적용된다. 새 커밋을 push하면 승인은 무효가 된다.

### 판정 기록과 재실행

- 판정은 커밋의 `ai-review` 검사에 저장한다. 같은 커밋과 기준 `main`에서 다시 실행하면 API를 호출하지 않고 기존 판정을 유지한다. RED는 기준 `main`과 관계없이 유지하고, 새 커밋을 push해도 같은 브랜치의 과거 RED 커밋과 변경 내용이 같으면 다시 RED로 처리한다. ERROR만 재실행으로 다시 검토한다. 같은 커밋으로 열린 PR이 둘 이상이면 판정을 공유하지 않도록 ERROR로 처리한다.
- PR에는 AI 리뷰 댓글을 하나만 두고 최신 결과로 갱신한다. 댓글 아래 이력에 과거 판정, 승인, 관리자의 승인 거부 기록을 최근 50건까지 남긴다. 권한 없는 사용자의 명령은 Actions 실행 기록에만 남는다. 댓글은 표시용이며 검토와 승인이 동시에 끝나면 이력 한 줄이 빠질 수 있다. 이때는 커밋의 `ai-review` 검사 기록을 기준으로 한다.

### 검토 범위와 병합 절차

- 코드 작성과 AI 리뷰는 [코딩 컨벤션](CODING_CONVENTIONS.md)을 따른다. AI는 검토 시점의 `main` 문서를 읽고 위반 의견에 해당 규칙 ID를 표시한다. 문서 변경은 병합 후 다음 PR부터 적용한다. 규칙은 `## [ID] 제목`과 본문으로 작성하고, ID는 대문자로 시작해 대문자·숫자·하이픈만 사용한다.
- GitHub의 `ai-review` 환경은 배포 브랜치를 `main`으로 제한하고 Claude API 키를 `ANTHROPIC_API_KEY` 환경 secret으로 등록한다. 지출 한도는 Claude Console에서 해당 키의 워크스페이스에 설정한다. `main`의 [검토 스크립트](.github/scripts/ai-review.mjs)가 파일명과 변경 전후 문맥을 포함한 diff를 Anthropic의 Claude Opus 5.5(`claude-opus-5-5`)에 보낸다. 바이너리는 경로만 검토한다.
- 수정한 코드 파일은 변경 후 전체 내용도 함께 보낸다. 문서·데이터·생성 파일은 diff만 보낸다. 검토 스크립트의 `generatedData`에 경로를 적은 자동 생성 데이터(현재 기술 효과 좌표 `move-animations.generated.json`)는 diff도 보내지 않고 경로만 알리며, 크기 한도에도 넣지 않는다. 이 데이터가 바뀐 PR은 지적이 없어도 ORANGE로 판정해 관리자 승인을 받는다. 다른 변경 없이 이 데이터만 바꾼 PR은 ERROR로 처리한다. 합계가 600,000바이트를 넘으면 큰 파일부터 빼고, 키 형식의 문자열이 있는 파일도 뺀다. 댓글에 전체를 함께 본 파일 수를 표시한다.
- 검토 job은 [전용 lockfile](.github/scripts/package-lock.json)에 고정한 공식 SDK `@anthropic-ai/sdk`만 `npm ci --ignore-scripts`로 설치한다. SDK 버전을 올릴 때는 `.github/scripts`에서 `package.json`과 lockfile을 함께 갱신한다. 승인 워크플로는 의존성을 설치하지 않는다.
- Claude가 안전 정책으로 요청을 거부하면 Anthropic이 권장하는 대체 모델로 같은 요청을 다시 보내고(`fallbacks: "default"`), 댓글에 실제 검토한 모델을 표시한다. 대체 모델도 거부하면 ERROR로 처리한다.
- 검토 기준을 바꾸는 `CODING_CONVENTIONS.md`, `.github/workflows/`, `.github/scripts/` 변경은 GREEN이어도 담당자가 직접 병합한다.
- 공개 저장소의 소스·설정·문서 경로만 검토한다. 민감한 파일이나 diff의 키 패턴을 발견하면 전송을 멈추고, 비밀번호·토큰 할당문은 가린다. diff가 120,000바이트를 넘으면 PR을 나눈다.
- 새 경로가 필요하면 민감 정보 유무를 확인하고 검토 스크립트의 허용 목록을 별도 PR로 먼저 갱신한다. 진행 중에 취소된 검토는 Actions에서 다시 실행할 수 있다.
- 병합 직전에 PR 상태, 브랜치, 커밋과 필수 검사를 확인한다. GREEN PR에 대화가 남아 있으면 해결 후 실패한 병합 job을 다시 실행한다. 최신 `main`을 포함해야 병합할 수 있다. `main`이 바뀌었으면 최신 `main`을 feature 브랜치에 병합하고 push한다.
- Actions 기본 토큰으로 병합한 뒤 배포 대상 변경이 있으면 `main` CI를 `workflow_dispatch`로 호출한다. 병합 후 호출이 실패하면 Actions에서 `main`의 CI를 직접 실행한다. 문서와 이슈 템플릿만 바뀐 경우 배포를 생략한다.

## CI와 운영 배포 범위

- [CI](.github/workflows/ci.yml)는 `main` push와 `main` 대상 PR에서 실행한다. feature 브랜치는 PR을 열어야 검사하며, PR 없이 확인하려면 Actions에서 해당 브랜치로 CI를 수동 실행한다. `verify` job이 웹·워커·계약 정적 검사를, `rust` job이 Rust 정적 검사를 맡는다.
- 운영 배포 조건은 `main`의 push 또는 `main`에서 CI 수동 실행이다.
- CI 성공은 정적 검사·빌드 결과다. 실제 플레이 확인과 모든 버튼 확인의 완료 근거로 사용하지 않는다.
- `pr-flow`는 PR 경로만 확인한다. 운영 배포는 `main`의 CI `verify`와 `rust` 성공 후에만 실행한다.
- [보안 감사](.github/workflows/security-audit.yml)는 매주 월요일과 수동 실행 때 개발 도구를 포함한 npm·Rust 의존성 전체의 공개 취약점과, 다이제스트로 고정한 기반 이미지가 태그보다 뒤처졌는지를 확인한다. PR을 막지 않으며, 실패하면 해당 의존성이나 다이제스트를 올린다.
