# RELEASE-01 통합 인수 요약

기준 브랜치는 `chokara-dev`다. 원격 `main`의 마지막 확인 커밋은 `a70ff9ee3942ef76ee9adf4d994f96deb9755416`이다. UI-01·UI-02 시각 디자인은 제품 소유자 최종 검수 대기 상태다. PHASE-05-A 경제 설계는 기존 로컬 자료로 보존했다.

| 범위 | 인수 내용 |
| --- | --- |
| STABILIZE-01 | 줄바꿈만 바뀐 마이그레이션 체크섬 호환, 전용 DB 연결 트랜잭션, 권한·재생 회귀 정비 |
| SERVICE-01 | 공개 음악·아티스트 검색, 아티스트 프로필, 실제 라이브 공연 연결 |
| SERVICE-02 | 아티스트 팔로우, 곡 저장, 계정별 보관함과 공연 정보 |
| UI-01·UI-02 | 공통 디자인과 홈·탐색·프로필·보관함·Studio, 390px 레이아웃 |
| MEDIA-01 | 사용자 프로필 사진·배너·곡 커버 검증 및 처리, 비공개 이미지 저장과 공개 메타데이터 표시 |
| PLAYER-01 | 공통 레이아웃의 공동 청취, 지속 재생, 3D Presence·마이크 송출 분리, Studio와 데모의 재생 전환 |

PLAYER-01은 `78ea4d5d02054da12a56e757f1a7795fa20ec129`에 별도 보존했다. PGlite 검사 실행 순서 변경은 `ba369d3a2882959ee3c8fd436ff3c009a3accb48`에 보존했다. RELEASE-01은 배포 인수를 위한 검사와 문서 정리 단계다.

## 발행 판정

GitHub 읽기 권한으로 공개 저장소, 현재 `main`, 열린 PR과 대상 브랜치 상태를 확인했다. 기존 `main` 커밋 상태에서 Vercel 연동을 확인했으며 프로젝트 설정은 로그인 화면에서 중단됐다. 브랜치 발행과 PR 생성 시 Preview 배포를 안전하게 통제할 수 있다는 근거가 없어 로컬 커밋을 보존했다. GitHub Push, PR 생성, 운영 배포는 보류 상태다.

원격 `main` 이후 신규 이력의 각 변경 버전과 커밋 메타데이터를 검사했다. 실제 환경 파일·키·토큰, DB 스냅샷, 비공개 사용자 미디어, 로컬 로그·빌드·검수 ZIP은 발행 범위에서 제외했다. 이미지와 글꼴 바이너리는 각각 홈의 합성 정적 아트워크와 OFL 라이선스 Inter 글꼴임을 확인했다. 새 커밋은 이전에 사용한 GitHub `noreply` 작성자 정보를 유지한다.

공개 운영에 앞서 RELEASE-SEC-01의 Realtime 권한, 별도 Preview 자원, 운영 DB의 현재 마이그레이션과 복원 가능한 DB·Storage 백업을 확인한다.

## 인수 문서

- [DB 마이그레이션](DATABASE_MIGRATION.md)
- [Storage와 환경 변수](STORAGE_AND_ENV.md)
- [발행과 배포 체크리스트](DEPLOYMENT_CHECKLIST.md)
- [통합 테스트 보고](TEST_REPORT.md)
- [알려진 문제와 RELEASE-SEC-01](KNOWN_ISSUES.md)
