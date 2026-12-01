# KC / FIRST STAGE 프로젝트 인수인계

**기준 상태 · 2026-11-30 · Phase 04 완료 · Phase 05 승인 대기**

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
| 04 · Audio Upload & Track Management | `/tracks`, 계정별 MP3·WAV 등록·수정·비활성화·삭제, 파일 헤더·프레임·크기·길이·권리 검증, 로컬 비공개 저장 | Chrome·Edge에서 정상·위조·초과·권한 시나리오와 재시작 유지 통과. 프로덕션 빌드, Vitest 총 20건, 인증·공연장·오디오 회귀 통과 |
| Shared Deployment Preparation | Supabase PostgreSQL/Kysely 분기, Supabase Storage 트랙 전송, Supabase 마이그레이션·RLS 준비, Vercel 설정 | 로컬 빌드와 트랙 브라우저 회귀 통과. 실제 Supabase/Vercel 프로젝트 연결과 공개 배포는 미실행 |

Phase 01과 02의 로컬 기준은 재생 위치 차이 500ms 이내와 중간 입장·재접속 각 5초 이내다. Phase 03 회귀에서 `/venue` 최대 차이는 416ms, `/audio-poc`은 393ms였고 중간 입장과 재접속은 200ms 이하였다. WebGL을 끈 390px 화면, 모션 감소 설정과 390px 인증 화면도 확인했다. 브라우저 미디어 위치를 측정했으며, 실제 스피커 출력 시차, 서로 다른 기기, 외부 네트워크, 20~30명 부하는 향후 검증 항목이다. [측정 방법과 회차별 결과](ROADMAP.md)

## 현재 코드에서 찾을 곳

| 위치 | 역할 |
| --- | --- |
| [src/app/page.tsx](src/app/page.tsx) | 제품 랜딩과 데모 진입 |
| [src/app/audio-poc](src/app/audio-poc) · [src/audio](src/audio) | 공용 오디오 플레이어, 서버 타임라인, 재생 위치 보정 |
| [src/app/venue](src/app/venue) · [src/venue](src/venue) | 공연장 UI와 렌더러, 임시 참가자와 이동 |
| [src/app/api](src/app/api) | 오디오 세션과 공연장 접속 상태 API |
| [src/auth](src/auth) · [src/profile](src/profile) · [src/db](src/db) | 인증 구성, 프로필 권한·DTO, PostgreSQL 호환 저장과 마이그레이션 |
| [src/app/auth](src/app/auth) · [src/app/profile](src/app/profile) | 가입·로그인 및 프로필 관리 화면 |
| [src/app/tracks](src/app/tracks) · [src/tracks](src/tracks) | 트랙 관리 UI, MP3·WAV 검사, 소유자 저장소와 파일 경로 경계 |
| [tests](tests) | Vitest 단위 테스트와 Playwright 로컬 브라우저 검증 |

오디오와 참가자 상태는 단일 로컬 Next.js 프로세스가 제공한다. 참가자는 400ms마다 상태를 갱신하고 마지막 갱신 후 4초가 지나면 목록에서 정리된다. 로그인 사용자는 공개 프로필 ID와 표시 이름을 사용하고, 비로그인 사용자는 페이지 수명의 임시 ID를 사용한다. 3D 렌더러는 오디오와 분리돼 있어 경량 화면에서도 공동 청취와 참가자 확인이 가능하다. [ARCHITECTURE.md](ARCHITECTURE.md)

Phase 04까지 데이터베이스는 외부 서비스가 없는 로컬 PGlite PostgreSQL 엔진이다. 서버 메모리에서 실행하며 인증·프로필·트랙 메타데이터 변경 뒤 압축 스냅샷을 `.data/`에 저장한다. 음원은 `KC_TRACK_STORAGE_DIR`에 저장한다. 이 방식은 단일 프로세스 검증용으로, 운영 배포나 다중 서버의 대체물이 아니다. 이메일 확인·비밀번호 복구·계정 삭제·RLS·운영 백업·오브젝트 스토리지·악성 미디어 검사는 구현하지 않았다.

## 다음 작업의 승인 지점

Phase 05는 제품 소유자의 별도 승인 후 시작한다. 원래 로드맵의 Phase 04에 함께 적힌 쇼케이스 일정·대기열·자동 공연 전환은 이번 승인에서 명시적으로 제외됐으므로 아직 구현하지 않았다. 쇼케이스를 Stage Credits보다 먼저 별도 단계로 둘지, Phase 05 범위를 어떻게 조정할지는 제품 소유자가 결정해야 한다. 저장소와 미디어 처리 기술은 잠정 선택으로 유지하고 유료 서비스·공개 배포·사업 모델 변경은 제품 소유자의 별도 결정을 따른다.

### 현재 인수인계 주의사항

- 소유자 전용 미리 듣기 API와 오디오 컨트롤은 구현돼 있으며 정적 검사와 단위 테스트를 통과했다. 브라우저의 실제 재생·구간 탐색과 소유권별 응답 검증은 아직 실행하지 않았다.
- 사용자가 로그인 문제 해결을 위해 `src/auth/server.ts`의 기본 로컬 URL, 허용 출처와 개발용 대체 비밀값을 수정했다. 이 변경은 보존했다. 운영 환경에서는 반드시 강한 `BETTER_AUTH_SECRET`과 정확한 `BETTER_AUTH_URL`을 설정하고, 알려진 개발용 대체값에 의존하지 않아야 한다.
- 다음 작업 순서는 미리 듣기 브라우저 테스트 → 문서의 최종 실측 갱신 → Phase 04 최종 승인이다. Phase 05 기능은 아직 시작하지 않는다.

## 이어서 읽을 문서

- 개발 규칙과 단계별 작업 방식은 [AGENTS.md](AGENTS.md)에 있다.
- 설치, 실행과 검증 명령은 [README.md](README.md)에 있다.
- 잠정 기술 선택과 미정 사항은 [DECISIONS.md](DECISIONS.md)에 있다.
- 랜딩과 공연장의 시각 방향은 [DESIGN.md](DESIGN.md)에 있다.
- 플랫폼, 라이브 공연, 유료 티켓의 초기 탐색 기록은 원문으로 보존한다. [Virtual_Concert_Platform.md](Virtual_Concert_Platform.md)
