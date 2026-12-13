# WORLD-INTERACT-01 인증 /venue 검증

공식 `/venue?worldDiagnostics=1`에서 Chrome과 Edge의 서로 다른 Better Auth 계정을 사용했다. Next.js 프로덕션 앱, 인증 API, 월드 HTTP와 PGlite는 루프백 격리 환경에서 실행했다. ART-03 공개 기본 정책과 별개인 로컬 전용 경로를 사용했다. [기준 원자료](interaction-baseline.json) · [변경 후 원자료](interaction-final.json) · [최종 모바일 원자료](interaction-mobile-final-layout.json)

## 일반 입장 성능

Intel Iris Xe 환경의 BALANCED, DPR 1 및 입구 카메라를 기준 커밋 `06769a2`와 변경 후 런타임에 동일하게 적용했다. 각 세션은 45프레임을 예열하고 프레임 간격 90개씩 3회 수집했다. 표는 각 반복값의 중앙값을 **기준 → 변경 후** 순서로 표시한다.

| 렌더 버퍼 | 브라우저 | FPS | 프레임 p95 (ms) | 드로콜 | 삼각형 |
| --- | --- | ---: | ---: | ---: | ---: |
| 732×470 | Chrome | 60.00 → 15.98 | 16.80 → 133.50 | 248 → 248 | 141,790 → 141,790 |
| 732×470 | Edge | 60.00 → 13.78 | 16.80 → 149.90 | 246 → 246 | 139,426 → 139,426 |
| 936×624 | Chrome | 52.43 → 52.94 | 33.40 → 33.30 | 248 → 248 | 141,790 → 141,790 |
| 936×624 | Edge | 48.65 → 51.91 | 33.40 → 33.40 | 245 → 245 | 139,318 → 139,318 |

반복 간 FPS는 732×470 Chrome 24.22–60.00 → 7.68–51.92 FPS, 732×470 Edge 23.18–60.00 → 7.33–40.00 FPS, 936×624 Chrome 23.27–58.06 → 52.43–59.34 FPS, 936×624 Edge 21.95–50.45 → 47.79–55.10 FPS 범위였다. 각 케이스에서 첫 표본을 포함한 세 반복을 모두 집계했다. 732×470의 변경 후 표본은 매우 불규칙했고 드로콜과 삼각형은 기준과 같았다. 이 표본으로 착석 코드의 비용을 분리해 단정하기 어렵다.

## 732×470 추가 예열 비교

앱과 데이터베이스를 각각 새로 준비한 뒤 두 인증 브라우저에서 모두 3D를 열었다. 기본 예열에 7초를 더 기다린 뒤 같은 카메라에서 각 90개 간격을 다시 세 차례 측정했다. 기존 표본은 위 표와 원자료에 보존했다. 변경 후 Chrome과 Edge 모두 세 반복 가운데 두 번 약 60FPS였고 첫 표본은 느렸다. 원래 관측한 큰 차이가 일관되게 재현되지는 않았다. 이 실행의 후속 모바일 접근은 별도 재시험으로 이어갔으며, 완료된 데스크톱 타이밍은 그대로 보존했다.

| 브라우저 | FPS 중앙값 | FPS 범위 | 프레임 p95 (ms) | 드로콜 |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 60.00 → 60.00 | 59.34–60.00 → 32.53–60.00 | 16.80 → 16.80 | 248 → 248 |
| Edge | 60.00 → 60.00 | 60.00–60.00 → 39.70–60.00 | 16.80 → 16.80 | 246 → 246 |

[추가 예열 기준 원자료](interaction-warmed-baseline-732.json) · [추가 예열 후보 원자료](interaction-warmed-final-732.json)

## 소파 주변 서기와 착석 비교

936×624에서 같은 두 계정으로 인접 소파에 접근했다. 각자의 조작 방향 및 렌더 품질을 맞춘 뒤 서 있을 때와 착석한 후를 각 한 번씩 측정했다. 착석과 함께 카메라의 위치와 높이가 이동하므로 입구의 고정 카메라 비교와 별도다.

