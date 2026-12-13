# SUBLEVEL 01 파트너 인계 · WORLD-INTEGRATION-01

공유 대상은 GitHub의 `codex/world-integration-01` 브랜치다. 제품과 검증 자료의 기준은 로컬 `e0ea1be9b124d8f625191c96c4e6b44bfe2d168a`다. 이 기준은 공유 전 확인한 원격 `main`을 공통 조상으로 포함하며 `main` 기준 0개 뒤, 45개 앞이다. 게시용 커밋에는 이 문서와 해당 브랜치의 Vercel 자동 배포 제외 설정이 추가된다. 게시된 커밋은 `git ls-remote origin refs/heads/codex/world-integration-01`로 확인한다. `main` 병합, 운영 DB 변경, Vercel 배포와 공개 ART-03 전환은 별도 승인 단계다. [Vercel 브랜치별 자동 배포 설정](https://vercel.com/docs/project-configuration/git-configuration#gitdeploymentenabled)

`main`의 소셜 통합 기준은 `49f2e37cd7a961d402f6179b88ce5f572675da09`다. Gate F와 결합한 실제 `/venue`에서 기존 B-03, 31개 좌석, 보행면 28개, 충돌 영역 79개를 검증했다. 로컬 ART-03 매니페스트 SHA-256은 `40c0956a8d3bf6dd80786647ad9820e72a52505ecf52a26e43b36e4d98bfce1a`이며 비교 서버의 12개 에셋 길이와 해시가 일치했다. AVATAR-02는 인수 계약만 기록했다. 공용 모션, 신규 외형과 계정별 외형 선택은 후속 작업이다. [통합 보고서](REPORT_KO.md) · [A1 검증](STABILITY_A1_KO.md) · [에셋 검증](evidence/assets.json) · [AVATAR-02 계약](AVATAR_02_INTAKE_KO.md)

Git 이력의 발행 범위에서 로컬 DB, 실제 환경 파일과 비밀 키에 해당하는 파일을 확인하지 못했다. 기존 검수 로그에는 로컬 Windows 작업 경로가 포함돼 있다. 두 매니페스트가 참조하는 런타임 자산과 라이선스까지 `public/world`의 추적 파일 19개가 일치한다. 새 이력의 최대 파일은 ART-03 GLB 13,049,312바이트다. [GitHub 대용량 파일 기준](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github)

## 로컬에서 재현

1. 별도 검수 체크아웃에서 `git fetch origin` 후 `git switch codex/world-integration-01`로 브랜치를 연다. `git rev-parse HEAD`를 원격 브랜치 SHA와 대조한다.
2. `WORLD_LOCAL_PREVIEW=1`, 루프백 `BETTER_AUTH_URL`, 임시 `BETTER_AUTH_SECRET`, 별도 `KC_DATABASE_FILE`·`KC_TRACK_STORAGE_DIR`·`KC_MEDIA_STORAGE_DIR`를 지정한다. 검수 환경에는 운영 DB 연결값과 Supabase 자격증명을 두지 않는다. 의존성 설치, 프로덕션 빌드, 로컬 마이그레이션 뒤 같은 포트의 `/venue`에 접속한다. [환경 변수와 실행 명령](REPORT_KO.md#로컬-실행과-재현)
3. 새 로컬 DB에서 `check-seated-social.mjs`, `check-artist-follow.mjs` 및 `docs/world-blender-01/check-finish-functional.mjs`를 실제 인증 계정으로 실행한다. 같은 방의 동시 좌석 요청과 연결 교체는 `check-seat-race-api.mjs`에서 검증한다. 공연자와 공동 음원 테스트는 비어 있는 공연 큐와 스크립트 생성 테스트 음원을 사용한다. [착석·소셜 하네스](check-seated-social.mjs) · [팔로우 하네스](check-artist-follow.mjs) · [이동·공연 하네스](../world-blender-01/check-finish-functional.mjs) · [동시 착석·연결 교체](check-seat-race-api.mjs)

격리 PGlite에서 신규 마이그레이션 20개와 0017 복제본의 0018–0020 업그레이드를 검증했다. 기존 테이블 25개와 원장 17개 항목의 데이터가 보존됐고, 원장·소셜·신고 테이블 6개와 시퀀스 2개의 접근 제한 및 재실행을 확인했다. 운영자 브라우저는 신고의 접수·검토·해결과 저장된 감사 기록을 확인했다. [DB 원자료](evidence/pglite-migrations.json) · [운영자 원자료](evidence/moderation.json)

## 파트너 검수에서 남은 항목

### 같은 조건의 성능 재측정

Iris Xe, 936×624, DPR 1, 고정 합성 B-03 50명으로 비교했다. 아래는 동일 번들러를 사용한 교차 비교다. 두 비교의 전원 관측은 AC 미연결이었다.

| 비교 | BALANCED REF-01 FPS | HIGH REF-07 FPS | HIGH 풀링 p95 |
| --- | ---: | ---: | ---: |
| Webpack Gate F → 기존 통합판 | 39.56 → 40.45 | 28.40 → 27.85 | 50.1 → 50.0ms |
| Turbopack 기존 통합판 → A1 | 36.73 → 37.69 | 23.38 → 27.27 | 66.6 → 66.8ms |
| 제안 예산 | 57 이상 | 39 이상 | 35ms 이하 |

A1의 HIGH 회차별 p95 중앙값은 50.1ms로 같았고, BALANCED 풀링 p95는 33.5→53.0ms였다. 동일 Webpack 비교에서는 앞선 회차별 33.4→49.9ms 패턴이 재현되지 않았다. 가림 연산 자체는 37,560개 광선 대조에서 결과가 같았고 Node 측정에서 감소했다. 실제 브라우저의 안정적인 전체 FPS 개선 폭과 50인 예산 충족은 검증이 남았다. [계측 재현](PERFORMANCE_A1_KO.md) · [동일 Webpack 원자료](evidence/a1-gate-f-webpack-summary.json) · [A1 Turbopack 원자료](evidence/a1-candidate-fixed-summary.json) · [가림 대조](evidence/a1-sight-parity.json)

포즈를 고정해 아바타 표시를 켜고 끈 단일 HIGH 비교에서 A1 공연장 GPU 시간이 10.57ms로 7.1ms 목표를 넘었다. 아바타 GPU 추가 비용은 6.09ms로 11.1ms 예산 이내였다. [효과 분리 원자료](evidence/a1-browser-overhead.json)

파트너는 동일 장치에서 AC 연결, 드라이버·전원 계획·GPU 클록과 온도를 기록하고 같은 빌드 방식, 고정 카메라·무대 위상·해상도·LOD로 재측정한다. 732×470과 936×624의 4개 품질, 합성 0·10·30·50명과 실제 인증 2인은 따로 기록한다. 입장 직후와 예열 뒤 결과, GPU·CPU 시간, p95, 드로콜·삼각형·텍스처·전송 바이트를 보관한다.

### 세 계정 시나리오와 최종 화면

- A1 실제 Chrome·Edge에서 양방향 이동, 동·서 경사로, 관객 가드, E 착석·기립, 채팅과 말풍선, 공동 음원·조명 시계, 공연자 무대 접근이 통과했다. 경량 프로필의 팔로우·해제도 저장 상태를 재조회했다. [인증 2인 원자료](evidence/a1-native-integrated.json) · [팔로우 원자료](evidence/a1-native-artist-follow.json)
- A1 세 계정 결합 재시도는 착석 상대 선택, 차단 확인창에서 이동·착석 억제, 기존 채팅 삭제까지 확인했다. 차단 뒤 두 번째 공개 채팅의 POST 응답이 시간 제한을 넘겼다. 같은 결합 경로에서 새 메시지의 제3계정 수신, 차단 계정의 로그·말풍선 숨김, 재접속 뒤 차단 유지를 한 번 더 확인한다. A1 별도 실행에서는 3인 소셜 API의 양방향 차단·재접속, 모바일·전체화면 친구/DM/신고, 차단 후 새 3D 말풍선·로그 숨김이 각각 통과했다. 이전 통합판에서는 세 계정 전체 시나리오가 통과했다. [A1 결합 원자료](evidence/a1-native-seated-social-paced.json) · [A1 별도 API](evidence/a1-native-social-api.json) · [A1 별도 UI](evidence/a1-native-social-ui.json) · [A1 3D 말풍선](evidence/a1-native-desktop-bubble.json) · [이전 통합판 결합 원자료](evidence/seated-social-final.json)
- 브랜치 빌드에서 입구, 중앙홀, 무대, 라운지, 바와 천장, 착석 시야를 고정 카메라로 최종 검수한다. STANDBY·LIVE·PEAK에서 움직이는 조명·LED, B-03 가독성, 착석 선택 링과 말풍선, 램프 접촉과 HUD 겹침을 함께 본다. 기존 Gate F 자료를 시각 기준으로 쓴다. [Gate F 고정 8뷰](../world-render-01/evidence/gate-f/paired-eight-views.jpg) · [무대 영상](../world-render-01/evidence/gate-f/stage-motion.webm) · [착석 영상](../world-render-01/evidence/gate-f/seated-motion.webm) · [A1 착석 메뉴](evidence/a1-native-seated-avatar-menu.jpg)
- 이전 마이크 시험의 공연자 명시적 시작, 관객 방송 거부, WebRTC 수신과 녹음 음원 공유는 확인됐다. 수동 종료와 퇴장 정리까지의 전 구간은 별도 재검증한다. [마이크 원자료](evidence/microphone-focused.json)

## 향후 공개 ART-03 전환 · 파트너 검수 순서

현재 로컬 계정은 ART-03을 사용하며 Preview·Production은 기존 `/world/manifest.json`을 사용한다. 파트너의 전환 검수는 별도 승인한 스테이징에서 진행한다. [전환 계약과 관련 코드](ART_03_RELEASE_KO.md)

1. 위의 로컬 성능·브라우저와 시각 검수를 마친 뒤 스테이징 자산을 고정한다. 모델, 보행면·충돌 계획, 31개 좌석 앵커, 무대 제어와 라이트맵·프로브, B-03의 배포 URL·바이트·해시를 대조한다. 검수 기준의 추적된 `public/world` 파일은 19개이고, 기본 매니페스트의 에셋 참조는 5개다. 로컬 ART-03은 선택형 HDR을 포함해 12개, 25,148,612바이트를 참조한다.
2. 한 버전의 `worldArtManifestForMode` 선택을 페이지와 서버 방에 함께 연결한다. 해당 선택의 매니페스트와 서버의 보행면·충돌 및 `seatsEnabled`를 검증한다. 캐시된 이전 클라이언트와 새 서버가 서로 다른 좌석 계약을 쓰는 경우를 재현한다.
3. 스테이징 인증과 모드 경계, 재접속·리스 교체, 좌석 점유·기립, 관객·공연자 권한, 공동 음악·조명 시계, 채팅 차단·신고를 실제 두 계정 이상으로 확인한다. 구버전으로 되돌릴 때도 페이지와 서버의 자산 버전 및 활성 좌석 상태를 함께 확인한다. 공개 전환은 스테이징 증적과 되돌리기 결과를 검토한 뒤 별도로 승인한다.

업로드 경로에서 `.vercelignore`를 사용한다면 실제 포함 집합을 런타임 import와 매니페스트에 대조한다. 현행 규칙의 광범위한 `docs/` 아래 제외와 EXR 제외는 스튜디오 런타임의 `interior-instances.ts`·`optimized-crowd.ts` 및 선택형 HDR 파일에 해당한다. Vercel에서 그 업로드를 빌드한 결과는 후속 스테이징 검수에서 확인한다. [업로드 제외 규칙](../../.vercelignore) · [렌더러 import](../../src/venue/preview-scene.ts) · [ART-03 참조](../../public/world/art-03/manifest.json)
