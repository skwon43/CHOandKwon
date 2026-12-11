# WORLD-SOCIAL-03 인증 /venue 유휴 비교

기준 `1678c1f`과 최종 후보를 공식 `/venue?worldDiagnostics=1`에서 열었다. 동일한 Windows PC, Chrome 158.0.8127.108, Intel Iris Xe, DPR 1, BALANCED 936×624 버퍼 및 입구 카메라를 사용했다. 두 실행에서 월드 GLB와 렌더러 소스의 해시가 같았다. [기준 원자료](performance-baseline.json) · [후보 원자료](performance-candidate.json)

세 계정 모두 격리된 Better Auth에 실제 로그인했다. 3D Chrome 한 계정의 요청과 화면을 측정했다. 나머지 두 계정은 정상 월드 API에 가입한 뒤 1초 간격의 요청으로 접속을 유지했다. 두 API 참가자의 계정을 먼저 만든 뒤 입장 순서를 맞췄다. 입구 중앙의 3D 계정과 좌우 0.72m의 API 계정 위치를 프레임 단위로 검증했다. 3D 계정은 공개 채팅을 열어 놓고 8초 예열한 뒤 입력 없이 관찰했다. 브라우저 요청 집계 시간은 기준 22.10초와 후보 22.11초였다. 두 실행에서 구간 시작 시 문서 상태는 모두 `visible`이었다.

## 3D 브라우저 요청 수

사전 로그인 및 예열, 정적 파일, API 참가자의 연결 유지 요청은 아래 수치에 포함하지 않았다. API 참가자 요청은 원자료에서 따로 확인할 수 있다.

| 항목 | 기준 | 후보 |
| --- | ---: | ---: |
| Presence GET | 0 | 0 |
| Presence POST | 55 | 55 |
| 공개 채팅 GET | 12 | 12 |
| 공개 채팅 POST | 0 | 0 |
| 소셜 GET | 0 | 1 |
| 소셜 POST | 0 | 0 |
| 기타 API | 22 | 22 |
| 합계 | 89 | 90 |

후보의 소셜 요청은 1건이었다. 관측한 소셜 요청은 요약 GET으로 한정됐다. HTTP 304 응답은 1건이었다. 두 유휴 구간의 브라우저 요청에 오류나 미완료 응답이 없었다. 친구 목록과 개인 쪽지 창은 열지 않았다. [유휴 브라우저 요청 원자료](performance-candidate.json)

## 3D 렌더링

| 항목 | 기준 | 후보 |
| --- | ---: | ---: |
| FPS | 53.40 | 50.23 |
| 프레임 p95 (ms) | 33.40 | 33.40 |
| 드로콜 중앙값 | 295 | 295 |
| 삼각형 중앙값 | 170040 | 170040 |

## 공개 채팅과 검증 범위

초기 유휴 시도에서 기준 카메라가 후보보다 오른쪽 0.72m에 있었고 기준 공개 채팅 구간에서는 관측 아바타가 한때 3에서 0으로 바뀌었다. 해당 초기 표본은 비교표에서 제외해 원자료로 보존했다. 이후 같은 카메라에서 유휴 구간만 재측정했다. 후보 공개 채팅 구간은 미측정이다. [기준 카메라와 활성 구간 진단](performance-baseline-camera-diagnostic.json) · [후보 카메라 진단](performance-candidate-camera-diagnostic.json) · [초기 렌더 진단](performance-baseline-focus-diagnostic.json) · [초기 인증 진단](performance-baseline-multibrowser-diagnostic.json)

한 PC의 유휴 구간을 앱별 한 번 측정했다. 요청 부하, FPS 지속 여부 또는 원격 동시 접속 규모의 성능으로 일반화하기 어렵다. [기준 /venue 화면](social-baseline-venue.png) · [후보 /venue 화면](social-candidate-venue.png)

위 후보는 마지막 모바일 시트 전환 수정 직전의 빌드다. 수정은 좁은 화면에서 전체 채팅 버튼을 눌러 소셜 시트를 닫는 경우에 적용되며, 유휴 데스크톱 측정에서는 해당 조작이 없었다.

## 로컬 재실행

기준은 지정 커밋을 임시로 빌드한다. 후보는 확인한 로컬 프로덕션 빌드를 재사용하며 두 실행 모두 별도의 임시 데이터베이스와 파일 저장소를 만든다.

```powershell
node docs/world-social-03/check-venue-performance.mjs --phase baseline --idle-only
node docs/world-social-03/check-venue-performance.mjs --phase candidate --prebuilt --port 4347 --idle-only
```
