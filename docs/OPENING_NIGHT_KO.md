# FIRST STAGE 첫 베타 공연 준비 01~10

2026-12-30 · [직전 초대 공연 준비](INVITE_READINESS_KO.md)에 이어 첫 공연 준비부터 공연 후 팬과의 연결까지 다룬다.

## Production 적용과 실제 웹 검증

- 운영 DB `first-stage-shared`에서 기존 26개 원장의 체크섬을 대조했다. 프로젝트의 `scripts/migrate-supabase-database.mjs`로 승인된 `0027_artist_spotlight.sql`만 트랜잭션으로 적용한 뒤 GitHub [기능 커밋 70bcc8d](https://github.com/skwon43/CHOandKwon/commit/70bcc8db6d3d561af13f020e1bbbf20631a3e5a3)를 main에 푸시했다. [Vercel 배포 성공](https://vercel.com/tntechskwon-6722s-projects/kc-first-stage/67Ea3sZxgdFXYsw5uCY4xCmqQJ24)과 [운영 도메인](https://kc-first-stage.vercel.app)에서 새 UI를 확인했다.
- 적용 후 체크섬, 선택 열 5개, 삭제 시 연결을 비우는 외래 키, 부분 인덱스가 일치했다. 프로필·트랙 수는 전후 동일했고 새 공개 정보는 모두 비어 있었다. `tracks`와 `artwork`는 비공개이며 용량과 형식 설정이 일치했다.
- 기존 배포 검사에서 `showcase_metrics`와 `venue_retention_status`가 누락되어 검사 대상을 보완하고 실제 0027 열·외래 키·인덱스 확인을 추가했다. `npm run release:check:supabase`를 다시 실행해 27개 원장, 36개 테이블 RLS, 서버 전용 24개 테이블의 직접 CRUD 권한 차단과 두 버킷을 확인했다. 메모리 PGlite에서 적용 전과 열·인덱스가 달라진 경우를 감지하고 정상 적용 후 통과했다. 변경 후 린트·포맷·타입 검사도 통과했다.
- Supabase 보안 점검에서 [RLS 사용 및 정책 없음](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy) 정보 36건은 전후 동일했다. 기존 `artist_profiles`에는 클라이언트 역할의 테이블 권한이 남아 있지만 허용 행 정책이 없고 `anon`, `authenticated` 역할로 각기 읽기 전용 조회 시 보이는 행은 0개였다. 이 테이블은 직접 권한을 회수한 24개와 구분한다. 별도 권한 변경은 하지 않았다.

| 범위 | 운영에서 확인한 내용 |
| --- | --- |
| 비로그인 | 청취 페이지 대기 상태·아티스트 탐색·공개 곡 목록과 빈 일정을 확인했다. 스튜디오 안내·공연장·무대 관리 페이지는 원래 목적지를 유지해 로그인으로 이동했다. |
| 스튜디오 | 기존 Chrome Test1에서 준비 상태가 2/4 → 공연 결과 열기 3/4 → 본인 트랙 미리듣기 재생 4/4로 바뀌었다. 비공개 리허설과 입력 검사 메뉴를 열고 미리듣기를 종료했다. 재방문 시 화면 한정 단계가 초기화되어 2/4로 돌아왔다. |
| 지난 공연 | 집계 행이 없는 예약 공연은 —로 표시됐다. 기록이 있는 다른 공연에서 최대 관객 1명, 입장 2회, 반응 0회가 DB와 일치했다. 기존 공연의 영상 생성을 취소하고 다시 저장해 WebM 3,660,466바이트, VP8 720×1280, 프레임 207개, 마지막 프레임 9.964초, 오디오 트랙 0개를 확인했다. |
| 대표곡·보관함 | 프로필에 장르와 외부 플랫폼 3종, 본인 트랙 4개와 지정 해제 선택지가 표시됐다. 기존 공개 프로필과 보관함이 열렸다. 프로필을 바꾸거나 외부에 공유하지 않았다. |
| 3D와 권한 | Chrome에서 SUBLEVEL 01 연결, 5번 Running Man 선택과 아바타 움직임, 자동 모드 복귀와 퇴장을 확인했다. 일반 계정은 관리 화면에 접근할 수 없었다. 운영자용 주간 집계 쿼리는 운영 DB에서 읽기 전용으로 정상 실행됐다. |

### 남은 확인

검증 당시 예정·진행 공연과 유효한 무대 운영자가 없었다. 향후 한 시간 유효한 신고 담당 권한도 없어 실제 초대 전 담당자 지정이 필요하다. 48시간 이상 지난 채팅은 없었다. 권한 부여, 추가 공개 공연, 실제 마이크 사용은 하지 않았다. 운영자 화면·중계량 경고, 합동 춤, 실제 일정 알림과 대표곡 저장·교차 계정 차단은 격리 환경에서 검증했다. 외부 회선과 실제 기기 음성 테스트는 별도다.

## 사용 방법과 경계

| 순서 | 직접 확인할 곳 | 이번에 바뀐 점 |
| --- | --- | --- |
| 01 | 리허설·공연장 마이크 검사와 음성 연결 상태 | 측정한 피크와 발성 길이로 무음에 가까움, 짧음, 약함, 적정, 강함, 과다를 구분한다. 적정 범위는 −18~−6 dBFS로 가정했다. 입력 게인 변경은 직접 선택한다. 송수신 음성 표본에 kbps를 추가했다. |
| 02 | 무대 운영자 화면 `/showcases/manage` | 접속 기한이 유효한 공연장 관객 수를 표시한다. 설정된 관객 상한의 80%부터 청취 페이지 안내를 권한다. 음성 청취자·kbps·분·중계 비율을 입력하면 송신량과 중계량을 추산한다. 잔여량과 단가는 선택 입력이다. |
| 03 | 같은 화면의 운영 점검 | 앞으로 한 시간 유효한 신고 담당 권한과 48시간 이상 경과한 채팅 잔여분을 확인한다. 사용자 표시 기한 24시간과 일별 정리 주기는 유지한다. 프로필 저장 요청 본문은 JSON 해석 전에 8 KiB로 제한한다. |
| 04 | `/tracks` 첫 공연 안내 | 활성 음원, 실제 미리듣기 재생, 예약·공연, 결과 열람을 4단계로 표시한다. 현재 목록 기준이며 미리듣기와 결과 열람은 화면을 나가면 초기화된다. |
| 05 | `/listen` 대기 및 공연 중 | 실제 공개 일정에서 다음 무대와 이어지는 순서를 현지 시각으로 보여준다. 뒤의 최대 세 공연에 각각 알림을 설정할 수 있다. |
| 06 | `/venue` 공연 중 3D 댄스 패널 | 공연자의 지정 동작을 우선한다. 그 외에는 같은 동작을 하는 두 명 이상이 있으면 가장 많은 동작을 추천하고 동률은 낮은 번호를 택한다. 걷거나 앉은 사람은 제외한다. 숫자와 버튼으로 직접 합류하고, 3명부터 강조한다. 동작 줄이기 설정을 따른다. |
| 07 | `/profile` 및 공개 아티스트 상세 | 장르, 대표곡 한 개, Instagram·YouTube·SoundCloud 계정명을 선택 입력한다. 대표곡은 본인이 올리고 권리가 유효한 활성 곡만 가능하다. 공개 화면은 유효한 대표곡을 먼저 표시한다. 외부 계정 소유 여부를 인증하지 않는다. |
| 08 | `/tracks` 공연 결과 | 포스터와 QR, 공연 통계, 반응 구간을 움직이는 10초 세로 카드로 저장한다. 720×1280, 목표 24fps, 무음이다. 실제 무대 영상·관객·마이크·음원을 캡처하거나 서버로 올리지 않는다. 인코더 미지원 시 기존 PNG를 이용한다. |
| 09 | `/listen`, `/library` 기기 알림 | 시간순으로 저장 일정을 열고 제거할 수 있다. 같은 브라우저를 공유하는 사람에게도 보인다. 10분 전 안내에는 열린 사이트가 필요하다. 변경된 일정은 상세에서 확인한다. |
| 10 | 운영자 주간 지표와 게스트 청취 | 최근 7일에 생성되어 유지 중인 팔로우 쌍을 직전 7일과 비교한다. 가입 대비 업로드, 업로드 대비 공연, 가입 대비 팔로우, 지난주 공연자 중 재공연 비율을 분모와 함께 보여준다. 분모가 없으면 —로 표시한다. 게스트의 재생 클릭부터 반주 시작까지는 해당 화면에서만 측정한다. |

## 최적화와 인프라 영향

- 패널을 열었을 때만 기존 WebRTC 통계를 순환 조회한다. 연결별로 같은 오디오 RTP 카운터 두 개를 비교하고 연결 변경, 카운터 초기화, 120초를 넘은 표본은 건너뛴다. 첫 표본에는 속도가 없을 수 있다. 해당 연결 하나의 속도이며 전체 전송률은 아니다.
- 방의 기존 참가자 상태에서 댄스를 계산한다. 새 실시간 채널이나 프레임별 네트워크 전송은 없다. 일정도 기존 응답을 이용하고 알림 목록은 변경·가시성·만료 시 갱신한다. 영상 코드는 내보낼 때만 로드하고 취소·탭 숨김 시 중단한다.
- 서버 비용 증가는 소유자 프로필의 선택 가능한 트랙 조회와 운영자 페이지의 집계 쿼리가 중심이다. 신규 상시 작업, 외부 분석 서비스, 유료 서비스, 추가 패키지는 없다. 주간 집계는 방문별 실시간 지표나 청취 증명이 아니다.
- 기존 P2P 구조에서 공연자 업로드는 관객 수에 비례한다. 예시로 10명 × 48 kbps는 0.48 Mbps다. 45분 전부 중계 시 단방향 음성 약 0.162 GB다. 네트워크 부가 전송과 공급자별 정산 방식은 별개다. 청취 전용 관객도 음성 연결 수에 포함해야 한다. `/listen`은 3D 방 인원에는 포함되지 않는다.

## 데이터와 배포 전 확인

- [0027_artist_spotlight.sql](../src/db/migrations/0027_artist_spotlight.sql)은 기존 `artist_profiles`에 선택 열 5개와 부분 인덱스를 추가한다. `tracks.public_id` 외래 키는 삭제 시 비운다. 기존 RLS를 유지하고 쓰기 트랜잭션에서 트랙의 소유·권리·활성을 확인하며 공개 조회에서 재검사한다. 임의 URL은 허용하지 않는다.
- 이전 DB에서는 열 존재 여부를 확인하고 대표곡 설정을 숨긴다. 확인 결과는 프로세스별로 최대 60초 캐시한다. 운영 적용 시 승인과 복원 지점 확인 후 해당 DB에 0027을 적용하고 원장·열·외래 키·RLS를 검증한다. 이후 코드 배포와 두 계정 교차 권한 확인이 필요하다. 되돌릴 때는 이전 코드로 복귀하고 데이터 열은 보존한다.
- 사업 모델, 크레딧, 공개 접근 정책에 변경이 없다. 실제 출시 전 다른 네트워크의 송수신 음질·지연, 장시간 부하, 실제 단말과 운영 권한·메일 전달 상태는 별도 확인한다.

## 검증 기록

로컬 Windows 한 대에서 Node 24.14.0, Chrome 159.0.8154.113, Edge 159.0.4402.78, PGlite, Playwright를 사용했다. 운영 환경 변수와 데이터를 가져오지 않은 C 드라이브의 사본에서 시나리오별 임시 DB와 저장소를 만들었다. 마이크는 테스트 입력만 사용했고 외부로 송출하지 않았다.

| 시나리오 | 관찰 결과 |
| --- | --- |
| 기본 검사 | 86개 파일의 Vitest 466건 통과. 린트·포맷·타입 검사와 Next.js 빌드 통과. 상위 사용자 폴더의 별도 잠금 파일을 무시한다는 경고가 있었고 프로젝트 빌드는 완료되었다. |
| 로컬 백업 복원 | 마이그레이션 27개, 권한과 대표곡 연결, 2,304,044바이트 음원 및 커버 체크섬 일치. 로컬 백업·복원 구간 397ms. 실제 운영 백업은 다루지 않았다. |
| `voice --mix` | 공연자 Chrome, 관객 Edge. 첫 마이크 수신 1,696ms. 반주 멈춤 중 새 음성 수신, 음소거·복귀, 입력 중단·회복을 확인했다. 브라우저 오프라인 해제부터 10회 전부 새 스트림 수신까지 671~1,811ms, 반주 복귀 40~119ms, 복귀 후 반주 최대 차이 31ms. 후반에 네트워크 지연 100ms를 모의했다. 공연자 단절 후 직접 재시작·중단도 확인했다. |
| `voice --startup-only --listeners 10 --meter` | 공연자 한 명과 관객 10개 독립 세션. 첫 수신 2,165ms, 공연자 패널 한 연결 92 kbps. 추가 9개 청취 페이지는 순차 입장해 버튼 클릭부터 수신까지 1,451~1,739ms. 모두 연결된 뒤 6초간 10개 수신 카운터 증가, 각각 약 95 kbps, 전체 반주 최대 위치 차이 30ms. 외부 STUN·TURN을 사용하지 않았다. |
| `auth`·`account` | 서로 다른 계정, 중복 가입·잘못된 암호 처리, 로그인 복원, 다른 출처의 프로필 수정 거부, 로그아웃, 공연장 계정 전환 통과. 로컬 메일 대역에서 복구 링크 만료·1회 사용·세션 회수 확인. |
| `schedule` | 운영자 전용 지표와 일반 계정 접근 차단, 3명 가입 → 2명 업로드 → 2명 공연, 잔여 전송량 경고, 네 화면 크기, 일정 변경·ICS·포스터, 재시작 후 조회 통과. 브라우저의 공유 대상 선택은 모의했다. |
| `launch` | 4단계 안내, 비공개 마이크 검사와 설정 저장·삭제, 한글 3,000자로 8 KiB 초과 시 413, 다른 계정의 대표곡 지정 거절과 소유자의 비활성화·복귀, 공개 응답 분리, 일정 알림 유지·해제, QR과 8구간 반응, PNG 2종 통과. Chrome에서 영상 내보내기를 취소한 뒤 다시 저장하고 720×1280으로 재생했다. 2회 검사에서 각각 3,683,517바이트와 3,668,814바이트였다. 게스트 반주 시작은 각각 92ms와 89ms, 빈 무대 6.8초간 세션 조회는 매번 3회였다. |
| `audio` | `/audio-poc` 10개 표본 최대 차이 27.4ms. 중간 합류 211ms, 네트워크 복귀 뒤 190ms. |
| `chat --delivery-only`·`mobile` | 두 창 채팅 준비 1,035/1,042ms, 6회 전달 833~867ms. 모바일 크기에서 채팅 초안·터치 전송, 복귀 805ms, 절전·화면 회전, 아바타 복구, 감도, 사진·무음 영상과 두 번째 그래픽 컨텍스트 손실 후 경량 전환 통과. 키보드와 화면 유지 권한은 시뮬레이션이다. |
| `dance` | 대기 중 1~9·0 동작을 양쪽에서 확인하고 2→4→6→7 콤보, 채팅 중 키 분리, 숫자패드·걷기 복귀, 390×844·844×390·360×740 터치와 자동 댄스 초기화를 검증했다. 중간 입장 때 10개 표본의 동작 위상 차이는 6~11ms였다. |

## 동시 접속과 수정 이력

- Chrome 두 세션에서 공연자와 3D 관객이 같은 테스트 공연을 재생했다. 나머지는 별도 로그인 API 세션으로 움직임과 채팅·일정을 조회했다. 일부 계정으로 아바타 변경과 퇴장·재입장 복원, 잘못된 스타일 및 다른 연결 키 거부를 표본 검사했다. 브라우저 30대의 렌더링이나 30명 음성 수신을 재현한 수치로 해석할 수 없다.
- 12세션 30초에서 API 입장 140ms, 움직임 930건의 중앙값 67ms, 95백분위 95ms, 최댓값 187ms였다. 움직임 응답 본문 합계 2.17 MB, 두 브라우저 반주 18개 표본 최대 차이 37ms였다. 서로의 응원과 앙코르, 5번 합동 댄스 참여가 반영됐다.
- 30세션 60초에서 API 입장 366ms, 움직임 5,040건의 중앙값 172ms, 95백분위 211ms, 최댓값 255ms였다. 500ms 초과 0건, 세션 조회 1,634회, 채팅 조회 980회였다. 두 브라우저 반주 35개 표본 최대 차이 84ms로 0.5초 이내였다. 응원·앙코르와 합동 댄스, 퇴장과 재입장 복원도 통과했다.
- 30세션에서 API 한 번에 받는 움직임 응답은 평균 5,389바이트, 표본 전체는 27.16 MB였다. 12세션의 평균 2,334바이트에 비해 증가했다. 값은 초기 동작 변경을 포함하고 실제 브라우저 트래픽·음원·HTTP 헤더를 제외한 응답 본문이다. 참가자 전원 상태를 보내는 현재 구조에서 규모를 더 늘리기 전에 외부 DB 지연, 전송량과 방 잠금 대기 시간을 측정한다.
- 이전 DB의 탐색 검사 두 건이 새 열을 참조해 실패했다. `tests/discovery.test.ts`의 초기 마이그레이션 환경으로 재현했다. 열 존재 확인과 이전 응답 경로를 추가한 뒤 관련 13건과 전체 466건이 통과했다.
- 첫 합동 댄스 시험에서 모션 줄이기가 적용된 관객은 경량 모드여서 버튼이 없었다. 3D 관객으로 변경한 뒤에도 입장 직후 1~5번이 빠르게 바뀌는 중에 클릭하면 5번을 확인하지 못했다. UI에서 렌더러와 방이 모두 준비된 뒤에만 춤을 선택하게 하고, 검사에서는 최종 제안이 5번 Running Man인지 확인한 뒤 눌러 서버에서 돌아온 선택 상태까지 검사했다.

## 초대 규모 판단

- 실측 표본 95 kbps를 10명에게 보낸다면 단방향 음성 송신만 약 0.95 Mbps다. 같은 속도로 45분 내내 전부 중계하면 약 0.321 GB다. 운영 화면 예시 48 kbps는 고정 비트레이트가 아니다. 운영자 계산기에 실제 목소리와 설정으로 얻은 표본을 넣고 공급자 잔여량과 대조한다.
- 첫 외부 리허설은 서로 다른 기기와 네트워크에서 관객 수를 점진적으로 늘리며 진행한다. 공연자 업로드 여유, 반주 대비 보컬 음량, 연결 경로, 재접속 후 청취 상태를 확인한다. 회선 변경 중에는 공연자가 송출을 직접 재개한다. 테스트 전에 권한과 공개 여부를 확인한다.
- 정식 공개 전 운영 담당자를 정하고 신고·계정 복구·배포 단위 백업 복구 절차를 실제로 확인한다. 마이크·외부 전송과 상업 공개에 필요한 별도 검토는 이 로컬 점검으로 대체되지 않는다.

## 재현 명령

운영 키와 `.env.local`이 없는 별도 사본에서 실행한다. 다음의 브라우저 검증 스크립트는 각각 임시 DB와 테스트 계정을 준비하고 마친 뒤 해당 로컬 서버를 종료한다. 새 사본은 먼저 `npm ci`를 실행한다.

```powershell
npm run lint
npm run format:check
npm run typecheck
npm run build
npm test -- --maxWorkers=1
node scripts/rehearse-backup-restore.mjs --embedded
node scripts/verify-venue-local.mjs launch
node scripts/verify-venue-local.mjs schedule
node scripts/verify-venue-local.mjs auth
node scripts/verify-venue-local.mjs account
node scripts/verify-venue-local.mjs audio
node scripts/verify-venue-local.mjs chat --delivery-only
node scripts/verify-venue-local.mjs mobile
node scripts/verify-venue-local.mjs voice --mix
node scripts/verify-venue-local.mjs voice --startup-only --listeners 10 --meter
node scripts/verify-venue-local.mjs load 12 30 --live --ovation --circle
node scripts/verify-venue-local.mjs load 30 60 --live --ovation --circle
node scripts/verify-venue-local.mjs dance
git diff --check
```

## 변경 파일

기능 커밋의 코드·검증 파일 47개와 운영 점검 후 보완한 검사 스크립트 1개를 포함한다. 문서는 이 보고서와 저장소 루트의 README, ROADMAP, REPORT, DECISIONS, ARCHITECTURE다.

### src

- `src/app/api/profile/route.ts`
- `src/app/audio-poc/audio-room.tsx`
- `src/app/discover/artists/[publicId]/page.tsx`
- `src/app/discover/discovery.module.css`
- `src/app/library/page.tsx`
- `src/app/listen/listen.module.css`
- `src/app/listen/page.tsx`
- `src/app/playback/owner-preview.tsx`
- `src/app/profile/profile-manager.tsx`
- `src/app/showcases/encore-film.ts`
- `src/app/showcases/manage/sound-budget.tsx`
- `src/app/showcases/manage/venue-pulse.tsx`
- `src/app/showcases/my-nights.module.css`
- `src/app/showcases/my-nights.tsx`
- `src/app/showcases/poster.ts`
- `src/app/showcases/print-card.tsx`
- `src/app/tracks/page.tsx`
- `src/app/tracks/recap.tsx`
- `src/app/tracks/studio-guide.tsx`
- `src/app/tracks/tracks-manager.tsx`
- `src/app/tracks/tracks.module.css`
- `src/app/venue/world-show-controls.module.css`
- `src/app/venue/world-show-controls.tsx`
- `src/app/venue/world-venue-experience.tsx`
- `src/app/venue/world-venue-hud.module.css`
- `src/app/venue/world-venue-hud.tsx`
- `src/db/migrations/0027_artist_spotlight.sql`
- `src/db/types.ts`
- `src/discovery/repository.ts`
- `src/profile/repository.ts`
- `src/profile/schema.ts`
- `src/profile/spotlight-ready.ts`
- `src/showcase/room-budget.ts`
- `src/showcase/use-live-performance.ts`
- `src/showcase/voice-budget.ts`
- `src/showcase/voice-diagnostics.ts`
- `src/showcase/weekly-activity.ts`
- `src/venue/dance-circle.ts`

### scripts

- `scripts/check-supabase-readiness.mjs`
- `scripts/rehearse-backup-restore.mjs`

### tests

- `tests/dance-circle.test.ts`
- `tests/launch.browser.mjs`
- `tests/showcase-public-schedule.browser.mjs`
- `tests/spotlight.test.ts`
- `tests/stage-sound.test.ts`
- `tests/weekly-activity.test.ts`
- `tests/world-load.browser.mjs`
- `tests/world-voice-recovery.browser.mjs`