| 브라우저 | FPS 서기 → 착석 | 프레임 p95 (ms) | 드로콜 |
| --- | ---: | ---: | ---: |
| Edge | 50.00 → 55.67 | 33.40 → 33.30 | 244 → 249 |
| Chrome | 52.94 → 58.06 | 33.30 → 16.90 | 250 → 255 |

## 실제 두 계정과 조작 검증

- 두 계정이 같은 소파에 접근한 뒤 실제 E 입력으로 경쟁했다. Edge만 착석했고 Chrome의 요청은 `occupied`로 응답했다. 접근 전 요청과 점유된 기립 경로도 서버가 거절했다.
- 두 브라우저에서 착석 전환의 중간 프레임을 관측했다. 다른 계정에서 정착한 착석 자세와 쿠션 위치를 확인했다. 기립은 지정 출구에서 완료됐고 상대 브라우저가 이후 0.33m 이동을 수신했다.
- 두 소파에 앉은 상태로 채팅 행과 말풍선을 확인하고 직접 만든 WAV를 공유 재생했다. 두 번째 브라우저의 재생 위치는 5.88초였고 동시 시점 재생 차이는 137.14ms였다.
- 전체 화면 진입과 해제 중 착석이 유지됐다. 착석 중 카메라를 회전할 수 있고 WASD로는 아바타가 이동하지 않았다.
- 같은 계정의 새 탭이 착석을 이어받았고 이전 연결의 기립 요청은 거절됐다. 오프라인 만료 뒤 상대 브라우저에서 좌석이 풀리기까지 5,188ms가 걸렸으며 재접속은 서 있는 상태였다.
- 390×844 모바일 에뮬레이션에서 실제 터치 바 스툴 착석·기립 버튼을 확인했다. 접속 직후 이동 확인의 첫 실행이 시간 초과되어 접속을 안정화하고 모바일 전용 경로를 재검증했다. 터치 검증은 통과했으며 화면에서 착석 버튼이 이동 버튼 패널과 겹쳐 모바일 배치를 조정했다. 키보드로 접근하던 배치 재검증에도 시간 초과가 발생해 모바일 전용 실행을 분리했다. 최종 접근은 실제 서버의 제한된 이동 요청으로 준비했고 착석·기립·퇴장은 터치했다. 최종 배치의 수직 간격은 착석 전 5.063px, 착석 중 5.063px였다. 후속 실행에서는 기본 터치 이동도 확인했다. 착석한 상태에서 실제 퇴장 링크를 누르면 다른 계정에서 점유가 해제됐다.

## 비교 및 자세 캡처

[기준 732×470](interaction-baseline-732x470-standing.png) · [변경 후 732×470](interaction-final-732x470-standing.png)

[기준 936×624](interaction-baseline-936x624-standing.png) · [변경 후 936×624](interaction-final-936x624-standing.png)

[데스크톱 소파](interaction-desktop-two-seated.png) · [모바일 입구](interaction-mobile-spawn.png) · [모바일 바 스툴](interaction-mobile-bar-seated.png) · [배치 조정 전 모바일 원자료](interaction-mobile-before-layout.json)

## 재실행

의존성을 설치한 저장소 루트에서 실행한다. 각 실행에서 별도의 임시 데이터베이스와 Next 빌드를 만든다.

```powershell
node docs/world-interact-01/check-venue-interactions.mjs --phase baseline
node docs/world-interact-01/check-venue-interactions.mjs --phase final
node docs/world-interact-01/check-venue-interactions.mjs --phase baseline --warmed-small --output docs/world-interact-01/interaction-warmed-baseline-732.json
node docs/world-interact-01/check-venue-interactions.mjs --phase final --warmed-small --output docs/world-interact-01/interaction-warmed-final-732.json
node docs/world-interact-01/check-venue-interactions.mjs --phase mobile
```

실제 스마트폰, 원격 인터넷, 인증 다인 부하는 미측정이다.
