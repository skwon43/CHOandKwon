# AVATAR-02 인수 계약 · WORLD-INTEGRATION-01-A1

2026-12-12 로컬 기준은 `codex/avatar-02`의 `953c717eb3851f12df38d8eb3a143972858c5904`와 `codex/world-integration-01`의 `9e4f5a39600c49f55bb968e05a4b0fcbed7c4dba`다. AVATAR-02는 B-03과 신규 외형 두 종을 전용 뷰어에서 검증했다. 통합판 `/venue`는 B-03을 표시하며 로컬 ART-03 매니페스트에 기존 공연장, 동작, 좌석 앵커가 연결되어 있다. [AVATAR-02 검수 기록](../../../../avatar-02/CHOandKwon/docs/avatar-02/REPORT_KO.md) · [통합 기록](REPORT_KO.md) · [현재 ART-03 매니페스트](../../public/world/art-03/manifest.json)

## 자산과 리그

AVATAR-02의 `verify-rig.mjs`를 실제 통합 B-03과 외형·모션 GLB 세 파일에 실행했다. 단일 스킨과 53개 본, 본 이름·부모·로컬 TRS·역바인드 행렬, 모션 채널과 길이가 통과했다. 쿼터니언은 부호가 반대여도 같은 회전이면 호환된다. 두 신규 외형은 스킨 메시 8개씩이며 GLB 내장 텍스처와 기존 바인드를 사용한다. 정점에는 최대 한 세트의 `JOINTS_0`/가중치 4개가 있다. 세 외형 GLB의 재질은 `OPAQUE`·`MASK`이며 기준 파일에서 모프 타깃과 탠전트 속성은 발견되지 않았다. [리그 인계](../../../../avatar-02/CHOandKwon/docs/avatar-02/RIG_KO.md) · [에셋 출처와 CC0 기록](../../../../avatar-02/CHOandKwon/docs/avatar-02/LICENSES_KO.md)

| 자산 | 바이트 · 삼각형 · 내장 이미지 | SHA-256 |
| --- | --- | --- |
| 배포 `public/world/b03.glb` | 5,095,008 · 36,068 · 7 | `2e39f6c2ee49de97fa22b0d50434037f6e8c40cfffc592f2df9be3c876756cf1` |
| `masculine-02.glb` | 2,735,488 · 29,536 · 10 | `b8cab3e75205c72dc436bf1e4a31299f142253c4efa658db048460c7462e7638` |
| `feminine-01.glb` | 2,855,468 · 33,182 · 8 | `49b447d688bd3fb68dd68e8c1679f3bb2b5a25c92f6537fea882410b3b061713` |
| `motion.glb` | 392,908 · 0 · 0 | `855f18828ef9e8a74b61d3a109e0491c385f29e37309d91858e638adb597a3ba` |

GLB는 Y-up·+Z 전방이며 렌더러가 외형 루트를 π 회전하고 참가자 그룹을 `(x, floor, -y)`에 배치해 `heading`을 적용한다. 기준 체형의 신발 밑면 원점과 바닥·머리 범위를 유지한다. 서버 캡슐은 외형에 관계없이 반경 0.30m, 높이 1.75m다. 공용 모션의 `Root`는 고정돼 있고, 서버는 최대 이동 속도 3.6m/s와 보행면·충돌 계획으로 위치와 바닥을 결정한다. [좌표·충돌 계산](../../src/venue/studio-motion.ts) · [서버 이동 판정](../../src/venue/world-room.ts)

## 모션·착석과 원격 표시

