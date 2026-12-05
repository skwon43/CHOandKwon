# WORLD-UI-03 브라우저 검증

상세 음악 프로필 기준 커밋 **90c7cf255fd34b2164193fd0e358023f55f673ac**과 HUD 후보를 각각 Next.js Webpack 프로덕션으로 빌드했다. 두 빌드의 기존 `/venue`를 별도의 루프백 PGlite 데이터베이스에서 열었다. 전후 화면은 같은 Chrome, 실제 인증 계정 한 명, 동일한 진입 카메라, 렌더 버퍼, 무대 대기 상태로 맞췄다.

| 화면 | 변경 전 | 변경 후 | 상단 그룹 외곽 면적 합 | 무대 카드 면적 |
| --- | --- | --- | --- | --- |
| 데스크톱 1440×900 | [화면](evidence/before-desktop.png) | [화면](evidence/after-desktop.png) | 113,030 → 19,874 CSS px² | 26,208 → 13,720 CSS px² |
| 모바일 390×844 | [화면](evidence/before-mobile.png) | [화면](evidence/after-mobile.png) | 34,215 → 19,022 CSS px² | 20,677 → 13,720 CSS px² |

기존 면적은 배경을 가진 긴 헤더의 외곽 사각형이다. 개선판은 브랜드, 연결 상태, 조작 버튼 그룹의 외곽 사각형 세 개를 합산했다. 무대 카드에는 약 48%와 34% 작은 면적을 사용했다. [기준 원자료](evidence/before-browser.json) · [개선 원자료](evidence/after-browser.json)

## 기능 회귀

- 아이콘 세 개의 접근성 이름과 실제 마우스 툴팁, 44×44 CSS px 이상의 조작 영역을 확인했다. 데스크톱 상단 중앙 정렬과 그룹 사이의 클릭 투과, 390×844 및 320×720 세로와 844×390 가로의 겹침 및 스크롤을 확인했다.
- Chrome과 Edge의 실제 인증 계정 두 개로 설정을 열고 그래픽 품질을 변경했다. 상단 접속 인원 2명의 목록에서 간편 메뉴와 상세 음악 프로필을 열었다. 네이티브 전체화면에도 공연장, 음악 플레이어, 상세 프로필이 함께 표시됐다. [전체화면 상세 프로필](evidence/after-fullscreen-profile.png)
- 나가기 확인 창은 ‘Stay in venue’에 초기 포커스를 두고 취소와 Escape로 닫혔다. 취소 후 공연장과 버튼 포커스를 유지했다. 모바일 에뮬레이션에서 터치로 퇴장을 확인한 뒤 상대 계정의 참가자 목록에서 제거됐다.
- 기존 상세 음악 프로필 브라우저 회귀 6개를 별도의 새 테스트 DB에서 통과했다. 채팅에서 프로필 열기, 공동 음악 재생, 개인 일시정지·재개, 빠른 대상 변경, 퇴장 후 공개 프로필 상태를 확인했다. 두 계정의 공동 재생 위치 차이는 405ms였다. [상세 프로필 회귀 원자료](evidence/profile-browser-regressions.json)

[HUD 회귀 원자료](evidence/after-browser.json)

Chrome·Edge 실측은 데스크톱에서 수행했고 터치는 모바일 뷰포트 및 터치 이벤트 에뮬레이션을 사용했다.

## 재현

기준 커밋과 후보를 각각 `npm run build -- --webpack`으로 빌드한다. 각 루프백 앱에서 `WORLD_LOCAL_PREVIEW=1`과 별도의 로컬 PGlite 파일을 사용한다. 브라우저 스크립트의 인수에는 각 앱의 실제 루프백 주소를 전달한다.

```powershell
$env:KC_SHOWCASE_TEST_ORIGIN = 'http://127.0.0.1:4385'
$env:KC_RELEASE_WORLD_TEST_ORIGIN = $env:KC_SHOWCASE_TEST_ORIGIN
$env:KC_WORLD_UI_03_EVIDENCE = '.data/world-ui-03/evidence'
node tests/world-minimal-hud.browser.mjs $env:KC_SHOWCASE_TEST_ORIGIN before

$env:KC_SHOWCASE_TEST_ORIGIN = 'http://127.0.0.1:4386'
$env:KC_RELEASE_WORLD_TEST_ORIGIN = $env:KC_SHOWCASE_TEST_ORIGIN
node tests/world-minimal-hud.browser.mjs $env:KC_SHOWCASE_TEST_ORIGIN after

# 상세 프로필 회귀는 별도의 빈 후보 DB를 사용한다.
$env:KC_SHOWCASE_TEST_ORIGIN = 'http://127.0.0.1:4387'
$env:KC_WORLD_MUSIC_PROFILE_EVIDENCE = '.data/world-ui-03/detailed-profile'
node tests/world-music-profile.browser.mjs $env:KC_SHOWCASE_TEST_ORIGIN
```
