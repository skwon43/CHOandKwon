# RELEASE-01 발행과 배포 체크리스트

## GitHub 발행

- [x] 읽기 전용으로 `skwon43/CHOandKwon`이 공개 저장소이며 원격 `main`이 `a70ff9ee3942ef76ee9adf4d994f96deb9755416`임을 확인했다. 최초 조회에는 `chokara-dev`와 열린 PR이 없었다.
- [ ] 운영자가 Vercel 프로젝트의 Git 연결, Root Directory, Production Branch, Ignored Build Step과 브랜치별 배포 규칙을 읽기 전용으로 확인한다. 기본 Git 연동은 비프로덕션 브랜치 Push와 PR에서 Preview를 생성할 수 있다. [Vercel 환경 구분](https://vercel.com/docs/deployments/environments) · [Vercel Git 배포 설정](https://vercel.com/docs/project-configuration/git-configuration)
- [ ] `chokara-dev` 최초 Push와 PR 생성에서 승인되지 않은 배포가 취소되거나 생략된다는 실제 설정을 확인한다. 승인된 Preview가 필요한 경우 접근 보호, 별도 비운영 Supabase 프로젝트와 비공개 Storage의 적용을 확인한다. 화면에서는 환경명과 연결 대상만 확인한다. [Vercel 환경 변수 범위](https://vercel.com/docs/environment-variables)
- [ ] 위 조건과 최종 전체 발행 이력의 검토가 충족되면 `main` 최신 SHA와 `chokara-dev` 상태를 다시 읽어 선형 발행인지 확인한다. `git push -u origin chokara-dev` 다음 `git ls-remote origin refs/heads/chokara-dev`로 SHA를 대조한다.
- [ ] Preview 조건까지 충족되면 `chokara-dev` → `main` PR을 열어 검토 상태로 유지한다. PR에 기능, DB·Storage 변경, 테스트 결과, 배포 선행 조건과 Realtime 제한을 담는다.

## 운영 승인 후 순서

1. RELEASE-SEC-01의 권한 검증을 완료하고 승인된 격리 환경에서 게스트 청취와 공연자 송출의 수용 조건을 확인한다. [알려진 문제](KNOWN_ISSUES.md)
2. 운영 프로젝트 식별자와 적용 마이그레이션 원장을 대상 운영자가 확인한다. 복구 지점, 논리 백업과 별도 Storage 백업을 확보한 뒤 격리 복원으로 확인한다. [DB 마이그레이션 인수](DATABASE_MIGRATION.md)
3. 승인된 환경별 비밀과 DB·Storage 대상을 대조하고 음원·아트워크의 비공개 정책, 모바일·게스트 라이브 브라우저 권한을 확인한다. [Storage 및 환경 인수](STORAGE_AND_ENV.md)
4. 점검 시간에 대상이 승인된 전용 작업 환경에서 누락된 마이그레이션을 순서대로 적용한다. 원장과 테이블·외래 키·RLS·버킷을 확인한 후 승인된 애플리케이션 배포를 진행한다.
5. 인증, 발견·보관함, 운영용과 분리된 테스트 트랙의 비공개 미리 듣기와 라이브 재생, 이미지와 권리 철회, 공연 전환을 관측한다. 실패 시 쓰기와 추가 배포를 중단하고 인수 문서의 롤백·복원 기준으로 판단한다.

RELEASE-01에서 확인된 범위는 GitHub 읽기와 격리 로컬 실행이다. Vercel은 로그인 화면에서 중단됐으며 운영 DB·Storage 연결과 신규 배포는 `NOT_RUN`이다.