- 공용 GLB는 기존 `Idle`·`Walk`와 새 클립 20개를 별도 리그 파일에 담는다. 신규 외형 GLB의 내장 클립은 0개다. 통합판의 네트워크 클립은 `Idle`·`Walk`만 허용하며, 근거리 믹서는 160ms 전환을 사용한다. 첫 통합 후보로 공유 `Idle`·`Walk`를 B-03에 연결하고, 전진·후진, 회전, 반응 모션은 보폭·재생 속도와 로컬/원격 전환을 각각 계측한 뒤 검토한다. `Run`과 3단계 `Jump`는 AVATAR-02 미리보기 범위다. `Hype Jump`는 제자리 반응으로 정의됐다. [모션 계약](../../../../avatar-02/CHOandKwon/docs/avatar-02/motion-contract.json) · [현재 네트워크 타입](../../src/venue/world-contract.ts)
- 좌석은 소파 27개·스툴 4개다. AVATAR-02의 오프라인 검증 기준 `4a15f17`과 `9e4f5a3` 사이에서 좌석 앵커 파일, 점유·접근·예약, 포즈 보간과 절차적 IK 파일의 Git 내용이 일치한다. 현재 앵커 SHA-256은 `cf8ac09fa67df8152d623301197f955c43159126d17f409f00e83c91efe9b800`이다. 서버의 `seatId/phase/startedAt`이 650ms 착석·550ms 기립과 보간을 결정하고, 현재 포즈 코드는 골반·척추·사지의 절차적 IK를 우선한다. [좌석 계약](../../src/venue/world-seats.ts) · [좌석 보간](../../src/venue/world-seat-render.ts) · [좌석 IK](../../src/venue/world-seat-animation.ts)
- 오프라인 테스트는 두 후보의 31개 좌석에서 각각 11개 자세와 기립 후 복원을 검사했다. B-03 대비 기준 관절 위치 차이는 0m, 신발 밑면 최대 차이는 남성형 5.66mm, 여성형 4.08mm다. 새 복장과 실제 가구의 접촉, 앉은 자세의 손·발·등받이·의상, 접촉 그림자 및 `Seated Clap`·`Seated Wave`는 후속 검증 항목이다. 표본에서 상의와 노출 피부가 교차한 면 쌍은 최대 145개·199개였다. [오프라인 좌석 원자료](../../../../avatar-02/CHOandKwon/docs/avatar-02/evidence/seat-verification.json) · [동작·의상 교차 원자료](../../../../avatar-02/CHOandKwon/docs/avatar-02/evidence/candidate-motion-verification.json)
- 근거리 이름표와 말풍선은 스킨이 적용된 `head`의 로컬 `[0, 0.22, 0]`에 연결된다. 근거리 메시 선택의 투영 기준은 `spine_02`이며 원·중거리의 이름표와 선택에는 높이 폴백과 공유 선택 영역이 있다. 말풍선은 8m 거리·장면 가림·사용자 표시 설정과 인증된 채팅 가시성 키를 따른다. 외형별 머리·헤어 높이, 좌석에서 애니메이션된 머리 앵커, 변경된 포즈 직후 첫 스킨 메시 경계 갱신을 세 외형에서 검증한다. [렌더와 선택 앵커](../../src/venue/preview-scene.ts) · [말풍선 위치와 범위](../../src/venue/world-avatar-chat.ts) · [차단 가시성 처리](../../src/venue/use-world-chat.ts)

## 로딩·LOD와 멀티플레이 인수 제안

