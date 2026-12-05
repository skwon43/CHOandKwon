# WORLD-SOCIAL-02-B · 상세 음악 프로필

기준은 `codex/world-social-02-a`의 `0f71eb966551af1e958613c3c3d4f60377b3c5a1`이다. 새 작업 브랜치는 `codex/world-social-02-b`다.

## 공연장 내부의 프로필

간편 메뉴의 ‘프로필 보기’를 선택하면 `/venue` 안에서 상세 창이 열린다. 다른 참가자의 프로필을 열면 같은 창의 내용이 바뀐다. 계정은 공연장이 발급한 기존 공개 ID로 식별하며, 상세 창은 프로필 대상이 나간 뒤에도 그 참가자의 현재 접속 상태를 반영한다.

- 간편 메뉴는 기존 아바타, 이름표, 채팅, 참가자 목록에 연결된다. 상세 창을 여는 동안 선택한 참가자의 링을 유지하고, 그 참가자가 떠나거나 창을 닫으면 해제한다.
- 공개 프로필 API의 `view=venue` 응답은 `publicId`, `displayName`, `artistName`, `bio`만 포함한다. 공개 아티스트 조회와 공개 공연 일정을 재사용하며, 예정 시각은 관람자 브라우저 설정에 맞춰 표시한다.
- 공개 아티스트 프로필과 현재 공연장 역할을 구분해 표시한다. 창에는 기존 API의 첫 페이지에 있는 공개 음원과 예정 공연을 표시한다. 전체 목록을 볼 수 있는 기존 아티스트 페이지는 별도 탭에서 열린다.
- 공통 비모달 창은 기본 위치와 드래그 이동, 최소화·복원, 닫기와 기본 위치 복원을 제공한다. 데스크톱 위치는 브라우저의 현재 로그인 계정별로 저장한다. 좁은 화면에서는 하단 시트로 전환한다.

## 상세 프로필 브라우저 검증

프로덕션 빌드의 `/venue`에서 Chrome 158을 사용했다. 닉네임이 같은 관객·아티스트 인증 계정으로 상호 조회했고, 테스트 공연 큐와 응답 경합을 재현할 때는 보조 계정도 사용했다. 다음 6개 항목이 통과했으며, 페이지 오류와 외부 출처 요청은 각각 0건이었다.

| 항목 | 결과 |
| --- | --- |
| 공개 정보 | 아티스트 배너·사진, 실제 공개 음원·예정 공연, 공연장 역할과 접속 상태 확인. 공연장용 응답의 허용 필드와 비공개 음원 제외 확인 |
| 데스크톱 창 | 폭 384px, 우측 기본 위치, 드래그 중 카메라 각도 유지, 경계 보정과 리사이즈, 최소화·닫기·기본 위치 복원, 새로고침 후 위치 복구 |
| 전체화면·모바일 | 네이티브 전체화면 안에 창 표시. 390px 화면에서 366px 하단 시트와 브라우저의 실제 터치 이벤트 확인 |
| 키보드·재생 | 방향키와 ESC 동작 확인. 채팅에서 프로필을 열고 이동·공동 재생·개인 일시정지·재개를 확인. 두 계정의 재생 위치 차이 28ms |
| 빠른 대상 변경 | 이전 대상의 실제 API 응답을 지연시킨 뒤 다른 계정의 상세 창을 열자 이전 요청이 취소되고 새 사용자 정보가 유지됨 |
| 퇴장 | 선택한 계정이 떠나면 열린 창이 공연장 밖 상태를 표시하고 그 계정의 공개 정보는 계속 조회 가능 |

## 기존 3D 회귀

정확한 프로덕션 빌드를 Chrome과 Edge의 두 인증 세션에서 `tests/world-chat.browser.mjs` 기본 모드로 실행했다. 채팅 왕복, 한글 입력, 말풍선 추적·소멸, 재접속, 전체화면·모바일, 공동 재생을 포함한 9개 항목을 모두 통과했다. 페이지 오류와 외부 출처 요청은 각각 0건이었다.

| 오디오 확인 항목 | 관측값 |
| --- | --- |
| 두 계정의 재생 위치 차이 | 78ms, 기존 1,000ms 미만 기준 충족 |
| 개인 일시정지 중 지연 조회 | 상대 오디오가 2,909ms 진행 |
| 개인 재개 | 서버 공동 위치와 88ms 차이 |
| 개인 음소거·볼륨 | 상대 재생 상태와 출력 설정 유지 |

`tests/world-user-menu.browser.mjs`의 간편 메뉴 회귀 7개 항목도 통과했다. 아바타·이름표·참가자 목록·채팅의 선택, 벽 가림, 전체화면·모바일, 사용자의 퇴장과 새 상세 창 연결을 Chrome과 Edge에서 검증했다. 이 실행의 공동 재생 위치 차이는 727ms였다.

Webpack 프로덕션 빌드, 프로필 공개 필드 검증 4개를 포함한 Vitest 36개 파일의 테스트 212개, 변경 소스와 테스트의 Biome 검사 및 `git diff --check`가 통과했다. 브라우저 검증은 루프백 서버와 각 실행에 전용인 로컬 PGlite DB에서 진행했다.

## 로컬 재현

[격리된 로컬 공연장 실행 절차](../world-social-01/REPORT.md)를 사용한다. 브라우저 스크립트마다 새 테스트 DB와 저장소를 사용한다.

```powershell
npm run build -- --webpack
npm test -- --configLoader native --no-cache
$env:KC_SHOWCASE_TEST_ORIGIN = "http://127.0.0.1:3000"
$env:KC_WORLD_MUSIC_PROFILE_EVIDENCE = ".data/world-social-02-b/profile"
node tests/world-music-profile.browser.mjs $env:KC_SHOWCASE_TEST_ORIGIN
# 새 테스트 DB의 서버를 실행하고 KC_SHOWCASE_TEST_ORIGIN을 갱신한다.
$env:KC_WORLD_CHAT_EVIDENCE = ".data/world-social-02-b/regression"
node tests/world-chat.browser.mjs $env:KC_SHOWCASE_TEST_ORIGIN
# 간편 메뉴 회귀도 새 테스트 DB와 그 서버 주소를 사용한다.
$env:KC_WORLD_USER_MENU_EVIDENCE = ".data/world-social-02-b/quick-menu-regression"
node tests/world-user-menu.browser.mjs $env:KC_SHOWCASE_TEST_ORIGIN
```
