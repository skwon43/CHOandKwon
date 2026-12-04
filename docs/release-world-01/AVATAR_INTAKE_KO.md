# RELEASE-WORLD-01 · B-03 에셋 인계

RELEASE-WORLD-01의 `/venue` 미리보기에서 AVATAR-01의 B-03 검수 에셋을 사용한다. 디자인 검수는 사용자 승인 대기 중이다. AVATAR-01 보고에 남은 검수 항목은 헤어라인과 컬의 크기, 상의 뒷중심 밑단과 소매 주름, 바지·신발의 마감이다.

## 제작 이력과 런타임 계약

- 원본은 로컬 분리 워크트리 `.codex/worktrees/avatar-01/CHOandKwon`의 `docs/avatar-01/`에 있다. 조사 당시 detached HEAD는 `b29c5afe718e8e849a5d20e578f8f9a630d79f8b`였다. 이 SHA는 공통 Git 기준점이다. B-03 제작 파일은 당시 워크트리의 미추적 결과물이었으므로 실제 인계 파일은 아래 SHA-256으로 식별한다.
- 모델 ID와 얼굴 ID는 **B-03**이다. 원본 GLB에서 `B03_Face_Eyes`, `B03_Face_Eyebrows`, `B03_Face_Eyelashes`, `B03_Skin_Visible`을 확인했다. 한 개의 스킨에 `KC Humanoid v1` 본 53개, 삼각형 36,068개, 프리미티브 15개, 내장 이미지 7개가 있다. 제작 검사에서 정점당 최대 네 개의 정규화된 가중치를 확인했다.
- 맨몸 기준 신장은 1.750m다. 옷과 헤어를 포함한 GLB의 Y 범위는 0–1.76142m다. GLB는 Y-up, 정면 +Z이며 `/venue`에서 아바타 루트를 Y축으로 π 라디안 회전해 기존 이동 방향과 맞춘다.
- `Idle`은 0–96프레임(3.2초), `Walk`는 0–32프레임(약 1.067초)의 제자리 루프다. 월드 컨트롤러가 아바타의 실제 이동을 처리한다. 사용자별 가시적 대기·보행 상태는 독립 믹서에서 재생한다.

## 파일 무결성과 배포 크기

| 파일 | 바이트 | SHA-256 |
| --- | ---: | --- |
| `public/world/b03.glb` | 5,095,008 | `2e39f6c2ee49de97fa22b0d50434037f6e8c40cfffc592f2df9be3c876756cf1` |
| `public/world/underground_club_baked.glb` | 11,894,860 | `86049b6cf8ea61aefef916d908fa79794f866842e530e3ec7aedb1286832bcd5` |
| `public/world/house-lightmap.png` | 610,241 | `0954cca008bd7d34d6d60128fae93aabd66c448f5f9eb87e14f8fd2927923978` |
| `public/world/house-bake.json` | 6,109 | `e349b80d46c2684e261014f2690a60c4091e41b1fff032fd767bca5f5ba28139` |
| `public/world/club_plan.json` | 12,508 | `d165100d31d997747b41dc52f040ffab50abd768ad1ebe95c5e384e451dcb3a8` |

다섯 런타임 파일의 합계는 17,618,726바이트다. 모든 배포 사본을 제작·최적화 원본과 SHA-256으로 대조했다. 서비스가 읽는 런타임 URL과 검증 값은 [월드 매니페스트](../../public/world/manifest.json)에 있다.

## 로컬 제작 보관본

원본과 바이트 단위로 일치하는 16개 파일을 Git이 무시하는 `.data/release-world-01-avatar-archive/avatar-01/`에 보관했다. 원본 워크트리의 파일은 읽기 전용으로 참조했다.

- 루트에 `build-avatar.ps1`, `REPORT.md`, `LICENSES.md`, `ASSET_CONTRACT.md`, `model-verification.json`을 보관한다.
- `pipeline/`에는 B-03 얼굴 프리셋과 인체, 헤어, 의상, 애니메이션, 빌드, 검증 스크립트가 있다.
- `assets/`에는 `b03.blend`, `b03.glb`, `male-base-v1.blend`, `model-manifest.json`이 있다. `b03.blend`는 5,414,728바이트이며 SHA-256은 `910fec9722a7237c3745b65d1218b03bca5b1315362a113d45f20eabcd07d3e6`이다. 공통 인체 원본의 SHA-256은 `ef201138ebfcee842f4030de0e9b4a9ff54298c53902791ab884efc3163b2e85`다.

배포 폴더는 런타임 파일과 고지문으로 구성된다. 보관본은 로컬 제작 재현과 검수용이며 첨부 레퍼런스, 비교 렌더, 브라우저 캡처는 제작 워크트리에 있다.

## 로컬 렌더 스모크 검사

루프백 전용 임시 페이지의 Chrome에서 배포 GLB와 라이트맵을 읽었다. 모의 참가자 두 명의 B-03과 닉네임, WASD와 `Idle` → `Walk`, 원격 위치 보간, HIGH 960×620 → LOW 720×465 전환을 확인했다. 비활성 F는 동작하지 않았으며 모의 승인 이벤트 뒤 대상 아바타의 반응을 관찰했다. 라이트맵은 1024×1024, 적용 프리미티브 85개, 대체한 기존 조명 10개였다. 페이지 오류 없이 끝났고 정리 호출로 캔버스가 제거됐다.

이 결과의 검증 범위는 모의 상태를 사용한 클라이언트 렌더링이다. 실제 계정, 인증, 실시간 전송과 권한은 통합 검증에서 별도로 확인한다. AVATAR-01 제작 보고의 ART-02 군중 시험은 B-03 30명에서 25.26 FPS, 50명에서 14.26 FPS였다. 이 수치는 해당 로컬 렌더 조건의 결과다.

## 출처

AVATAR-01의 라이선스 기록에 따르면 바탕 인체·얼굴 프리셋·피부·눈과 골격에 사용한 MPFB 2.0.18 및 MakeHuman System Assets의 그래픽은 CC0 1.0이다. B-03 헤어·의상·애니메이션과 공연장 에셋은 프로젝트에서 제작했다. 공개 배포 고지문은 [LICENSES.txt](../../public/world/LICENSES.txt)에 있다.
