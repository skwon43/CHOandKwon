# FIRST STAGE 첫 초대 공연 준비 01~10

2026-12-30 · 기준 커밋 `082781a` · 운영 기능 커밋 `925bbf9`

첫 공연의 성공 기준은 아티스트가 혼자서 공개 범위와 소리를 점검하고 공연을 마친 뒤, 관객이 해당 아티스트를 다시 찾을 수 있는 것이다. 운영 검증은 기존 공연 기록과 비공개 리허설을 사용했다.

## 사용자 경험과 기술 선택

| 순서 | 바뀐 점 | 직접 확인하는 방법 |
| --- | --- | --- |
| 01 음성 | 보컬 프리셋 및 사용자 조절값 저장·삭제, 처리된 출력이 -3 dBFS 이상일 때 약 1.5초 경고. 관객의 음성 감지 3단계와 반주 복귀 220·460·850ms | 스튜디오에서 비공개 리허설 → Warm → Save on this device → 새로고침 → 다시 열기 → Reset & forget. 관객은 My mix → Tune auto mix로 조절한다. |
| 02 부하 | 세션 조회는 빈 무대가 연속 여섯 번 확인된 뒤 전경 약 2초, 배경 약 4초로 완화한다. 공연·예약·장애 시 기존 1초 주기로 복귀한다. | 브라우저에서 `/api/showcase/session` 요청 간격을 확인하고 공연 시작, 탭 전환과 네트워크 복귀를 비교한다. |
| 03 운영 | 가입 전부터 볼 수 있는 `/support`와 내장 PostgreSQL 복원 훈련을 추가했다. | 가입·프로필·홈에서 안내로 들어가 공개 연락처, 권리 침해와 계정 삭제 요청 경로를 확인한다. 주소가 없으면 미설정으로 표시한다. |
| 04 모바일 | 지원 기기의 공연장 설정에서 화면 유지 선택. 숨김·이탈 시 해제한다. 설정창의 900ms 간격 측정에서 4회 연속 20 FPS 미만이면 경량 전환을 제안한다. | 화면 유지 후 탭을 바꿨다가 돌아온다. 배터리 절약 정책으로 해제될 수 있다. 영상 저장 중에는 전환 제안을 숨긴다. |
| 05 첫 공연 | 홈의 공연 준비 버튼에서 가입·로그인을 거쳐도 4단계 안내를 열어 둔다. | `/tracks?guide=first`에서 업로드 → 비공개 리허설 → 공개 대기열 → 결과 순서로 안내한다. 안내를 여는 동작은 공연을 등록하지 않는다. |
| 06 대기실 | `/listen`에서 다음 공연이 없을 때 공개 트랙을 아티스트별로 묶어 3명씩 탐색한다. | 같은 사람이 올린 여러 곡 중 첫 곡을 표시한다. 현재 응답의 마지막 묶음에서는 처음으로 돌아간다. 전체 아티스트와 팔로우 목록도 연결한다. |
| 07 공연 전후 | 무대가 비었을 때 다음 예약의 마지막 10초를 서버 시각 기준으로 표시한다. 공연자에게는 종료 후 45초 동안 결과 링크를 제공한다. | 축소 채팅 상태에서 카운트다운을 확인한다. 채팅 확장·설정·소셜 패널과 겹치지 않게 숨긴다. 서버가 공연을 시작할 때까지 음성이나 재생을 임의로 시작하지 않는다. |
| 08 아티스트 | 스튜디오에서 최근 7일과 직전 7일의 시작 공연 및 유지 중인 신규 팔로우를 본인에게만 제공한다. | My last 7 days를 연다. 집계가 활성화된 공연은 집계 건수, 최대 관객과 반응도 함께 본다. 측정이 없는 경우 0명으로 추정하지 않는다. |
| 09 공유 | 아티스트 공개 페이지에서 QR, 링크 복사, 지원 기기 공유를 제공한다. 공연 감사 글도 기기의 공유 메뉴로 보낼 수 있다. | Share artist · QR을 열었을 때만 QR 모듈을 불러온다. 공개 프로필 경로만 사용한다. 감사 글은 사용자가 선택할 때만 기기 공유 메뉴로 넘긴다. |
| 10 운영 지표 | `/showcases/manage`에서 운영자에게만 최근 가입자 수, 그중 업로드한 사람, 그중 공연을 시작한 사람, 팔로우한 사람, 직전 주 출연자 중 재출연자를 제공한다. | 초대 전후를 같은 요일과 시각에 비교한다. 계정과 업로드가 여러 번 조인되어 숫자가 부풀지 않게 계정 단위로 센다. |

