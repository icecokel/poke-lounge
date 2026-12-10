# 리그 운영 절차

리그 전용 운영 문서다. 기존 방·토너먼트·Redis·전투 워커 설정은 변경하지 않는다. SQL은 운영자가 검토 후 PostgreSQL `psql`에서 실행한다. 이 문서 작성 과정에서 운영 DB 작업이나 배포를 실행하지 않았다. F2의 profile·badge_battle·run_save 관련 SQL은 F2 마이그레이션 병합·적용 후 사용한다.

## SQL 실행 원칙

읽기 조회로 대상을 확인하고, 쓰기를 한 트랜잭션으로 실행한 뒤 결과를 다시 조회한다. 모든 조치에 담당자·사유·변경 전 값을 감사 표에 남긴다. 감사 표는 삭제하지 않는다. 오류가 나면 `ROLLBACK` 후 처음부터 검토한다. 잠금 순서는 season → run → badge_battle/run_save → attempt → record다. 같은 종류의 여러 행은 id 순서로 잠근다. 작업 중 다른 표나 운영 멀티플레이 스택을 조작하지 않는다.

각 예제 전에 실제 값을 설정한다. UUID는 대상 조회 결과를 그대로 사용한다. 예제 값으로 실행하지 않는다.

```sql
\set ON_ERROR_STOP on
\set operator '담당자'
\set reason '조치 사유와 내부 근거'
\set season 1
\set user '00000000-0000-0000-0000-000000000000'
```

## 1. 활성화·비활성화

GitHub 배포 설정 순서:

1. Secret `LEAGUE_JUDGE_TOKEN`을 설정한다. ASCII 32~256자이며 `BATTLE_WORKER_TOKEN`과 달라야 한다.
2. Variables `LEAGUE_SEASON1_STARTS_AT`, `LEAGUE_SEASON1_STARTERS`(중복 없는 종족 번호 3~6종), `LEAGUE_SEASON1_STARTER_LEVEL=10`을 설정한다. 시즌 1은 후보 풀로 대신 만들지 않는다.
3. `LEAGUE_STARTER_POOL`(중복 없는 종족 번호 3~60종), `LEAGUE_SETTLE_GRACE_HOURS=6`, `LEAGUE_EXP_MULTIPLIER=1.5`를 설정한다.
4. `LEAGUE_JUDGE_URL`은 API가 별도 판정 컨테이너에 연결하는 주소다. 배포 기본값은 `http://league-judge:3031`이며 다른 주소를 쓸 때만 같은 이름의 Variable을 설정한다. `LEAGUE_ENABLED=true`를 설정하고 정상 main 배포 절차를 실행한다. `COMPOSE_PROFILES`는 배포 결과에 영향이 없으며 판정 서비스 기동은 `LEAGUE_ENABLED=true`가 결정한다.
5. 배포는 profile을 비워 기존 멀티플레이 스택을 먼저 기동·대기한 뒤, `LEAGUE_ENABLED=true`일 때 판정 서비스만 별도 기동·대기한다. 판정 서비스 기동 실패는 경고만 남기고 기존 API·웹 health와 로그 확인을 계속 수행한다. 기존 `/health`·`/health/ready`·멀티플레이 화면을 확인한다. `/league/v1/status`가 200인지, `enabled: true`와 시즌 시각이 있는지 확인한다. 실패 시 `league.judge_failed`·`league.season_tick_failed`와 URL·토큰 설정을 확인한다. 리그 첫 화면 링크의 표시와 실제 진입은 브라우저로 확인한다. 배포 성공만으로 리그 활성화를 판단하지 않는다.

참고: `LEAGUE_ENABLED=True`처럼 대소문자가 다르면 GitHub 조건식은 판정 컨테이너를 기동하지만 Rust는 정확히 `true`만 받아 리그는 꺼진 채로 남으므로 소문자 `true`를 사용한다.

끄기: `LEAGUE_ENABLED`를 비우고 배포한다. `COMPOSE_PROFILES`를 비울 필요는 없으며 이 값은 판정 서비스 기동 여부를 결정하지 않는다. 리그 값이 비면 기존 서비스 목록·배포 명령은 그대로다. 프로필 서비스가 `--remove-orphans`로 제거되는지는 미확인이다. 운영 스택의 담당자가 다음 조회의 프로젝트·서비스 라벨과 컨테이너 이름을 확인한 뒤 일치하는 판정 컨테이너만 수동 중지한다. 이 명령은 compose 환경값 보간을 거치지 않는다.

```sh
docker ps --filter label=com.docker.compose.project=poke-lounge-prod --filter label=com.docker.compose.service=league-judge --format '{{.Names}}\t{{.Labels}}'
docker stop poke-lounge-prod-league-judge-1
```

끄기 후 리그 경로의 404와 진입 링크 숨김, 기존 게임 정상 진행을 확인한다. 로컬 확인에서 `poke-lounge-prod`를 사용하지 않는다.

