# KC / FIRST STAGE 프로젝트 인수인계

## 2026-12-31 · 공연장 첫 입장과 음성 수신 · 로컬

- 기준은 `5794b10`이다. Windows 한 대에서 매번 임시 PGlite와 새 브라우저로 실행했다. Chrome 159.0.8154.113의 가상 펄스 마이크와 Edge 159.0.4402.78의 390×844 모바일 화면을 사용했다. 실제 입력·공개 공연·운영 계정·외부 중계는 사용하지 않았다.
- `src/showcase/use-live-performance.ts`에서 첫 입장 시 미리 만들던 연결을 제거했다. 최초 수신은 음성 연결 제안이 도착할 때 시작하며, 이미 청취 중인 관객에게 공연자의 마이크 시작 알림이 도착하면 연결 하나를 미리 준비할 수 있다. `src/app/audio-poc/audio-room.tsx`의 마이크 조절 화면으로 입력 장치 조회와 변경 감시를 옮겼다.
- `tests/world-voice-recovery.browser.mjs`에서 청취 전 연결 생성·송출 여부, 기기 목록 조회 수, 실제 음악 시작 이벤트, 지연된 마이크 시작, 30초가 지난 중간 입장, 느린 재접속을 구분한다. [실행 방법](README.md#관객-입장과-음성-연결을-따로-확인하는-방법)과 [판단 근거](DECISIONS.md)를 함께 갱신했다.

### 변경 전후 같은 시나리오에서의 관측값

단위는 ms다. 계정 생성 시간은 제외했다. 첫 음성은 수신 스트림에서 테스트 펄스 진폭이 0.01을 넘은 시점이다. 연속 통화의 전송 지연이나 스피커 출력 시간을 뜻하지 않는다.

| 측정 구간 | 변경 전 | 최종 빌드 |
| --- | --- | --- |
| 반주만 나오는 공연 입장 → 음악 재생 확인 | 5,537 | 2,683 |
| 반주 구간 관객 연결 생성 / 입력 장치 조회 횟수 | 1 / 1 | 0 / 0 |
| 반주 구간 관객 브라우저 최장 작업 | 2,934 | 191 |
| 청취 중 공연자가 마이크 시작 → 첫 음성 | 3,660 | 3,421 |
| 이미 송출 중인 공연 입장 → 화면 준비, 2회 | 5,987 / 6,379 | 1,876 / 2,157 |
| 이미 송출 중인 공연 입장 → 첫 음성, 2회 | 10,326 / 11,609 | 7,605 / 7,890 |
| 같은 공연에서 듣기 버튼 조작 시작 → 첫 음성 | 4,326 / 5,212 | 5,717 / 5,725 |

- 두 번의 최종 일반 입장 모두 청취 선택 전 신호 전송과 입력 장치 조회는 0회였다. 버튼 조작을 시작하고 776 / 620ms에 음악 재생 이벤트가 발생했다. 먼저 화면을 조작할 수 있었지만 버튼을 누른 이후의 음성 대기 시간은 늘었다. 공연자 쪽 첫 신호 조회가 약 1.8초 걸렸다. 표본이 작고 기기 부하가 일정하지 않아 속도 개선 비율을 일반화할 수 없다.
- 3D 공연자 검사에서 입력 장치 목록, 레벨 사전 점검·닫을 때 해제, 공연자 조명, 점프·회전 중 송출과 관객 수신을 확인했다. 첫 재생 이벤트 1,660ms, 첫 음성 감지 14,457ms였다. 관객의 준비 신호는 98ms, 공연자 제안 전송은 7,137ms, 관객의 연결 생성 시작은 10,912ms였다. 양쪽의 신호 조회가 여러 번 약 2초 걸렸다. 이 실행에서 수신 연결 생성 자체는 30ms였다. 로컬 DB 응답과 3D 부하의 영향은 추가 분리가 필요하다.
- 재현은 빌드 후 `node scripts/verify-venue-local.mjs voice --startup-only --meter`를 두 번 실행하고 각각 `--music-first`, `--stage`를 붙여 별도 실행한다. 입장 시 신호 전송 및 기기 조회와 재생·음성 시작 시간을 구분한다.

### 중간 입장과 네트워크 복귀

- `node scripts/verify-venue-local.mjs voice --mix --meter --late-entry`로 마이크 송출 후 31초 기다렸다가 입장했다. 첫 응답에 시작 알림이 없어도 음성을 받았다. 반주 일시정지 중 음성 유지, 개인 믹서, 음소거, 공연자 오프라인 후 수동 재시작과 종료도 확인했다.
- 중간 수정본의 5번째 회차는 6.5초 오프라인 뒤 음성 복구가 7,157ms 걸렸다. 최종 앱 첫 실행은 음성 복귀 762~2,731ms였지만 100ms 네트워크 지연을 적용한 10번째 회차에서 음악 위치 차이 727ms로 실패했다. 당시 두 브라우저의 정확한 측정 시각은 남아 있지 않아 원인을 단정할 수 없다.
- 이후 오디오 POC와 같이 두 화면의 시각을 함께 기록했다. 측정 시각 차이가 50ms를 넘은 경우만 최대 세 번까지 다시 읽고, 동시 표본을 얻지 못하면 검사를 실패시킨다. 재생 차이가 크다는 이유로 다시 읽지 않는다. 원래 위치 차이와 공통 시각으로 환산한 차이 모두 500ms 이내여야 하며 복귀 기준은 5초다.
- 보강 후 재검사에서 관객 10회 모두 통과했다. 음악 복귀 102~199ms, 음성 복귀 815~2,636ms였다. 측정 시각 차이는 최대 8ms였고 재측정한 표본은 없었다. 원래 음악 위치 차이는 최대 41ms, 공통 시각 기준으로는 최대 33ms였다. 이 결과만으로 앞선 두 차례의 기준 초과가 해결됐다고 판단하지 않는다.
- 최종 `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run build`, `git diff --check`를 통과했다. Vitest는 `--maxWorkers=1`로 음성, 오디오 타임라인, 청취 상태, 장치, 믹서, 신호와 입장 관련 13개 파일 65건을 통과했다. 전체 저장소 테스트는 실행하지 않았다.
- 신규 의존성이나 외부 요청, DB 변경은 없다. 다음 점검은 장시간 수신과 3D 동시 구동 시의 신호 조회 대기, 로컬 저장 지연을 분리해 측정하는 일이다. 서로 다른 실기기·회선과 외부 중계, 운영 웹에서의 검증은 남아 있다.

## 2026-12-30 · 로그인 복구와 신고 운영 · Production 점검

- [기능 커밋 5acbad9](https://github.com/skwon43/CHOandKwon/commit/5acbad957ad050991c6740bda122c481dcf55ce0)를 `main`에 fast-forward 병합했다. [Vercel 배포](https://vercel.com/tntechskwon-6722s-projects/kc-first-stage/HUhD4rqcGjuyLz5rDGCctDaREDdu) 성공 후 [운영 도메인](https://kc-first-stage.vercel.app)에서 확인했다. 전환 중 404였던 `/auth/recover?next=venue`가 새 배포에서 200을 반환했다.
- 복구 링크와 재로그인 링크를 7개 목적지와 기본 경로 3가지에서 대조했다. 목적지가 빠지거나 알 수 없거나 중복되면 기본 로그인으로 돌아간다. 모바일 390×844에서 게스트 청취, 뒤로 가기, 공연장 로그인 복귀를 확인했다. 데스크톱에서는 첫 공연 안내의 복귀 주소를 확인했다. 메일 발송이 비활성화되어 운영 메일 전송과 비밀번호 변경은 진행하지 않았다.
- Chrome과 Edge의 기존 테스트 계정이 같은 공연장에서 서로를 확인했다. Edge에서 상대방 신고 창의 검토 지연·차단 안내, 사유 미선택 시 제출 불가와 취소를 확인했다. Edge 종료 후 Chrome 화면이 2명에서 1명으로 바뀌었다. 일반 계정은 운영 화면에서 권한 안내만 보였고 비로그인 신고 관리 API의 GET·HEAD는 401과 비공개 캐시 정책을 반환했다. 운영 신고·제재·공연·마이크 송출은 수행하지 않았다.
- `npm run release:check:supabase -- --opening`으로 마이그레이션 27개, RLS 적용 테이블 36개, 서버 전용 직접 권한 점검 24개와 비공개 버킷 2개를 확인했다. 채팅 예약 정리와 48시간 초과 잔여 검사도 통과했다. 무대 및 콘텐츠 운영 권한이 없어 공연 전 추가 점검은 실패 2건을 반환했다. [교대 절차](docs/world-social-03/MODERATION_KO.md)에 따라 실제 담당자 지정과 근무 확인이 필요하다. 새 마이그레이션은 없다.
- 모바일에서 복구 제목과 카드가 맞닿는 부분을 발견해 `src/app/auth/auth.module.css`에서 간격을 조정하고 `tests/auth.browser.mjs`에 최소 간격 검사를 추가했다. 관련 Vitest 5개 파일 20건과 린트·포맷·타입 검사·빌드가 통과했다. 격리된 Chrome·Edge의 `auth`와 로컬 테스트 메일함을 쓰는 `account`를 재실행해 제목 간격, 두 계정의 프로필 접근과 세션 복원, 비밀번호 변경 후 기존 세션 회수 및 첫 공연 안내 복귀를 확인했다.

## 2026-12-30 · 음성 회귀와 최초 입장 시간 측정 · 로컬

- 신고 변경 후 같은 PC의 Chrome 159.0.8154.113 송신과 Edge 159.0.4402.78 수신을 사용했다. 합성 펄스, 격리된 로컬 계정, 직접 연결로 진행했다. 실제 마이크·외부 회선·TURN·공개 무대는 사용하지 않았다.
- `node scripts/verify-venue-local.mjs voice --mix --meter` 통과. 10회 중 5회는 지연 100ms를 설정했고 전체 중 1회는 오프라인을 6.5초 유지했다. 온라인 복귀 후 음성 수신 625~1,919ms, 음악 재생 37~143ms, 두 곡 위치 차이 1~74ms였다. 공연자 연결 복구 후 직접 마이크를 다시 켜고 전송을 중단할 수 있었다.
- 첫 실행의 총 5,423ms에는 테스트 계정 생성과 튜토리얼 건너뛰기가 포함됐다. 청취 클릭부터 음성까지는 1,803ms였다. 수신 측 첫 WebRTC 연결 객체 생성 구간에 약 2.1초 지연이 관측됐다. 단일 측정으로 원인을 확정할 수 없다.
- `tests/world-voice-recovery.browser.mjs`에 `fixtureSetupMs`, `venueReadyMs`, `venueToVoiceMs`를 추가하고 기존 지표는 유지했다. `node scripts/verify-venue-local.mjs voice --mix --meter --startup-only` 재실행에서 계정 준비 1,009ms, 공연장 열기부터 연결 표시까지 2,494ms, 열기부터 최초 음성까지 3,498ms, 청취 클릭부터 음성까지 999ms였다. 두 실행의 차이는 최적화 효과로 해석하지 않는다.
- 두 실행 모두 반주 정지 중 음성 유지와 믹서 조절을 확인했다. 두 번째 실행에서는 마이크 종료 시 반주 음량 복구도 확인했다. 테스트 계측만 추가했으며 운영 코드와 인프라 비용에는 변화가 없다.

## 2026-12-30 · 신고 안정화와 운영 공백 점검 · 로컬

- 신고 API와 모델은 `src/venue/world-moderation*.ts`, `src/app/api/venue/world/reports`, `src/app/api/showcase/venue-reports`에서 수정했다. 작성 화면은 `world-social-windows.tsx`, `world-venue-experience.tsx`와 두 언어 리소스에서 수정했다. 운영 화면은 `room-budget.ts`, `venue-pulse.tsx`, `venue-reports-panel.tsx`, `use-report-access.ts`에서 조정했다.
- `scripts/check-supabase-readiness.mjs`에 선택형 `--opening`을 연결했다. `scripts/check-opening.mjs`의 집계 쿼리는 개인정보 없이 권한 공백과 채팅 정리 지연을 확인한다. 별도 마이그레이션·서비스·패키지는 없다. 열린 관리 화면의 권한 확인과 목록 조회 시 미처리 집계가 추가되며 신고 본문을 정기적으로 재조회하지 않는다.
- `npm test -- --maxWorkers=1`은 88개 파일 478건 통과, 79.67초. `tests/world-moderation.test.ts`, `tests/weekly-activity.test.ts`, `tests/check-opening.test.mjs`에서 재전송 6회와 단일 접수, 중복 없는 처리 이력, 권한 시작·만료와 교대, 읽기 전용 운영 점검을 검증했다. 격리 DB에서 동시 요청을 보낸 결과이며 다중 서버 부하 시험은 별도다.
- `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run build`, `node tests/world-moderation.browser.mjs`의 최종 실행 통과. 첫 브라우저 검사에서 응답 유실 후 테스트가 빈 본문을 다시 읽었다. 네트워크 단계에서 접수증을 확인하도록 고쳤고 실제 화면도 응답 코드와 접수 번호를 대조한다. 이후 만료 기한을 2초로 줄인 화면 시험에서 갱신 직후 경고가 누락됐다. 갱신 응답 수신 시 경고를 즉시 계산하도록 수정했다. Chrome 159 최종 검사에서 페이지 오류와 외부 요청은 각각 0건이었다.
- [신고 처리 재현·검증 절차](docs/world-social-03/MODERATION_KO.md) · 메일·운영 권한 설정과 서버 배포는 수행하지 않았다. 실제 초대 전에는 운영 담당자와 교대 시간을 정하고 승인된 대상에서 점검한다.

## 2026-12-30 · 출시 준비 · 로그인 복구와 첫 공연 복귀 · 로컬

- `src/app/auth/auth-form.tsx`, `src/app/auth/recover/{page,recovery-form}.tsx`, `src/i18n/password-recovery-messages.ts`에 메일 미설정 안내, 게스트 청취, 조건부 문의 링크, 입력 길이와 재시도 안내를 반영했다. 영어·일본어·한국어 문구를 추가했다. 브라우저 검증은 기본 영어 화면에서 했다.
- 새 `src/auth/recovery-links.ts`는 허용된 7개 화면을 짧은 값으로 전달한다. [복구 경로 결정 근거](DECISIONS.md). 비밀번호 변경 후 다시 로그인해야 하며 원래 복귀 대상이 명확하지 않으면 프로필로 이동한다.
- 테스트는 `tests/recovery-links.test.ts`, `tests/account-safety.browser.mjs`, `tests/auth.browser.mjs`에 추가했다. `scripts/verify-venue-local.mjs`의 auth 시나리오에서 로컬 문의 주소를 격리했다.
- 재현 환경은 Windows, Node.js 24.14.0, Next.js 16.4.6, 운영 환경 변수가 없는 작업본이다. `npm ci --offline --no-audit --no-fund`로 기존 캐시를 사용했다. 일반 설치는 `npm ci`를 사용한다. `npm run dev`로 실행해 `/auth?mode=signin&returnTo=%2Fvenue`에서 도움말을 열 수 있다.
- `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run build` 통과. `npm test -- --maxWorkers=1`은 87개 파일 475건 통과, 97.72초.
- 빌드 후 `node scripts/verify-venue-local.mjs account` 통과. Chrome 159에서 로컬 메일함으로 링크를 받아 비밀번호를 바꾸고 주소에서 사용한 토큰이 사라짐을 확인했다. 기존 세션은 401로 종료됐다. 링크 재사용 거절과 새 비밀번호 로그인 후 `/tracks?guide=first` 복귀를 확인했다.
- `node scripts/verify-venue-local.mjs auth` 통과. Chrome 159의 390×840 화면에서 가로 넘침 없이 도움말 → 게스트 청취 → 뒤로 가기 → 공연장 로그인 경로를 확인했다. Chrome 159와 Edge 159 두 계정의 프로필 권한, 세션 복원, 공연장 참가자 전환도 통과했다.
- 추가 패키지, 마이그레이션, 신규 서비스 비용은 없다. 실제 발신 도메인과 메일 수신, 문의 주소가 활성화된 화면, 운영 배포는 검증 범위에서 제외했다. 다음 작업은 신고 담당 공백 시 동작 확인이다.

## 2026-12-30 · 첫 베타 공연 01~10 · Production

[상세 인수인계와 재현 명령](docs/OPENING_NIGHT_KO.md) · 기능 커밋의 코드 및 테스트 47개, 문서 6개와 후속 배포 검사 스크립트 1개. 신규 DB 변경은 [0027](src/db/migrations/0027_artist_spotlight.sql) 하나다. 운영 적용 후 기능 커밋 `70bcc8d`의 배포 성공과 운영 도메인에서 스튜디오·공연 결과·영상 저장·대표곡 선택지·3D 댄스·권한 차단을 확인했다.

- 핵심 동선은 스튜디오의 4단계 준비와 보컬 검사, 청취 페이지 라인업과 기기 알림, 공연장 합동 댄스, 공개 아티스트 대표곡, 공연 후 10초 무음 영상이다. 운영자는 방 인원·중계량 추정·신고 대응 시간·채팅 정리와 주간 전환율을 확인할 수 있다.
- 466건 통과. 30세션 60초 혼합 부하에서 위치 동기화 5,040건의 95백분위 211ms, 브라우저 두 곳의 반주 최대 차이 84ms였다. 별도 음성 점검에서 10개 관객 세션 모두 패킷 증가를 확인했다. 1대의 PC와 가상 마이크를 사용했다.
- 0027 미적용 시 프로필의 새 항목은 숨긴다. 실제 운영자 권한 부여, 새 공연 개설과 마이크 송출은 하지 않았다. 30명 동시 음성·실제 모바일 기기·운영 인프라의 수용량은 검증하지 않았다.

## 2026-12-30 · 초대 공연 준비 01~10 운영 배포 및 화면 보완

[기능별 변경 파일, 시험 결과, 초대 운영안과 보류 조건](docs/INVITE_READINESS_KO.md)을 먼저 확인한다. 기능 커밋 `925bbf9`를 main에 푸시하고 Production 배포 성공을 확인했다. 실제 웹 점검 후 첫 공연 버튼, 아티스트 QR과 보컬 설정 버튼을 보완했다. 운영 DB 스키마와 권한 변경, 공개 공연 및 마이크 송출은 없었다.

**SUBLEVEL 01 웹 작업 인계 · 기능 커밋 [f06adf7](https://github.com/skwon43/CHOandKwon/commit/f06adf7d038522608f63f47ade3cea7e88bfdad1)**

[파트너용 작업 순서와 Blender 규격](docs/SUBLEVEL_ASSET_HANDOFF_KO.md) · [로컬 검증 결과](ROADMAP.md) · [운영 점검 이력](docs/release-01/OPERATIONS_READINESS_KO.md)

- 음악 반응형 3D, 공연자 연출 예약, 아바타 외형과 춤, 카메라·촬영·마이크 개선을 반영했다. 사업 모델과 Stage Credits는 변경하지 않았다.
- 배포 전에 대상 DB의 `0022_venue_avatar_styles.sql` 적용 여부를 확인한다. 이번 인계 범위는 격리된 로컬 DB와 브랜치까지다. 운영 적용 및 장시간·다중 회선 검증은 남았다.
- 파트너의 첫 작업은 기존 리그와 호환되는 GLB 한 벌을 별도 경로로 전달하는 것이다. 웹에서 외형과 춤을 연결한 후 함께 검증한다.

## 이전 인수 기록

**기준 상태 · 2026-12-06 · WORLD-SOCIAL-03과 LIVE-VOCAL-CONTROLS-01 통합 · Supabase 0001~0020 검증 · Phase 05 Stage Credits 미착수**

> 이 문서의 Phase 00~04 표는 단계별 최초 인수 기록이다. 이후 SERVICE-01~03, MEDIA-01, PLAYER-01, WORLD-01~SOCIAL-01과 AUDIO-FIX-01이 통합됐다. 현재 판단은 [ROADMAP.md](ROADMAP.md)의 2026-12-05 안정화 기록과 각 `docs/` 보고서를 함께 사용한다.

## 제품 방향

KC는 신진·독립 아티스트가 첫 관객을 만나는 공동 청취 및 공연 프로젝트다. 핵심 흐름은 **Listen → Earn → Perform → Connect**다. 관객은 무료로 음악을 발견하고, 적격 관람으로 얻은 내부 Stage Credits를 공연 예약에 사용할 수 있다. 창작자와 청취자는 한 계정에서 두 역할을 오갈 수 있다. 제품의 핵심 성과 지표는 **주간 신규 아티스트–팬 연결**이다. [PRODUCT.md](PRODUCT.md)

초기 웹 프로토타입은 녹음 음원의 동기화부터 검증했고, 그 위에 소형 가상 공연장을 추가했다. 향후 크레딧 적립률, 상한, 예약 가격은 실험안이다. 계정, 업로드, 공연 예약, 크레딧과 결제는 각각 로드맵에 명시된 단계에서 다룬다. [ROADMAP.md](ROADMAP.md) · [DECISIONS.md](DECISIONS.md)

## 단계별 구현 및 검증 보고

| 단계 | 구현한 범위 | 검증 결과 |
| --- | --- | --- |
| 00 · Project Foundation | Next.js App Router, React, strict TypeScript, Tailwind CSS, Biome, Vitest, 로컬 랜딩, 영어·일본어·한국어 문구 리소스 | 설치·린트·포맷·타입·빌드 통과, 단위 테스트 4건, 랜딩과 이미지 HTTP 200, 키보드 탐색 확인 |
| 01 · Audio Proof of Concept | `/audio-poc`, 서버 시간 기준 재생, 직접 합성한 48초 WAV *Basement Signal*, 중간 입장과 연결 복구 | Windows Chrome·Edge 독립 세션 3회 통과. 가장 큰 정상 재생 위치 차이 373ms, 중간 입장 208ms, 재접속 185ms. 단위 테스트 총 9건 |
| 02 · Virtual Venue | `/venue`, Three.js 로우폴리 지하 공연장, 임시 참가자와 아바타, 이동·퇴장·복구, 경량 모드와 기존 오디오 플레이어 | 최종 빌드의 공연장 재생 위치 차이 231ms, 중간 입장 120ms, 재접속 185ms. 상대 아바타 이동 659ms, 명시적 퇴장 241ms, 연결 끊김 제거 4.40초, 재등장 818ms. 단위 테스트 총 14건과 기존 오디오 회귀 테스트 통과 |
| 03 · Authentication & Profiles | Better Auth 가입·로그인·로그아웃, PGlite PostgreSQL 마이그레이션과 압축 스냅샷, 공개·비공개 프로필, 계정 기반 공연장 신원 | Chrome·Edge 독립 계정과 권한 경계 통과, 2초 세션 만료와 서버 재시작 후 계정·프로필 유지 확인. 공연장·오디오 회귀 통과, 단위 테스트 총 17건 |
| 04 · Showcase & Live Interaction | 트랙 등록·공동 대기열·자동 전환, 신청 후 공연장 이동, 공연자 WebRTC 마이크와 관객 반응 | Chrome 158에서 두 계정 대기열·공동 재생·자동 전환·가상 마이크 WebRTC·관객 반응 통과. 정적 검사와 Vitest 29건 통과, 마이그레이션 0001~0009 적용 |
| Shared Deployment | Supabase PostgreSQL/Kysely, 비공개 Track·Artwork Storage, Realtime, Vercel Production 경로 | `.env.local` 대상 Supabase에 `0001`~`0020`의 체크섬 일치, 31개 테이블 RLS, 서버 전용 테이블의 브라우저 역할 직접 접근 차단, 두 비공개 버킷 제한을 2026-12-06 자동 검증했다. Vercel 환경별 연결 대상과 전체 운영 회귀는 추가 검증 필요 |

## Phase 04 완료 및 남은 작업

| 상태 | 작업 | 비고 |
| --- | --- | --- |
| 로컬 완료 | 업로드 트랙을 공동 쇼케이스에 신청하고, 여러 아티스트의 공연을 겹치지 않게 순차 배정 | 첫 신청 곡은 즉시 시작하는 단일 커뮤니티 쇼케이스 |
| 로컬 완료 | 공연장 일정 공유, 녹음 트랙 자동 전환, 공연자 마이크와 관객 반응 | Chrome의 가상 마이크로 WebRTC 연결과 관객 박수 전달까지 검증 |
| 웹 DB 확인 | `.env.local` 대상 Supabase DB에 `0001`~`0020` 적용 | 체크섬·테이블·RLS·클라이언트 권한·비공개 버킷 자동 검사 통과. Vercel Production이 동일 DB를 가리키는지 환경별 대조 기록은 남아 있음 |
| 범위 제한 | 미래 날짜별 쇼케이스 생성·취소, 검토 대기 상태와 환급 | Phase 04 구현에 포함하지 않음. 필요하면 Phase 04 종료 전에 별도 범위 결정 |
| 다음 단계 | Stage Credits 원장·적립·예약·환급 | Phase 05, 미착수 |
| 부분 완료 | 채팅·반응·팔로우·저장·탐색·친구·개인 대화·차단·신고 | 운영 환경의 연속 브라우저 검증과 Realtime 발신 인가 강화는 남아 있음 |
| 후속 단계 | 비공개 알파 모바일·관리자·부하 검증 | Phase 07 |

Phase 01과 02의 로컬 기준은 재생 위치 차이 500ms 이내와 중간 입장·재접속 각 5초 이내다. Phase 03 회귀에서 `/venue` 최대 차이는 416ms, `/audio-poc`은 393ms였고 중간 입장과 재접속은 200ms 이하였다. WebGL을 끈 390px 화면, 모션 감소 설정과 390px 인증 화면도 확인했다. 브라우저 미디어 위치를 측정했으며, 실제 스피커 출력 시차, 서로 다른 기기, 외부 네트워크, 20~30명 부하는 향후 검증 항목이다. [측정 방법과 회차별 결과](ROADMAP.md)

## 현재 코드에서 찾을 곳

| 위치 | 역할 |
| --- | --- |
| [src/app/page.tsx](src/app/page.tsx) | 제품 랜딩과 데모 진입 |
| [src/app/audio-poc](src/app/audio-poc) · [src/audio](src/audio) | 공용 오디오 플레이어, 서버 타임라인, 재생 위치 보정 |
| [src/app/venue](src/app/venue) · [src/venue](src/venue) | 공연장 UI와 렌더러, 임시 참가자와 이동 |
| [src/app/api](src/app/api) | 오디오 세션, 공연장 접속 상태, 쇼케이스 일정·대기열·공연 오디오 API |
| [src/auth](src/auth) · [src/profile](src/profile) · [src/db](src/db) | 인증 구성, 프로필 권한·DTO, PostgreSQL 호환 저장과 마이그레이션 |
| [src/app/auth](src/app/auth) · [src/app/profile](src/app/profile) | 가입·로그인 및 프로필 관리 화면 |
| [src/app/tracks](src/app/tracks) · [src/tracks](src/tracks) | 트랙 관리 UI, MP3·WAV 검사, 소유자 저장소와 파일 경로 경계 |
| [src/showcase](src/showcase) | 공연 대기열·서버 시간표·자동 상태 전환 |
| [tests](tests) | Vitest 단위 테스트와 Playwright 로컬 브라우저 검증 |

오디오와 참가자 상태는 단일 로컬 Next.js 프로세스가 제공한다. 참가자는 400ms마다 상태를 갱신하고 마지막 갱신 후 4초가 지나면 목록에서 정리된다. 로그인 사용자는 공개 프로필 ID와 표시 이름을 사용하고, 비로그인 사용자는 페이지 수명의 임시 ID를 사용한다. 3D 렌더러는 오디오와 분리돼 있어 경량 화면에서도 공동 청취와 참가자 확인이 가능하다. [ARCHITECTURE.md](ARCHITECTURE.md)

로컬 기본값은 PGlite 압축 스냅샷과 `KC_TRACK_STORAGE_DIR`이다. 공유 환경은 Supabase PostgreSQL·비공개 Storage와 Vercel을 사용하며 로컬 데이터는 자동 이전되지 않는다. 이메일 확인·비밀번호 복구·계정 삭제, 운영 백업 복원 실습, 악성 미디어 검사, 다중 서버와 20~30명 부하는 아직 완료하지 않았다.

## 다음 작업의 승인 지점

Phase 04 이후 미래 일정·무료 예약·취소와 공개 Studio 이력, 3D 공동 공연장, 채팅까지 코드에 통합됐다. Stage Credits인 Phase 05는 시작하지 않았다. 다음 승인 지점은 Service 03 통합 검증, Realtime 권한 강화, 실제 두 PC·모바일·외부 네트워크 검증이다.

### 현재 인수인계 주의사항

- 소유자 전용 미리 듣기와 쇼케이스 라이브 오디오를 Chrome에서 검증했다. 쇼케이스 브라우저 테스트는 격리된 임시 PGlite DB와 저장소를 사용했으며, 가상 마이크 WebRTC 연결과 관객 반응 전달도 확인했다.
- 실제 마이크의 음질, 서로 다른 컴퓨터·NAT·모바일 브라우저, Supabase Realtime 신호 경로와 20~30명 부하는 검증하지 않았다. TURN이 없어 외부 인터넷 환경의 연결 성공을 보장하지 않는다.
- 사용자가 로그인 문제 해결을 위해 `src/auth/server.ts`의 기본 로컬 URL, 허용 출처와 개발용 대체 비밀값을 수정했다. 이 변경은 보존했다. 운영 환경에서는 반드시 강한 `BETTER_AUTH_SECRET`과 정확한 `BETTER_AUTH_URL`을 설정하고, 알려진 개발용 대체값에 의존하지 않아야 한다.
- 로컬 테스트 실행 시 Node `--env-file`로 DB·Storage 설정을 비우고 임시 경로를 지정한다. PowerShell의 빈 환경 변수는 자식 프로세스에 전달되지 않으므로 `npm start`에 빈 값을 설정하는 방식은 격리에 사용할 수 없다.

## 이어서 읽을 문서

- 개발 규칙과 단계별 작업 방식은 [AGENTS.md](AGENTS.md)에 있다.
- 설치, 실행과 검증 명령은 [README.md](README.md)에 있다.
- 잠정 기술 선택과 미정 사항은 [DECISIONS.md](DECISIONS.md)에 있다.
- 랜딩과 공연장의 시각 방향은 [DESIGN.md](DESIGN.md)에 있다.
- 플랫폼, 라이브 공연, 유료 티켓의 초기 탐색 기록은 원문으로 보존한다. [Virtual_Concert_Platform.md](Virtual_Concert_Platform.md)

## 공연장 통합 검증 · 2026-12-26

[검증 보고서](docs/VENUE_INTEGRATION_QA_KO.md)에 실제 예약 공연, 두 브라우저 청취, 마이크 다중 수신과 재연결, 채팅 복원, 30계정 부하, 수정 전후 각각 60분 연속 실행을 정리했다. 최종 60분 시험은 120개 표본 모두 연결과 재생을 유지했고 구간 최저 47.9 FPS, 중앙값 60 FPS였다. 전송 취소와 재입장에서도 서버 예외가 재발하지 않았다. 변경 코드는 로컬에 있으며 운영 배포나 운영 DB 변경은 수행하지 않았다. 원본 프로젝트에서 린트·포맷·타입 검사, 빌드와 자동 테스트 354건을 통과했다.

## SUBLEVEL 01 · Graphics 01–07 · 2026-12-27

[변경 파일, 리허설 조작 방법, 검증 결과와 제한 사항](docs/GRAPHICS_01_07_KO.md)을 기록했다. 로컬 전용 `node scripts/verify-venue-local.mjs rehearsal`로 공연자 계정과 9분 36초의 테스트 공연을 준비한다. 실행 전 최신 빌드가 필요하다. 운영 프로젝트, 마이그레이션, 외부 저장소 및 Blender 파일은 바꾸지 않았다.

## 초대 출시 준비 · 2026-12-29

[로컬 01–10 구현 및 검증](docs/PILOT_01_10_KO.md)에서 리허설, 음성·채팅·모바일 안정화, 관람 예정, 주간 팬 연결 집계, 운영자 점검 및 재현 명령을 확인할 수 있다. 실제 초대 전에는 실회선과 독립 기기, 메일 수신 및 운영 백업 복원이 필요하다.

### 2026-12-30 · 초대 출시 운영 확인 및 보완

[Test1의 실제 Chrome 검증](docs/PILOT_01_10_KO.md#production-check)에서 비공개 연습, 공연 결과 내보내기와 경량 모드 전환을 확인했다. 스튜디오 바로가기, 결과 파일명, AUTO 배율 복원을 보완했다. 운영 마이크, 공개 공연, 관객 반응 기록 없이 진행했다.