기존 3D 무대·조명과 공동 청취 기준은 유지했다. 신규 DB 스키마, 환경 변수, 의존성, 결제, 크레딧 변경은 없다. 로컬 보컬 설정은 음원, 마이크 장치와 권한을 포함하지 않는다. 브라우저 데이터를 지우면 사라지며 같은 브라우저 프로필에 접근할 수 있는 사람에게 비밀로 보관되는 데이터가 아니다. 감도 조절은 음성 분석기를 다시 만들지 않고 기존 소음 추정치를 이어서 사용한다. 경고는 처리 후 출력 기준이므로 마이크 자체의 입력 왜곡을 모두 검출하지는 못한다.

## 로컬 재현

운영 환경 변수, `.env.local`, 운영 DB 파일과 서비스 연결이 없는 프로젝트 사본을 사용한다. 이 작업은 `C:\ChoKwon\CHOandKwon`에서 편집하고, `C:\Users\tjdal\Documents\Codex` 하위 별도 사본에서 시험했다. 일반 실행은 아래 순서를 따른다. 수동 확인용 개발 서버를 종료한 후 브라우저 자동화를 실행한다.

```powershell
npm.cmd ci
npm.cmd run db:migrate
npm.cmd run dev
```

검증 서버는 시나리오별 새 로컬 DB, 테스트 계정과 임의 포트를 사용한다. 같은 사본에서 빌드와 브라우저 검증을 동시에 실행하지 않는다. 리허설 및 송출에는 테스트 파일과 모의 입력을 쓴다.

```powershell
npm.cmd run lint
npm.cmd run format:check
npm.cmd run typecheck
npm.cmd test -- --maxWorkers=1
npm.cmd run build
node scripts/rehearse-backup-restore.mjs --embedded
node scripts/verify-venue-local.mjs launch
node scripts/verify-venue-local.mjs mobile
node scripts/verify-venue-local.mjs journey
node scripts/verify-venue-local.mjs voice --mix
node scripts/verify-venue-local.mjs account
node scripts/verify-venue-local.mjs schedule
node scripts/verify-venue-local.mjs load 12 32 --live
node scripts/verify-venue-local.mjs audio
# Windows에서 .data/duck-speech.pcm 합성 발화 파일이 없을 때만 먼저 생성
pwsh -NoProfile -File scripts/create-ducking-fixture.ps1
node scripts/verify-venue-local.mjs voice --speech --startup-only
```

## 검증 기록

- Node.js 24.14.0 및 npm 11.9.0. 코드·테스트·설정·공개 파일 556개를 로컬 검증 사본과 대조해 동일함을 확인했다. 최종 린트와 포맷은 491개 파일, 타입 검사와 Vitest 83개 파일의 460개 테스트가 통과했다. Next.js는 검증 폴더 상위 사용자 홈의 잠금 파일을 무시했다는 경고를 출력했다.
- 12개 혼합 세션은 Chrome 2개와 인증 API 클라이언트 10개로 구성했다. 32초 부하 구간에서 두 브라우저의 반주 위치 차이는 19회 표본 중 최대 176ms였다. 동시 입장 92ms, 위치 동기화 990건의 중앙값 49ms·95백분위 68ms·최대 335ms, 평균 응답 2,305바이트였다. 채팅 조회 188건, 타임라인 조회 314건과 퇴장·재입장 후 아바타 복원을 확인했다. 브라우저 오류는 0건이었다. 12개 3D 화면이나 12명 음성 청취를 검증한 결과로 해석하지 않는다.