| 경계 | 현재 구현과 인수 조건 |
| --- | --- |
| 매니페스트·로더 | 현재 스키마 1은 외형 URL 하나를 가리킨다. `readB03`는 B-03 ID와 얼굴 노드 4개, 53개 본, 기준 높이, 내장 `Idle`·`Walk`를 전제로 하고 같은 출처의 제한된 자산 경로 및 내장 자원만 읽는다. 매니페스트의 바이트·해시는 현재 배포 검증에서 대조한다. 신규 외형의 노드 이름과 클립 구성이 다르므로 별도 버전·불변 URL·해시·리그 계약으로 열고, 배포 전 위 GLB 검증을 사용한다. 현재 B-03은 기본 입장 및 선택 외형 실패 시 폴백으로 제안한다. 같은 방의 다른 외형 오류가 전체 3D를 중단하지 않도록 한다. |
| 자원 공유·LOD | 현재 장면은 B-03을 한 번 읽어 참가자당 스켈레톤을 복제한다. 근거리는 개별 스키닝을 쓰고, 중·원거리는 화면 투영과 거리로 컷을 적용해 Idle/Walk의 구간별 공유 포즈를 인스턴싱한다. 현재 캐시는 한 외형 전용이며 로컬 아바타·말풍선·가까운 착석 아바타처럼 정밀 렌더링이 필요한 분기를 보존한다. 후속 캐시는 외형/자산 버전, 모션 버전·클립·LOD·포즈 위상을 키로 두고, 동시 로드를 병합해 같은 파일의 중복 다운로드·파싱을 막는다. 선택되거나 화면에 사용되는 외형만 지연 로드하고 공유 GPU 자원의 참조가 모두 해제됐을 때 정리한다. |
| 서버와 권한 | 서버는 인증 계정의 공개 ID와 활성 연결을 확인하고 잠긴 방 트랜잭션에서 순번·권한 있는 위치·착석을 갱신한다. 관객/공연자 권한, 관객 가드와 좌석 점유는 외형·클라이언트 클립에서 파생되지 않는다. 좌석 전이 중 동작 우선순위를 유지한다. 기존 F 제스처에는 개발자·상대 계정 및 동의·거리·쿨다운 제한이 있다. 공개 반응과 계정별 외형 저장은 후속 통합 항목이다. 도입한다면 서버가 허용된 프리셋·행동 ID와 속도/재시도를 검증하고, 반응은 방 시각과 순번으로 동기화한다. 구버전은 기존 Idle/Walk와 B-03으로 표시한다. |

[현행 외형 로더](../../src/venue/preview-assets.ts) · [군중 렌더](../../src/venue/world-crowd.ts) · [공유 포즈 캐시](../world-02-a/studio/optimized-crowd.ts) · [룸 API](../../src/app/api/venue/world/route.ts) · [기존 제스처 권한](../../src/venue/world-gesture.ts)

## 검수 순서와 재현

1. 이번 인수에서 `verify-rig.mjs`에 통합판 B-03과 후보 GLB 세 파일을 넘겨 위 해시 및 계약을 검증했다. 좌석 파일의 동일성은 `git diff 4a15f17 9e4f5a3 -- public/world/art-03/seat-anchors.json src/venue/world-seats.ts src/venue/world-seat-room.ts src/venue/world-seat-animation.ts src/venue/world-seat-render.ts`로 확인했다. 신규 외형의 실제 `/venue` 렌더와 성능은 후속 검수 범위다.
2. 플레이 가능한 후보를 만든 뒤 A는 통합 B-03, B는 B-03과 공용 Idle/Walk, C는 두 신규 외형을 섞은 동일 공연장으로 비교하는 순서를 제안한다. 기본 입장의 B-03 전송 바이트를 기준으로 동적 외형 추가 다운로드와 프레임 비용을 따로 기록한다. 같은 실제 GPU에서 STANDBY/LIVE, 룸 위치와 카메라, 품질, 중·원거리 비율을 고정하고 합성 10·30·50인과 실제 인증 2인을 구분한다. [기존 B-03 계측 조건](../world-render-01/GATE_F_STABILIZATION_KO.md)
3. 현행 B-03 회귀는 격리한 인증 `/venue`에서 `check-seated-social.mjs`로 실제 E 착석·기립과 상대 선택·말풍선을 검증한다. `check-finish-functional.mjs`로 양방향 이동·라운지 경사로·채팅·공동 음원을 확인하고, `performerAccess`는 새로운 로컬 DB와 테스트 원본 음원으로 별도 실행한다. 후보 연결 뒤에는 스툴과 소파의 접촉, 착석 상대 선택, 모바일·저자극 설정, 개인 음소거·정지 중 공유 시계, 재접속과 폴백을 재검증한다. [통합 검증 결과](evidence/seated-social-final.json) · [공연자 접근 결과](evidence/performer-access.json)