테스트 모드는 운영 배포에 없다. 운영 테스트 계정([12장](#12-운영-테스트-계정))은 테스트 모드와 별개이며 규칙을 바꾸지 않는다. 운영 `/league`에 "테스트 모드" 표시줄이나 테스트 계정 버튼이 보이거나, `docker logs`로 확인한 API·판정 서비스(`poke-lounge-prod-league-judge-1`) 로그에 `league.test_mode_on`·`league.test_mode_mismatch` 또는 `league.judge.failed`의 `code: test-mode-config`가 있으면 `LEAGUE_ENABLED`를 비워 재배포하고 원인을 확인한다. 테스트 스택에서 운영 스택을 건드리지 않는다.

## 2. 시즌 일정

사천왕 4명과 챔피언을 모두 이기면 해당 플레이어의 시즌 기록을 새 파티로 저장한다. 공개 순위와 시즌 정산은 `accept_seq DESC`(최근 완주 순)로 정한다. 1위는 챔피언, 2~5위는 사천왕이며 빈자리는 최초 NPC가 원작 서열대로 채운다. 플레이어가 다시 완주하면 같은 시즌의 기존 기록을 교체하고 1위에 오른다. 게스트도 순위에 포함하며 운영 테스트 계정은 개인 기록만 저장한다. `score` 열과 API 필드는 기존 클라이언트와의 호환을 위해 유지한다.

재입장은 계정과 시즌별로 마지막 유효한 도전의 DB 입장 시각(`entered_at`)에서 480분 뒤에 가능하다. `void(engine_retired)`는 제외한다. 같은 `entry_key`로 다시 보내거나 진행 중 도전을 이어 할 수 있다. `me.nextEntryAtMs`는 재입장 시각(밀리초, 제한이 끝났거나 없으면 `null`)을 반환한다. 새 입장 요청이 제한에 걸리면 409 `LEAGUE_ENTRY_COOLDOWN`과 `retryAtMs`·`retryAfterMs`를 반환한다.

격리 로컬의 `pnpm dev:rust --league-test`에서만 `LEAGUE_TEST_ENTRY_COOLDOWN_MINUTES`로 1~480분을 지정할 수 있다. 입장 기록과 배지 수 제약을 그대로 사용하므로 스키마 변경은 필요 없다.

프리리그에서 `POST /league/v1/guest`로 로그인 없이 시작할 수 있다. 열린 미정산 시즌이 `open_ended=true`일 때만 허용하며 정식 시즌·리그 비활성화에서는 거부한다. 게스트는 `poke_lounge_user.is_guest=true`이고 외부 제공자 연결이 없다. 기존 `pl_session`(30일, HttpOnly·SameSite=Lax, HTTPS 환경 Secure)을 사용하며 유효한 세션이 있으면 새 사용자를 만들지 않는다. 진행은 서버에 자동 저장되며, 이어하기 코드를 받아 두면 브라우저 데이터 삭제·로그아웃·만료 뒤나 다른 기기에서도 최신 진행으로 이어 할 수 있다. Discord 로그인은 별도 계정 진행으로 전환되며 게스트 진행 이전 기능은 없다. 게스트 기록은 순위에 포함하며 운영 테스트 계정의 제외 정책은 그대로다.

생성은 신뢰 프록시 설정(`RUST_API_TRUSTED_PROXIES`)으로 판별한 IP당 최근 1시간 20개(통신사 공유 IP·학교망 고려), 전체 최근 1시간 500개로 제한한다. 한 DB 트랜잭션의 advisory lock으로 여러 API 인스턴스에서도 합산한다. `poke_lounge_guest_creation`에는 IP의 SHA-256과 생성 시각을 보관하고, 생성 시와 기존 시간별 정리 작업에서 1시간 지난 행을 지운다. 원시 IP는 저장·로그하지 않는다. 게스트 요청은 허용 Origin과 빈 JSON 객체가 필수다. `/auth/me`는 `user.isGuest`·`guestAllowed`, 리그 `status`는 `isGuest`·`guestAllowed`, 리그 `me`는 `user.isGuest`를 반환한다. 만료 세션은 기존 정리 작업의 대상이며 게스트 사용자 자체는 프리리그 중 자동 삭제하지 않는다.

이어하기 코드는 계정 열쇠이며 체크포인트가 아니다. 열린 프리리그의 로그인한 게스트만 `POST /league/v1/guest/code`에 빈 JSON 객체를 보내 발급한다. OS 암호학적 난수로 혼동 문자를 뺀 대문자·숫자 12자(60비트)를 만들고 `XXXX-XXXX-XXXX`로 한 번만 표시한다. `poke_lounge_user.resume_code_hash`에는 SHA-256 해시만 저장하며 부분 유니크 인덱스로 보호한다. 재발급하면 예전 코드는 즉시 무효다. 리그 `me.user.hasResumeCode`는 발급 여부만 알려 주고 원문·해시는 반환하지 않는다. 화면을 떠나면 원문을 다시 볼 수 없으며 세션과 코드를 모두 분실하면 복구할 수 없다.

`POST /league/v1/guest/resume`의 JSON `{code}`는 대문자화하고 하이픈·공백을 제거해 조회한다. 프리리그에서 일치하는 게스트에게 새 30일 세션을 발급하며, 요청에 있던 세션은 계정 종류와 관계없이 같은 트랜잭션에서 삭제한다(계정·진행 자체는 삭제하지 않는다). 두 코드 경로 모두 게스트 시작과 같은 정확한 허용 Origin 검사를 한다. 잘못된 코드·형식·정식 시즌은 동일한 404 오류이며, 신뢰 프록시 기준 IP당 최근 1시간 실패 10회 뒤에는 429와 `Retry-After`·`retryAfter`(초)·`retryAfterMs`를 반환한다. IP별 DB advisory lock으로 여러 인스턴스에서 합산하며 성공은 실패 횟수를 지우지 않는다. `poke_lounge_guest_resume_failure`에는 IP SHA-256과 시각만 남기고 1시간 지난 행은 해당 IP 요청과 기존 시간별 정리에서 삭제한다. 코드 원문·해시는 성공·실패 로그에 남기지 않는다. 정식 시즌에는 발급·입력 UI를 숨기고 두 경로를 거부하며, 정식 시즌 초기화 때 게스트 사용자와 함께 코드를 무효화한다.

현재 운영 시즌 1(시작 `2026-11-02T00:00:00+09:00`)은 **프리리그 · 마감 없음**이다. `1795651200000-open-ended-pre-league` 마이그레이션은 `open_ended boolean NOT NULL DEFAULT false`를 추가하고, 이미 존재하는 `id=1 AND settled_at IS NULL` 행의 `open_ended`만 `true`로 바꾼다. 다른 행·표의 게임 데이터와 기존 `closes_at=2026-11-29T18:00:00+09:00`·`settle_deadline=2026-11-30T00:00:00+09:00`는 보존한다. 배포 migrate 단계에서 한 번 적용하며 수동 운영 SQL은 필요 없다.

`open_ended=true`이면 보존된 마감·대기 기한을 사용하지 않는다. 시즌 틱은 다음 계획 확인·마감 경고·정산·다음 시즌 생성을 건너뛰고, 성장 시작·발급·배지·리그 입장·진행 중 도전 제출·포기·갱신은 마감 때문에 막히거나 만료되지 않는다. 기존 엔진 변경에 따른 도전 무효화 규칙은 그대로다. API `status`·`me`·`standings`의 `season`에는 `openEnded`와 한·영·일 `displayName`이 있으며, 프리리그의 `closesAtMs`·`settleDeadlineMs`는 `null`이다. 프리리그에는 최종 순위와 명예의 전당을 확정하지 않는다.

새 DB 부트스트랩·다음 시즌 생성은 `open_ended=false`가 기본이다. 마이그레이션을 적용한 뒤 빈 시즌 표에서 새로 생성하는 시즌 1도 정식 시즌이다. 테스트 모드와 `LEAGUE_DEV_SEASON_MINUTES`의 짧은 시즌도 기존 마감을 유지한다. 아래 일정은 **정식 시즌에만** 적용한다. 마이그레이션 `down()`은 열만 제거하므로 이전 서버로 되돌리면 보존된 마감이 다시 유효해진다. 프리리그 롤백은 리그를 끈 상태에서 검토한다.

| 시점              | KST 일정                                                     |
| ----------------- | ------------------------------------------------------------ |
| 첫 시작           | 지정한 월요일 00:00                                          |
| 마감              | 시작 후 27일 18시간, 일요일 18:00                            |
| 진행 중 도전 대기 | 기본 최대 6시간, 월요일 00:00까지                            |
| 정산              | 마감 후 진행 중 도전이 없거나 대기 기한이 지난 뒤 첫 60초 틱 |
| 다음 시작         | 이전 마감 + 6시간과 정산 시각 중 늦은 시각                   |
| 다음 마감         | 예정 시작 + 27일 18시간(정산 지연에도 달력 유지)             |

첫 시작 예: `2026-11-02T00:00:00+09:00`. DB가 KST 월요일 00:00 정렬을 검사한다. 맞지 않으면 `league.season1_misaligned`, 시즌은 미생성이다. 환경값을 고쳐 재배포한다. `LEAGUE_SETTLE_GRACE_HOURS`는 대기 기한만 바꾸며 다음 시즌 예정 시작의 고정 6시간과는 별개다.

격리 로컬에서만 `LEAGUE_DEV_SEASON_MINUTES=N`(정수 10~10080)을 사용할 수 있다. 시즌 길이는 N분, 대기·다음 시작 간격은 `max(1, floor(N/10))`분이며 월요일 정렬 검사를 생략한다. `league.dev_season_override` 경고를 확인하고 실제 사용값을 플레이 검증 보고서에 기록한다. 운영 compose·배포에는 이 변수를 전달하지 않는다. 로컬 경험치 상향도 격리 환경에만 적용하며 게임 상태를 주입하지 않는다.

## 3. 다음 시즌 스타터 입력

마감 72시간 전까지 다음 시즌 계획을 넣는다. 종족 1–493, 3–6종, 중복 없음, 레벨 1~100(기본 10). 진화 전 단계 종족을 권장한다. 후보 풀은 배포 변수 `LEAGUE_STARTER_POOL`의 쉼표 목록이다. 풀 변경은 재배포가 필요하며 정산 직후 반영을 권장한다. 계획이 있으면 풀보다 우선한다. 무효 계획은 풀로 우회하지 않고 수정 때까지 정산을 기다린다.

먼저 조회한다. 아래 `next_season`은 현재 정산 안 된 시즌 + 1이다.

```sql
\set next_season 2
SELECT id, settled_at, closes_at FROM poke_lounge_league_season ORDER BY id;
SELECT * FROM poke_lounge_league_season_plan WHERE season_id = :next_season;
```

신규 입력(이미 계획이나 시즌이 있으면 오류로 중단):

```sql
BEGIN;
SELECT id FROM poke_lounge_league_season WHERE id = :next_season - 1 FOR UPDATE;
CREATE TEMP TABLE league_plan_target ON COMMIT DROP AS
  SELECT :next_season::integer AS id;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM poke_lounge_league_season s, league_plan_target t
                 WHERE s.id = t.id - 1 AND s.settled_at IS NULL)
     OR EXISTS (SELECT 1 FROM poke_lounge_league_season s, league_plan_target t WHERE s.id = t.id) THEN
    RAISE EXCEPTION '시즌이 이미 생성되었거나 이전 시즌이 없음';
  END IF;
END $$;
INSERT INTO poke_lounge_league_audit (operator, action, season_id, reason, before)
VALUES (:'operator', 'season_plan', :next_season, :'reason', NULL);
INSERT INTO poke_lounge_league_season_plan
  (season_id, starter_species_ids, starter_level, note, created_by)
VALUES (:next_season, ARRAY[1,4,7]::smallint[], 10, '운영자 지정', :'operator');
COMMIT;
SELECT * FROM poke_lounge_league_season_plan WHERE season_id = :next_season;
```

수정은 이전 시즌이 아직 정산되지 않았을 때만 한다. 아래의 후보·레벨을 실제 계획으로 바꾼다.

```sql
BEGIN;
SELECT id FROM poke_lounge_league_season WHERE id = :next_season - 1 FOR UPDATE;
INSERT INTO poke_lounge_league_audit (operator, action, season_id, reason, before)
SELECT :'operator', 'season_plan', p.season_id, :'reason', to_jsonb(p)
FROM poke_lounge_league_season_plan p
JOIN poke_lounge_league_season s ON s.id = p.season_id - 1
WHERE p.season_id = :next_season AND s.settled_at IS NULL;
UPDATE poke_lounge_league_season_plan p
SET starter_species_ids = ARRAY[152,155,158]::smallint[], starter_level = 10,
    note = '계획 수정', created_by = :'operator'
FROM poke_lounge_league_season s
WHERE p.season_id = :next_season AND s.id = p.season_id - 1 AND s.settled_at IS NULL;
COMMIT;
SELECT * FROM poke_lounge_league_season_plan WHERE season_id = :next_season;
```

수정 결과가 0행이면 이미 정산됐거나 계획이 없으므로 신규 입력 절차와 현재 시즌부터 다시 확인한다.

마감 72시간 이내 계획이 없으면 `league.season_plan_missing`이 시간당 한 번 나온다. 정산 시 계획이 없으면 풀에서 무작위 3종을 선택한다. 풀도 없거나 무효이면 10분마다 같은 경고를 남기며 `closing`에 머문다. 풀 형식 오류는 `league.starter_pool_invalid`, 계획 중복 등은 `league.season_plan_invalid`다.

```sql
SELECT id, starter_source, starter_seed, starter_species_ids, starter_level
FROM poke_lounge_league_season ORDER BY id DESC LIMIT 2;
```

자동 선택은 `starter_source='pool'`, 부호 있는 64비트 `starter_seed`를 남기며 `league.season_starters_from_pool` 로그에도 기록한다. 자동 조치는 감사 표에 쓰지 않는다. 당시 배포 풀·직전 시즌 묶음·시드를 아래 오프라인 계산에 넣으면 결과를 재현할 수 있다. 시드는 JS Number로 바꾸지 않고 문자열에서 BigInt로 읽는다. DB·API 호출이나 플레이 판정 용도가 아니다.

```js
const pool = [1, 4, 7, 152, 155, 158]; // 당시 LEAGUE_STARTER_POOL
const previous = [1, 4, 7];
let state = BigInt.asUintN(64, BigInt("0")); // starter_seed의 정확한 십진 문자열
let ids = pool.filter(id => !previous.includes(id));
if (ids.length < 3) ids = [...pool];
ids.sort((a, b) => a - b);
for (let i = ids.length - 1; i > 0; i--) {
  state = BigInt.asUintN(64, state + 0x9e3779b97f4a7c15n);
  let z = state;
  z = BigInt.asUintN(64, (z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n);
  z = BigInt.asUintN(64, (z ^ (z >> 27n)) * 0x94d049bb133111ebn);
  z ^= z >> 31n;
  const j = Number(z % BigInt(i + 1));
  [ids[i], ids[j]] = [ids[j], ids[i]];
}
console.log(ids.slice(0, 3).sort((a, b) => a - b));
```

## 4. 정산 확인

정상 로그 순서: `league.settle_waiting`(진행 중 도전이 있으면 10분 간격) → `league.season_settled` → `league.season_created` → 풀 사용 시 `league.season_starters_from_pool`. 마지막 세 이벤트는 성공한 인스턴스에서만 남는다. 동시 인스턴스는 시즌 행 잠금과 미정산 시즌 1개 고유 인덱스로 한 번만 정산한다.

```sql
SELECT id, starts_at AT TIME ZONE 'Asia/Seoul' AS starts_kst,
       closes_at AT TIME ZONE 'Asia/Seoul' AS closes_kst,
       settle_deadline AT TIME ZONE 'Asia/Seoul' AS deadline_kst, settled_at,
       starter_source, starter_seed, starter_species_ids
FROM poke_lounge_league_season ORDER BY id DESC LIMIT 2;
SELECT * FROM poke_lounge_league_hall_of_fame WHERE season_id = :season ORDER BY position;
SELECT final_rank, count(*) FROM poke_lounge_league_record
WHERE season_id = :season GROUP BY final_rank ORDER BY final_rank;
SELECT status, close_reason, count(*) FROM poke_lounge_league_run
WHERE season_id = :season GROUP BY status, close_reason;
```

정산 시즌의 명예의 전당은 NPC를 포함해 5행, 기록의 `final_rank`는 1부터 연속, 열린 run은 0개다. 정산은 남은 도전 만료·명예의 전당·최종 순위·run 닫기·다음 시즌 생성을 같은 트랜잭션으로 처리한다. SQL 조회는 운영 진단이며 플레이어 테스트 통과 근거가 아니다.

## 5. 엔진·규칙 변경 배포

리그 엔진 리비전·경험치 배율·관장 레벨 계획·리그 AI는 정산 직후부터 다음 시즌 첫 리그 입장 전 사이에 배포한다. 첫 시즌은 공용 AI를 사용한다. 마감 직후 정산하면 예정 시작까지 최대 6시간이 있다. 대기 기한까지 정산이 늦어졌다면 새 시즌이 바로 시작하더라도 성장 초기화 후 8배지를 모아 첫 입장을 하기 전까지가 변경 구간이다. 첫 입장 유무는 다음 조회로 확인한다.

```sql
SELECT season_id, count(*), min(entered_at) FROM poke_lounge_league_attempt
WHERE season_id = :next_season GROUP BY season_id;
```

이 구간 밖 긴급 배포는 T7에 의해 진행 중 도전이 접근 시 `void(engine_retired)`가 된다. 배지와 성장은 유지되고 이 도전은 재입장 제한에서 제외된다. 이전 서버에서 입장할 때 배지를 소모한 상태로 진행 중이던 도전은 종료 시 입장에 필요했던 배지 수를 복구한다. 진행 중 배지전도 접근 시 `void`로 처리하며 새로 도전한다. 배포 후 `/league/v1/status`의 `engineVersion`을 확인한다(health 캐시 최대 60초). 멀티플레이 배포를 리그 때문에 막지 않는다.

## 6. 부정 의심 검토(읽기만)

운 통계와 같은 시드 대비 급소 횟수를 확인한다. 공개 시드로 미리 계산할 수 있는 위험은 있으며 첫 시즌 판단 기준은 사람이 정한다. 통계만으로 자동 제재하지 않는다.

```sql
SELECT r.user_id, r.attempt_id, r.score,
       sum((m.measure->'luck'->>'critsFor')::integer) AS crits_for,
       sum((m.measure->'luck'->>'critsAgainst')::integer) AS crits_against,
       sum((m.measure->'luck'->>'missesFor')::integer) AS misses_for,
       sum((m.measure->'luck'->>'missesAgainst')::integer) AS misses_against
FROM poke_lounge_league_record r JOIN poke_lounge_league_match m ON m.attempt_id = r.attempt_id
WHERE r.season_id = :season GROUP BY r.user_id, r.attempt_id, r.score
ORDER BY crits_for DESC;
SELECT a.match_seeds->m.match_index AS seed, m.match_index, a.id,
       m.measure->'luck' AS luck, m.inputs
FROM poke_lounge_league_attempt a JOIN poke_lounge_league_match m ON m.attempt_id = a.id
WHERE a.season_id = :season ORDER BY (a.match_seeds->m.match_index)::text, m.match_index, a.id;
SELECT a.id, a.entered_at, a.composition, r.checkpoint,
       mon.id AS mon_id, mon.species_id, mon.level, mon.minted_at
FROM poke_lounge_league_attempt a JOIN poke_lounge_league_run r ON r.id = a.run_id
JOIN poke_lounge_league_mon mon ON mon.run_id = r.id
WHERE a.season_id = :season AND a.user_id = :'user'::uuid ORDER BY mon.minted_at;
SELECT id, checkpoint, created_at, updated_at FROM poke_lounge_league_run
WHERE season_id = :season AND user_id = :'user'::uuid ORDER BY created_at;
SELECT b.id, b.badge_index, b.status, b.claim, b.measure, b.created_at, b.finished_at
FROM poke_lounge_league_badge_battle b JOIN poke_lounge_league_run r ON r.id = b.run_id
WHERE r.season_id = :season AND b.user_id = :'user'::uuid ORDER BY b.created_at;
```

`run.checkpoint`는 마지막 승인 값만 보관한다. 과거 체크포인트 전체 이력은 현재 스키마에 없으므로 복원할 수 없다. 배지전의 `claim`·시각과 발급 기록·입장 구성으로 남은 구간만 검토하며 이 한계를 기록한다. 서버 세이브도 마지막 사본 하나다.

## 7. 기록 무효화·정산 후 명예의 전당 수정

먼저 대상의 현재 완주 기록과 원 도전을 조회한다. 플레이어당 최근 완주 기록 1건만 저장하므로 삭제한 사람의 이전 완주 기록은 복원되지 않는다. 다른 사람의 과거 `best_rank`는 실제 도달값이므로 낮추지 않는다.

```sql
SELECT * FROM poke_lounge_league_record WHERE season_id = :season AND user_id = :'user'::uuid;
SELECT a.* FROM poke_lounge_league_attempt a JOIN poke_lounge_league_record r ON r.attempt_id = a.id
WHERE r.season_id = :season AND r.user_id = :'user'::uuid;
SELECT * FROM poke_lounge_league_hall_of_fame WHERE season_id = :season ORDER BY position;
```

같은 트랜잭션에서 원 도전을 무효화하고 순위를 다시 계산한다. 정산된 시즌이면 `final_rank`와 명예의 전당도 함께 고친다. 원본은 감사 표의 `before`에 남긴다.

```sql
BEGIN;
SELECT id FROM poke_lounge_league_season WHERE id = :season FOR UPDATE;
SELECT id FROM poke_lounge_league_run WHERE season_id = :season ORDER BY id FOR UPDATE;
SELECT id FROM poke_lounge_league_attempt WHERE season_id = :season ORDER BY id FOR UPDATE;
SELECT user_id FROM poke_lounge_league_record WHERE season_id = :season ORDER BY user_id FOR UPDATE;
CREATE TEMP TABLE league_removed ON COMMIT DROP AS
  SELECT * FROM poke_lounge_league_record WHERE season_id = :season AND user_id = :'user'::uuid;
INSERT INTO poke_lounge_league_audit (operator, action, season_id, user_id, attempt_id, reason, before)
SELECT :'operator', 'record_void', season_id, user_id, attempt_id, :'reason', to_jsonb(r)
FROM league_removed r;
INSERT INTO poke_lounge_league_audit (operator, action, season_id, user_id, attempt_id, reason, before)
SELECT :'operator', 'attempt_void', a.season_id, a.user_id, a.id, :'reason', to_jsonb(a)
FROM poke_lounge_league_attempt a JOIN league_removed r ON r.attempt_id = a.id;
DELETE FROM poke_lounge_league_record r USING league_removed d
WHERE r.season_id = d.season_id AND r.user_id = d.user_id;
UPDATE poke_lounge_league_attempt a SET status = 'void', fail_reason = 'moderated',
  finished_at = COALESCE(a.finished_at, now()), updated_at = now()
FROM league_removed r WHERE a.id = r.attempt_id;
UPDATE poke_lounge_league_season SET standings_rev = standings_rev + 1
WHERE id = :season AND EXISTS (
  SELECT 1 FROM league_removed
  WHERE user_id NOT BETWEEN 'a9e70000-0000-4000-8000-000000000000'::uuid AND 'a9e70000-0000-4000-8000-0000000000ff'::uuid
);
CREATE TEMP TABLE league_ranked ON COMMIT DROP AS
  SELECT r.*, row_number() OVER (ORDER BY accept_seq DESC) AS position
  FROM poke_lounge_league_record r WHERE season_id = :season
    AND user_id NOT BETWEEN 'a9e70000-0000-4000-8000-000000000000'::uuid AND 'a9e70000-0000-4000-8000-0000000000ff'::uuid;
INSERT INTO poke_lounge_league_audit (operator, action, season_id, user_id, reason, before)
SELECT :'operator', 'record_void', r.season_id, r.user_id, :'reason', to_jsonb(r)
FROM poke_lounge_league_record r JOIN league_ranked k USING (season_id, user_id)
WHERE EXISTS (SELECT 1 FROM league_removed) AND
  (k.position <= 5 OR EXISTS (SELECT 1 FROM poke_lounge_league_season s WHERE s.id = :season AND s.settled_at IS NOT NULL));
UPDATE poke_lounge_league_record r
SET best_rank = CASE WHEN k.position <= 5 THEN LEAST(r.best_rank, k.position)::smallint ELSE r.best_rank END,
    final_rank = CASE WHEN s.settled_at IS NOT NULL THEN k.position::smallint ELSE r.final_rank END
FROM league_ranked k, poke_lounge_league_season s
WHERE r.season_id = k.season_id AND r.user_id = k.user_id AND s.id = r.season_id
  AND EXISTS (SELECT 1 FROM league_removed);
INSERT INTO poke_lounge_league_audit (operator, action, season_id, reason, before)
SELECT :'operator', 'hall_fix', :season, :'reason',
       COALESCE((SELECT jsonb_agg(to_jsonb(h) ORDER BY position) FROM poke_lounge_league_hall_of_fame h WHERE season_id = :season), '[]'::jsonb)
FROM poke_lounge_league_season WHERE id = :season AND settled_at IS NOT NULL
  AND EXISTS (SELECT 1 FROM league_removed);
DELETE FROM poke_lounge_league_hall_of_fame h USING poke_lounge_league_season s
WHERE h.season_id = s.id AND s.id = :season AND s.settled_at IS NOT NULL
  AND EXISTS (SELECT 1 FROM league_removed);
INSERT INTO poke_lounge_league_hall_of_fame (season_id, position, kind, user_id, npc_key, display_name, score, public_party)
SELECT k.season_id, k.position::smallint, 'player', k.user_id, NULL, k.display_name, k.score, k.public_party
FROM league_ranked k JOIN poke_lounge_league_season s ON s.id = k.season_id
WHERE k.position <= 5 AND s.settled_at IS NOT NULL AND EXISTS (SELECT 1 FROM league_removed);
WITH npc AS (
  SELECT s.id, n.value, row_number() OVER (ORDER BY (n.value->>'order')::integer) AS n
  FROM poke_lounge_league_season s CROSS JOIN LATERAL jsonb_array_elements(s.npc_seeds) n(value)
  WHERE s.id = :season AND s.settled_at IS NOT NULL
), players AS (SELECT count(*) AS n FROM league_ranked WHERE position <= 5)
INSERT INTO poke_lounge_league_hall_of_fame (season_id, position, kind, user_id, npc_key, display_name, score, public_party)
SELECT npc.id, (players.n + npc.n)::smallint, 'npc', NULL, value->>'npcKey', value->>'displayName', 0, value->'publicParty'
FROM npc, players WHERE npc.n <= 5 - players.n AND EXISTS (SELECT 1 FROM league_removed);
COMMIT;
SELECT user_id, score, best_rank, final_rank FROM poke_lounge_league_record
WHERE season_id = :season ORDER BY accept_seq DESC;
SELECT * FROM poke_lounge_league_hall_of_fame WHERE season_id = :season ORDER BY position;
SELECT * FROM poke_lounge_league_audit WHERE season_id = :season ORDER BY id DESC LIMIT 20;
```

## 8. 닉네임 강제 변경

NFC로 정규화한 2–12자 이름을 정한다. 허용 문자: 한글 완성형, ASCII 영문·숫자, 히라가나 U+3041–U+3096, 가타카나 U+30A1–U+30FA·U+30FC, `_`. 공백·자모·결합 문자는 불가하다. NPC·관장 이름과 `NPC`, `운영자`, `관리자`, `admin`, `system`은 예약어다. 비교 키는 ASCII A–Z만 a–z로 바꾼다. 과거 기록·명예의 전당 이름은 바꾸지 않는다.

```sql
\set nickname '새트레이너'
SELECT * FROM poke_lounge_league_profile WHERE user_id = :'user'::uuid;
SELECT * FROM poke_lounge_league_profile
WHERE nickname_key = translate(:'nickname', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz');
BEGIN;
SELECT user_id FROM poke_lounge_league_profile WHERE user_id = :'user'::uuid FOR UPDATE;
CREATE TEMP TABLE league_nickname ON COMMIT DROP AS SELECT :'nickname'::text AS value;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM league_nickname WHERE char_length(value) NOT BETWEEN 2 AND 12
             OR value <> normalize(value, NFC)
             OR value COLLATE "C" !~ '^[가-힣A-Za-z0-9ぁ-ゖァ-ヺー_]+$'
             OR translate(value, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') IN ('npc','운영자','관리자','admin','system'))
     OR EXISTS (SELECT 1 FROM league_nickname v, poke_lounge_league_season s,
                LATERAL jsonb_array_elements(s.npc_seeds || s.badge_npcs) n
                WHERE translate(v.value, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') =
                      translate(n->>'displayName', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz')) THEN
    RAISE EXCEPTION '허용되지 않은 닉네임';
  END IF;
END $$;
INSERT INTO poke_lounge_league_audit (operator, action, user_id, reason, before)
SELECT :'operator', 'nickname_reset', user_id, :'reason', to_jsonb(p)
FROM poke_lounge_league_profile p WHERE user_id = :'user'::uuid;
UPDATE poke_lounge_league_profile
SET nickname = :'nickname', nickname_key = translate(:'nickname', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), updated_at = now()
WHERE user_id = :'user'::uuid;
COMMIT;
SELECT * FROM poke_lounge_league_profile WHERE user_id = :'user'::uuid;
```

고유 키 충돌은 트랜잭션 전체를 실패시킨다. 이후 일반 이름 변경에는 마지막 갱신부터 7일 제한이 적용된다.

## 9. 장애 대응

리그 저장 진단은 JSON 로그의 `event`로 찾는다. `league.save`(info)는 `run`, 반영된 `rev`, 저장 데이터 `size`(바이트), `base_rev`, `client_rev`, `trigger`, `keepalive`, `client_skew_ms`(서버 수신 처리 시각에서 클라이언트 `savedAtMs`를 뺀 값), `writer`(앞 8자), `dirty_age_ms`(브라우저에서 변경이 미저장으로 남은 시간)를 기록한다. `league.save_conflict`(warn)는 `run`, `base_rev`, `current_rev`, `trigger`, `writer`를, `league.save_load`(info)는 `run`, `rev`, `size`(저장이 없으면 각각 0)를 기록한다. `league.save_rejected`(warn)는 `run`, `code`, `size`, `trigger`를 기록하며 데이터 크기를 구할 수 없는 요청은 제공된 `Content-Length`를 사용한다. 계기는 `checkpoint`, `hidden`, `pagehide`, `freeze`, `unmount`, `retry`, `resolve`이며 그 외는 `unknown`이다. 클라이언트가 제공하지 않은 선택적 진단값은 생략하며, 개인정보·저장 내용·토큰·전체 writerId는 기록하지 않는다.

- 판정 장애: `league.settle_judge_unavailable`·`league.judge_failed` 확인. 입장·제출·발급·배지전은 503이거나 인증/계약 오류 시 500이 될 수 있다. 기존 `/health/ready`와 일반 방 생성·전투를 별도로 확인한다. 리그는 전용 DB 연결·판정 허가를 쓰고 Redis·기존 전투 워커를 쓰지 않는다.
- 리그 DB 장애: `league.db_unavailable` 확인. 전체 API를 리그 때문에 재기동하기 전에 리그 연결·마이그레이션을 점검한다. 기존 게임은 별도 연결을 쓴다.
- 정산 정지: 계획 없음+풀 없음(`league.season_plan_missing`), 무효 계획(`league.season_plan_invalid`), 판정 장애, 도전 대기(`league.settle_waiting`)를 구분한다. 계획 추가나 판정 복구 후 다음 60초 틱에 재시도한다. 잠금 충돌은 한 번 재시도하며 트랜잭션은 부분 반영되지 않는다.
- 장시간 중단: 재기동 첫 틱에서 정산한다. 다음 시즌은 정산 시각과 예정 시각 중 늦은 시각에 시작하고 마감은 달력을 유지한다. 정상 캘린더보다 27일 18시간 이상 늦으면 다음 시즌 마감이 시작보다 앞서 CHECK가 실패할 수 있다.

마지막 경우만 아래 `season_manual` 절차로 미정산 시즌의 기준 마감을 운영자가 이미 지난 일요일 18:00으로 재설정한다. 다음 예정 시작은 그 뒤 월요일 00:00이며 실제 시작은 정산 완료까지 미룬다. 복구 마감은 현재 이하이고 다음 시즌 마감은 현재보다 뒤여야 한다. 미래 마감을 넣어 끝난 시즌을 다시 열거나 T5 일부를 수동 실행하지 않는다. 이 조치로 기존 도전 대기 기한도 바뀌므로 실행 전 대상 도전을 검토하고 사유에 기록한다. 계획을 먼저 준비하며, 적용 후 정산은 정상 T5가 수행한다. 운영 설정의 grace가 6이 아니면 SQL의 6시간 대기 기한도 그 설정에 맞춘다.

```sql
\set recovery_close '2026-11-29T18:00:00+09:00'
SELECT *, now() AS db_now FROM poke_lounge_league_season WHERE id = :season;
SELECT id, status, entered_at FROM poke_lounge_league_attempt WHERE season_id = :season ORDER BY id;
BEGIN;
SELECT id FROM poke_lounge_league_season WHERE id = :season FOR UPDATE;
CREATE TEMP TABLE league_recovery ON COMMIT DROP AS SELECT :'recovery_close'::timestamptz AS closes;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM league_recovery WHERE
    extract(isodow FROM closes AT TIME ZONE 'Asia/Seoul') <> 7
    OR (closes AT TIME ZONE 'Asia/Seoul')::time <> time '18:00') THEN
    RAISE EXCEPTION '복구 마감은 KST 일요일 18:00이어야 함';
  END IF;
  IF EXISTS (SELECT 1 FROM league_recovery WHERE closes > now()
    OR closes + interval '6 hours' + interval '27 days 18 hours' <= now()) THEN
    RAISE EXCEPTION '복구 마감은 현재 이하이고 다음 시즌 마감은 현재보다 뒤여야 함';
  END IF;
END $$;
INSERT INTO poke_lounge_league_audit (operator, action, season_id, reason, before)
SELECT :'operator', 'season_manual', id, :'reason', to_jsonb(s)
FROM poke_lounge_league_season s WHERE id = :season AND settled_at IS NULL;
UPDATE poke_lounge_league_season SET closes_at = :'recovery_close'::timestamptz,
  settle_deadline = :'recovery_close'::timestamptz + interval '6 hours'
WHERE id = :season AND settled_at IS NULL;
COMMIT;
SELECT id, closes_at, settle_deadline, settled_at FROM poke_lounge_league_season WHERE id = :season;
```

복구 마감은 기존 시작 이후이며 다음 시즌 마감이 현재보다 뒤가 되는 값으로 검토한다. 달력 재설정 사실과 지연 시간을 공지 절차에 기록한다. 이 문서는 외부 메시지를 자동 전송하지 않는다.

## 10. 데이터 보관

닫힌 run의 서버 세이브 사본만 시즌 정산 1주 뒤 선택적으로 삭제한다. 기록·발급·배지전·명예의 전당·감사 표는 이 절차에서 삭제하지 않는다. 감사에 세이브 원본을 남기므로 저장 공간 회수 효과는 제한적이며 운영 보관 정책을 우선한다.

```sql
SELECT r.id, s.settled_at, v.rev, v.size_bytes FROM poke_lounge_league_run r
JOIN poke_lounge_league_season s ON s.id = r.season_id
JOIN poke_lounge_league_run_save v ON v.run_id = r.id
WHERE s.id = :season AND r.status = 'closed' AND s.settled_at < now() - interval '7 days';
BEGIN;
SELECT id FROM poke_lounge_league_season WHERE id = :season FOR UPDATE;
SELECT id FROM poke_lounge_league_run WHERE season_id = :season ORDER BY id FOR UPDATE;
SELECT v.run_id FROM poke_lounge_league_run_save v JOIN poke_lounge_league_run r ON r.id = v.run_id
WHERE r.season_id = :season ORDER BY v.run_id FOR UPDATE OF v;
INSERT INTO poke_lounge_league_audit (operator, action, season_id, user_id, reason, before)
SELECT :'operator', 'season_manual', s.id, r.user_id, :'reason', to_jsonb(v)
FROM poke_lounge_league_run_save v JOIN poke_lounge_league_run r ON r.id = v.run_id
JOIN poke_lounge_league_season s ON s.id = r.season_id
WHERE s.id = :season AND r.status = 'closed' AND s.settled_at < now() - interval '7 days';
DELETE FROM poke_lounge_league_run_save v USING poke_lounge_league_run r, poke_lounge_league_season s
WHERE v.run_id = r.id AND r.season_id = s.id AND s.id = :season
  AND r.status = 'closed' AND s.settled_at < now() - interval '7 days';
COMMIT;
SELECT count(*) FROM poke_lounge_league_run_save v JOIN poke_lounge_league_run r ON r.id = v.run_id
WHERE r.season_id = :season;
```

## 11. 데모 기록 초기화

데모·프리리그로 연 리그를 정식 시즌 전에 처음 상태로 되돌린다. 시즌·성장·발급·배지전·도전·경기·기록·명예의 전당을 모두 지우고 시즌 1부터 다시 만든다. 다음 시즌 스타터 계획(`poke_lounge_league_season_plan`)과 감사 표, 비게스트 계정의 닉네임(`poke_lounge_league_profile`)·도감(`poke_lounge_league_dex`)·계정·세션은 남긴다. 도감은 시즌과 무관한 계정별 누적 기록이라 아래 `TRUNCATE` 대상이 아니며 사용자만 참조하므로 지워지지 않는다. 게스트 사용자는 기록 초기화 뒤 정리 대상이며, 게스트 사용자를 삭제하면 그 도감도 `ON DELETE CASCADE`로 함께 지워진다. 기존 멀티플레이 표·Redis는 건드리지 않는다.

1. GitHub Variable `LEAGUE_ENABLED`를 비우고 main 배포를 다시 실행한다. [1장 끄기](#1-활성화비활성화)대로 판정 컨테이너도 중지한다. `/league/v1/status`가 404인지 확인한다. 리그가 켜진 채로 지우면 시즌 갱신이 동시에 돌 수 있다.
2. 운영 DB에서 아래를 실행한다. 지우기 전 건수를 감사 표에 남긴다.

```sql
\set ON_ERROR_STOP on
\set operator '담당자'
\set reason '데모 종료, 정식 시즌 전 초기화'
SELECT (SELECT count(*) FROM poke_lounge_league_season) AS seasons,
       (SELECT count(*) FROM poke_lounge_league_run) AS runs,
       (SELECT count(*) FROM poke_lounge_league_attempt) AS attempts,
       (SELECT count(*) FROM poke_lounge_league_record) AS records,
       (SELECT count(*) FROM poke_lounge_league_hall_of_fame) AS hall;
BEGIN;
INSERT INTO poke_lounge_league_audit (operator, action, reason, before)
SELECT :'operator', 'demo_reset', :'reason', jsonb_build_object(
  'seasons', (SELECT jsonb_agg(to_jsonb(s) - 'npc_seeds' - 'badge_npcs') FROM poke_lounge_league_season s),
  'runs', (SELECT count(*) FROM poke_lounge_league_run),
  'attempts', (SELECT count(*) FROM poke_lounge_league_attempt),
  'records', (SELECT jsonb_agg(jsonb_build_object('season', season_id, 'user', user_id, 'name', display_name, 'score', score)) FROM poke_lounge_league_record),
  'hall', (SELECT count(*) FROM poke_lounge_league_hall_of_fame));
TRUNCATE poke_lounge_league_hall_of_fame, poke_lounge_league_record, poke_lounge_league_match,
  poke_lounge_league_attempt, poke_lounge_league_badge_battle, poke_lounge_league_mon,
  poke_lounge_league_run_save, poke_lounge_league_tutor_offer, poke_lounge_league_run, poke_lounge_league_season;
COMMIT;
SELECT count(*) FROM poke_lounge_league_season;
SELECT season_id, starter_species_ids FROM poke_lounge_league_season_plan ORDER BY season_id;
```

3. 마지막 조회에서 시즌이 0건인지 확인한다. 리그 기록이 지워진 뒤 `is_guest=true` 사용자와 해당 세션·닉네임·이어하기 코드 해시를 정리 대상으로 포함한다(자동 삭제 로직은 없으며 전환 담당자가 리그 기록 제거를 확인한 뒤 처리한다). 게스트 사용자를 삭제하면 해당 코드도 함께 무효가 된다. 남은 스타터 계획이 정식 시즌 2부터 쓸 값인지 확인하고, 아니면 [3장](#3-다음-시즌-스타터-입력)대로 고친다.
4. `LEAGUE_SEASON1_STARTS_AT`을 정식 시작 시각(월요일 00:00 KST)으로, 필요하면 `LEAGUE_SEASON1_STARTERS`도 바꾼다. `LEAGUE_ENABLED=true`로 되돌리고 main 배포를 다시 실행한다. 리그가 켜지면 서버가 비어 있는 시즌 표에 시즌 1을 새로 만든다.
5. `/league/v1/status`의 `season.id`가 1이고 시작 시각·스타터가 새 값인지 확인한다. 브라우저로 리그에 들어가 스타터 선택부터 새로 시작되는지 확인한다. 데모 때 브라우저에 남은 리그 세이브는 서버에 없는 진행이므로 이어지지 않는다.

프리리그 안내 토스트(`apps/web/src/features/league/shell/league-demo-toast.tsx`)는 `season.openEnded=true`일 때만 표시되므로 정식 시즌에서는 표시되지 않는다.

## 12. 운영 테스트 계정

에이전트가 운영 리그를 실제 플레이어처럼 확인할 때 쓰는 계정이다. 디스코드 없이 고정 계정 최대 8개(`Agent 1`~`Agent 8`)로 로그인한다. 규칙·스타터·배지 수는 일반 플레이어와 같다. 이 계정의 기록은 본인 화면에는 보이지만 순위·사천왕·챔피언 등록·명예의 전당·최종 순위에 들어가지 않는다. 완주해도 다른 플레이어의 입장을 다시 시도하게 만들지 않는다. 계정 ID는 `a9e70000-0000-4000-8000-0000000000NN`(NN=계정 번호)이다.

켜기:

1. 토큰을 만들어 GitHub Secret `LEAGUE_AGENT_LOGIN_TOKEN`에 넣고, 같은 값을 운영자 PC의 Git 제외 경로에 보관한다. 토큰은 영문·숫자·`_`·`-` 32~128자다.

```sh
openssl rand -hex 32 | tr -d '\n' | tee output/league-agent-token.secret | gh secret set LEAGUE_AGENT_LOGIN_TOKEN
```

2. 계정 수를 바꾸려면 Variable `LEAGUE_AGENT_ACCOUNTS`(1~8, 기본 4)를 설정한다. main 배포를 다시 실행한다. API 로그에 `league.agent_login_on`이 남는다. 값이 잘못되면 `league.agent_login_invalid`만 남고 테스트 계정 로그인이 꺼진다. 리그 자체는 계속 동작한다.

사용:

1. `https://poke-lounge.icecoke.kr/ko-KR/league?agent`를 연다. 로그인 전 화면에만 "운영 테스트 계정" 입력란이 보인다. 주소에 `?agent`가 없으면 보이지 않는다.
2. 토큰 파일 내용을 입력하고 계정 번호를 고른 뒤 로그인한다. `https://poke-lounge.icecoke.kr/ko-KR/league#t=<토큰>&a=<계정 번호>`를 열면 입력 없이 바로 그 테스트 계정으로 로그인된다. 다른 계정으로 로그인된 브라우저라면 주소의 계정으로 바뀐다. `#` 뒤는 서버로 전송되지 않으며 로그인 요청 전에 주소창에서 지워진다. 이 주소를 가진 사람은 누구나 로그인할 수 있으므로 토큰처럼 다루고, 외부에 준 뒤에는 토큰을 교체한다. 여러 에이전트가 동시에 테스트하면 계정 번호를 겹치지 않게 나눈다. `agent-browser --session <이름>`도 서로 다르게 쓴다.
3. 토큰이 틀리거나 기능이 꺼져 있으면 서버는 404를 돌려주고 `league.agent_login_rejected`를 남긴다.

끄기: Secret `LEAGUE_AGENT_LOGIN_TOKEN`을 지우고 main 배포를 다시 실행한다. 토큰이 새었으면 새 값으로 바꿔 재배포한다. 기존 테스트 계정 세션을 바로 끊으려면 다음을 실행한다.

```sql
DELETE FROM poke_lounge_auth_session
WHERE user_id BETWEEN 'a9e70000-0000-4000-8000-000000000000' AND 'a9e70000-0000-4000-8000-0000000000ff';
```

## 13. 프리리그 종료와 정식 시즌 시작

이 절은 나중에 정식 시즌을 여는 운영 절차이며, 프리리그 전환 배포에서 실행하지 않는다. 프리리그는 **정산 없이 종료하고 초기화**한다. `open_ended`만 해제하면 지난 마감이 즉시 유효해져 정산·자동 다음 시즌 생성이 시작될 수 있으므로, 실행 중인 리그에서 해제하지 않는다.

1. 정식 시작 시각(월요일 00:00 KST)과 스타터를 확정하고 기록 초기화를 안내한다. 진행 중 성장·배지전·리그 도전도 초기화 대상이므로 플레이를 마칠 시간을 둔다. 일반 멀티플레이 방은 대상이 아니다.
2. [11장](#11-데모-기록-초기화) 1단계대로 리그를 끄고 판정 서비스를 중지한다. 리그가 꺼졌는지 확인한 뒤 진행한다. 이 시점에 프리리그를 정산 없이 종료하며 `settled_at`이나 `open_ended`를 수동 갱신하지 않는다.
3. [11장](#11-데모-기록-초기화) 2~3단계의 감사 기록·초기화 트랜잭션을 실행하고 시즌 표 0건을 확인한다. 성장·배지·도전·순위·명예의 전당을 지운 뒤 게스트 사용자·세션·닉네임도 정리 대상에 포함한다. 비게스트 닉네임·도감·계정·세션·감사·스타터 계획은 남긴다. [12장](#12-운영-테스트-계정)의 계정도 같은 기록 초기화 대상이며 필요하면 해당 절차로 로그인 토큰을 교체한다.
4. [11장](#11-데모-기록-초기화) 4단계대로 `LEAGUE_SEASON1_STARTS_AT`·스타터를 정식 값으로 지정하고 리그를 다시 켜 배포한다. 기존 프리리그 마이그레이션을 재실행하거나 되돌리지 않는다. 빈 표에서 새 시즌 1을 만들므로 `open_ended=false`가 된다.
5. `status`·`me`·`standings`의 `season`에서 `openEnded=false`, 새 시작 시각, 유한한 `closesAtMs`·`settleDeadlineMs`를 확인한다. `status`·`/auth/me`의 `guestAllowed=false`도 확인한다. 브라우저에서 게스트 시작 버튼·게스트 안내·이어하기 코드 입력란·코드 발급 버튼·프리리그 초기화 안내가 사라지고 시즌 이름·마감 카운트다운이 표시되는지, 스타터부터 새로 시작하는지 확인한다. 명예의 전당과 최종 순위는 새 정식 시즌 정산 후 생성된다.