- 격리 복원에서 PGlite 데이터 디렉터리를 내보내고 새 인스턴스에 읽어 마이그레이션 26개 및 체크섬, 트랙·신고 RLS, 일반 권한 차단, WAV 2,304,044바이트와 WebP 1024×1024 해시를 확인했다. 해당 복원 구간은 347ms였다. Docker 엔진이 꺼져 있어 PostgreSQL 17의 pg_dump·pg_restore 및 실제 Supabase 복원은 미실행이다.
- 1차 Chrome 159.0.8154.113에서 리허설 중 대기열·공개 송출 요청 0회, 마이크 종료, 보컬 설정 복원·삭제, 게스트 청취, QR 표시, 비공개 8구간 반응 결과와 PNG 1080×1920·1080×1350을 확인했다. 대기 중 세션 조회는 6.8초에 4회였다.
- 모바일 크기 390×844에서 네트워크 복귀 820ms, 한글 초안 유지·전송, 화면 유지 모의 요청·해제, 3D 전환과 캔버스 복구, 재손실 시 경량 유지가 통과했다. 모바일 실물 기기는 사용하지 않았다.
- 두 계정의 공연 안내, 공연 중 팔로우, 종료 후 관객·공연자 화면 분리, 익명·타 계정의 결과 조회 거부(401·404)를 확인했다. 마지막 10초 타임라인과 종료 뒤 다음 예약은 모의 응답을 썼다. 공연 두 번과 팔로우 기록은 격리 DB에서 실제 생성했다.
- 1차 Chrome → Edge 159.0.4402.78의 로컬 WebRTC에서 청취 버튼 이후 반주 132ms, 음성 1,688ms, 입장 시작부터 음성까지 5,492ms였다. 관객 모의 단절 10회 후 반주 복귀 39~142ms, 음성 799~1,901ms, 복귀 후 반주 위치 차이 최대 63ms였다. 반주 정지 중 음성 유지, 전체 음소거, 감도·복귀 선택, 송출 중단, 공연자 네트워크 복구 후 수동 재시작을 확인했다. 마지막 5회는 100ms 지연을 설정했다. 최초 음성 수신까지 걸린 시간과 실제 소리 전달 지연은 서로 다른 측정값이다.

- 테스트 메일함에서 가입 검증, 취소와 재시도, 비밀번호 재설정 후 기존 세션 해제, 링크 재사용 거부와 새 로그인을 확인했다. 외부 메일은 발송하지 않았다.
- 운영자 화면은 격리 계정 3명 중 업로드 2명, 공연 시작 2명을 표시했다. 접근 권한을 분리했고, 예약 상세 및 새로고침, 자동 재생 방지, 모바일 카운트다운·관람 예정·ICS·공유·포스터와 서버 재시작을 확인했다.

### 최종본 재검사

- 첫 공연 버튼으로 이동할 때 로그인 복귀 경로에 `guide=first`만 추가로 허용했다. 잘못된 값, 중복 키와 다른 페이지 사용을 거부한다. 축소 채팅이 기본 표시되는 데스크톱에서는 카운트다운도 함께 보이도록 했다. 초기 린트의 계정 전환 의존성, CSS 선택자 순서와 테스트 문자열 지적을 수정하고 다시 검사했다.
- 보컬 감도 설정을 바꿀 때 Web Audio 그래프를 유지하도록 최적화한 뒤 린트, 포맷, 타입, 전체 테스트, 빌드를 다시 통과했다. 최종 빌드에서 `launch`, `voice --mix`, `voice --speech --startup-only`, `audio`를 재검증했다.
- 첫 안내 자동 열림, 로그인 복귀 주소, 비공개 연습 및 설정 복원, 게스트 청취, 결과 저장이 통과했다. 공개 프로필 주소에 임의 쿼리를 넣어도 공유 메뉴에 정규 주소만 남았다. 공유 메뉴는 모의 구현으로 전송 내용을 확인했다. 중복을 포함한 가상 트랙 5개에서 아티스트 4명을 1회 조회로 탐색했다. 안정된 빈 무대 조회는 6.8초 동안 3회였다.
- 최종 모의 마이크 시험에서 청취 선택 후 반주 131ms, 첫 음성 신호 1,101ms, 입장 시작부터 첫 음성 신호까지 4,589ms였다. 음성 시험 신호의 송수신 시각 차이는 일반 조건 67~81ms, 100ms 지연을 추가한 뒤 162~179ms였다. 같은 PC의 브라우저 내부 측정이라 실제 스피커나 헤드폰까지의 지연은 포함하지 않는다.
- 관객 네트워크 복구 10회 중 반주 38~120ms, 음성 661~1,789ms, 반주 위치 차이 최대 63ms였다. 공연자 오프라인 뒤 직접 마이크를 다시 켜서 송수신 및 빠른 종료까지 확인했다.
- 합성 대사 2구간에서 음성 감지부터 반주가 35%까지 낮아지는 데 146ms·142ms, 발화 종료 후 100%로 복귀하는 데 895ms·860ms가 걸렸다. 복귀 시간은 무음 확인 대기와 기본 460ms 페이드를 포함한다. 합성 대사의 첫 음성 감지는 청취 선택 후 3,915ms로 파일의 무음 구간을 포함하므로 네트워크 전송 지연으로 해석하지 않는다.
- `/audio-poc`의 Chrome·Edge 안정 상태 10회 표본에서 최대 위치 차이 약 31.5ms, 중간 입장 228ms(위치 차이 74ms), 재접속 189ms(위치 차이 7ms)를 확인했다.
- 모바일·일정·공연 여정·계정·혼합 부하는 1차 빌드에서 검사했다. 마지막 변경 후 별도 실기기 화면 유지, 20 FPS 미만 지속 시 자동 제안, -3 dBFS 경고의 화면 표시, QR 카메라 스캔, 모든 번역 화면과 장시간 내구성은 직접 확인하지 않았다.

## Production 확인 · 2026-12-30

[기능 커밋 925bbf9](https://github.com/skwon43/CHOandKwon/commit/925bbf9d4e9091ab5d9d0a75c02f086be7f7f186)의 [Vercel 배포](https://vercel.com/tntechskwon-6722s-projects/kc-first-stage/7i8nG7papHXjAiTYSYdu9XaaBySW) 성공 이후 [운영 도메인](https://kc-first-stage.vercel.app)에서 확인했다.

- 비로그인 상태에서 홈, 가입 및 이용 안내, 대기실이 열렸다. 첫 공연 버튼으로 로그인 화면에 들어가면 `/tracks?guide=first` 복귀 경로가 보존됐다. 공연장과 관리 페이지는 로그인으로 이동했다. 대기실에서 공개된 한 아티스트를 확인했다. 여러 아티스트 사이의 이동은 로컬에서만 확인했다.
- Chrome의 Test1으로 공연 준비 4단계, 기존 공연 결과와 감사 글, 공개 프로필 QR을 열었다. 주간 요약은 당시 최근 7일 8회, 직전 7일 6회였고, 관객 집계가 있는 공연은 4회였다. 일반 계정의 운영 화면 진입은 차단됐다. 외부로 공유하거나 운영 권한을 변경하지 않았다.
- 3D 공연장 연결, 화면 유지 선택과 해제, 경량 전환을 확인했다. 경량 모드에서 저장한 Warm vocal 설정이 기존 트랙의 비공개 리허설에서 복원됐다. 확인 후 Natural로 되돌리고 재생을 종료했다. 실제 모바일 기기의 절전 동작은 확인하지 않았다.
- 점검 시 진행 중이거나 예약된 공연이 없었다. 공개 공연과 마이크 송출을 시작하지 않았다. 실시간 믹스, 예약 카운트다운, 종료 직후 안내와 운영자 전용 집계는 운영에서 확인하지 못했다. 공개 문의 주소(`KC_SUPPORT_EMAIL`)는 미설정으로 나타났다.
- 운영 화면에서 발견한 첫 공연 버튼의 대비 부족, QR을 가리는 툴팁, 작은 보컬 저장·초기화 버튼을 후속 변경에서 보완했다. 로컬 브라우저 시험 `launch`에 버튼 배경과 최소 높이 44px, QR 접근성 이름과 툴팁 부재 검사를 추가했다.
- 후속 수정본은 운영 환경 변수가 없는 별도 사본에서 556개 파일 일치, 린트·포맷·타입 검사·빌드 및 Chrome 159.0.8154.113의 `launch` 검증을 통과했다. 390px 화면의 버튼·QR, 보컬 저장·복원·초기화, 모의 마이크 리허설, 권한과 결과 이미지 생성이 정상이며 빈 무대 세션 요청은 6.8초간 3회였다.

## 초대 운영 권고

1. **모집 전에** 담당자와 권한 만료 시각을 정하고 신고 접수·처리와 비밀번호 재설정 메일 실수신을 확인한다. 도메인 확정 후 실제 공개 문의 주소와 개인정보·권리·삭제 정책을 검토한다. 이용 안내만으로 절차가 완성되지는 않는다.
2. **리허설**은 아티스트 한 명, 운영자 한 명, 서로 다른 회선의 관객 2~3명부터 시작한다. 기기·브라우저, Wi-Fi와 이동통신, 이어폰, 음성 수신 시각, 반주 차이, 끊김과 주관 음질을 기록한다. 세션 토큰, 이메일, 음성 원본은 기록하지 않는다.
3. **초대 공연**은 체험 인원을 작게 잡고 무대 입장 실패 시 `/listen`을 안내한다. 복귀 5초·반주 차이 0.5초는 잠정 목표다. 반복 초과, 의도하지 않은 마이크 재송출, 타인 정보 노출, 운영자 대응 불가 시 추가 초대를 보류한다.
4. **종료 후** 참가자에게 ‘첫 곡을 듣기까지 어디서 막혔나요?’, ‘목소리가 반주에 묻힌 순간이 있었나요?’, ‘다음에도 찾아볼 아티스트가 생겼나요?’를 묻는다. 운영자는 신규 아티스트·팬 연결, 신규 가입자의 첫 공연, 재출연 수를 확인한다. 신규 가입자 중 관객도 포함되므로 업로드 비율을 아티스트만의 성공률로 해석하지 않는다.

### 실기기 기록 양식

| 항목 | 공연자 | 관객 A | 관객 B |
| --- | --- | --- | --- |
| 기기·OS·브라우저 버전 | | | |
| 입력·이어폰·스피커와 회선 | | | |
| 음성 경로와 지연·손실 표시 | | | |
| 듣기 이후 첫 음악·음성까지 | | | |
| 노래 중 목소리가 묻히는 구간 | | | |
| Wi-Fi 전환 뒤 반주·음성 복귀 | | | |
| 잠금·복귀 및 화면 유지 해제 | | | |
| 30분 후 발열·배터리 변화 | | | |
| 장애 시각과 재현 동작 | | | |

마이크는 참가자의 명시적 동의가 있을 때 연다. 공연자 연결을 복구한 뒤에는 송출 버튼을 직접 누르기 전까지 주변 소리가 전송되지 않는지 확인한다.

## 운영 비용과 남은 경계

- 세션 조회 절감은 빈 공연장에만 적용한다. 채팅·참가자 갱신과 WebRTC 중계 비용은 별도로 관찰한다. 빈 무대에서 시작한 즉석 공연의 발견은 한 주기 늦어질 수 있다. 브라우저 절전 시 백그라운드 타이머는 더 지연될 수 있다.
- 스튜디오와 운영자 페이지를 열 때 집계 쿼리가 각각 한 번 추가된다. 시간 범위가 커지면 DB 실행계획과 지연을 먼저 확인한다. 상시 외부 분석 전송은 없다. 입장 횟수와 반응은 고유 청취자 수가 아니다. 게스트 재방문, 공유 유입 전환율, 체류 시간과 실제 청취 여부를 추정하지 않는다.
- 실기기 iOS·Android, Bluetooth, 장시간 배터리, 이동통신 전환과 외부 TURN 경로는 별도 실측이 필요하다. 운영 환경의 Vercel 요청량, Supabase 연결·전송량, TURN 사용량, 실제 백업 복원, 발송 도메인과 신고 담당자를 확인한 뒤 공개 인원을 정한다.
- 문제가 생기면 직전 검증 앱을 복원하고 운영 데이터를 그대로 보존한다. 복구 중에는 새 공개 공연 등록을 중단하고 영향 받은 계정의 신고와 권리 요청을 따로 확인한다.

## 변경 파일

- `DECISIONS.md`
- `README.md`
- `REPORT.md`
- `ROADMAP.md`
- `docs/INVITE_READINESS_KO.md`
- `scripts/rehearse-backup-restore.mjs`
- `src/app/audio-poc/audio-room.module.css`
- `src/app/audio-poc/audio-room.tsx`
- `src/app/auth/page.tsx`
- `src/app/discover/artists/[publicId]/page.tsx`
- `src/app/discover/artists/artist-invite.tsx`
- `src/app/home.module.css`
- `src/app/listen/standby.tsx`
- `src/app/page.tsx`
- `src/app/playback/listener-mix.module.css`
- `src/app/playback/listener-mix.tsx`
- `src/app/playback/showcase-player.tsx`
- `src/app/profile/page.tsx`
- `src/app/showcases/manage/venue-pulse.tsx`
- `src/app/showcases/set-tools.tsx`
- `src/app/support/page.tsx`
- `src/app/tracks/artist-week.tsx`
- `src/app/tracks/page.tsx`
- `src/app/tracks/recap.tsx`
- `src/app/tracks/tracks.module.css`
- `src/app/venue/world-after-show.tsx`
- `src/app/venue/world-set-cue.tsx`
- `src/app/venue/world-show-controls.tsx`
- `src/app/venue/world-venue-hud.module.css`
- `src/app/venue/world-venue-hud.tsx`
- `src/audio/use-shared-playback.ts`
- `src/audio/use-vocal-activity.ts`
- `src/audio/vocal-activity.ts`
- `src/auth/return-to.ts`
- `src/showcase/artist-week.ts`
- `src/showcase/live-vocal-chain.ts`
- `src/showcase/use-live-performance.ts`
- `src/showcase/vocal-preferences.ts`
- `src/showcase/weekly-activity.ts`
- `src/venue/use-screen-awake.ts`
- `tests/auth-return-to.test.ts`
- `tests/launch.browser.mjs`
- `tests/showcase-public-schedule.browser.mjs`
- `tests/vocal-activity.test.ts`
- `tests/vocal-preferences.test.ts`
- `tests/weekly-activity.test.ts`
- `tests/world-extras.browser.mjs`
- `tests/world-journey.browser.mjs`
- `tests/world-voice-recovery.browser.mjs`
