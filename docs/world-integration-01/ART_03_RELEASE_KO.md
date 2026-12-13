# ART-03 공개 전환 인수

현재 `/venue`는 서버가 승인한 모드와 동일한 매니페스트를 사용한다. 로컬 모드는 `/world/art-03/manifest.json`을 전달하고, 기본 Preview와 Production은 `/world/manifest.json`을 전달한다. 격리된 Preview 검증은 `WORLD_ART_03_PREVIEW_ENABLED=1`, 승인된 Production 릴리스는 `WORLD_ART_03_PRODUCTION_ENABLED=1`로 ART-03 선택을 켠다. 두 플래그는 각각 해당 Vercel 환경 범위에만 설정한다. 클라이언트에 전달하는 매니페스트와 서버 방의 보행·충돌·착석 선택은 같은 함수를 사용한다. Gate F와 최신 소셜이 결합된 상태는 로컬 ART-03에서 검증한다.

| 경계 | 선택과 검증 |
| --- | --- |
| 모드와 계정 | 서버의 `worldMode`와 `worldMember`가 모드, 세션 및 Preview 접근을 검증한다. 클라이언트에서 표시 옵션, URL, 요청 파라미터로 매니페스트나 권한을 선택하지 않는다. |
| 공개 자산과 보행 | 향후 공개 전환 시 `worldArtManifestForMode`가 선택하는 자산 버전을 페이지와 서버 방 계산에 함께 적용한다. GLB, 바닥·충돌 계획, 좌석 앵커, 시계·무대 제어, 라이트맵, 반사 프로브와 B-03 참조가 같은 버전이어야 한다. |
| 상태와 좌석 | 현재 서버의 `seatsEnabled`와 렌더러가 장착한 앵커의 버전을 대조한다. 입장, 이전 연결 리스, 착석·기립, 권한 경계, 방 상태 재조회에서 버전이 섞이지 않도록 검증한다. 좌석 지원이 없는 버전으로 되돌릴 때도 활성 연결과 좌석 상태 처리 결과를 검증한다. |
| 권한과 진단 | 최신 인증·소셜 API, 공개 ID, 차단 및 신고 권한과 공동 공연 시계를 유지한다. 진단 토글은 기존과 같이 로컬 모드에서만 활성화한다. |
| 승인 뒤 검수 | 먼저 공개 환경과 동일한 별도 스테이징에서 검증한 뒤 승인받은 릴리스에서만 선택을 전환한다. 전환과 되돌리기 모두 서버와 클라이언트에 같은 버전을 적용한다. |

### 되돌리기

운영 릴리스를 중단해야 하면 Vercel Production의 `WORLD_ART_03_PRODUCTION_ENABLED`를 제거하거나 `0`으로 바꾸고 재배포한다. 새 서버는 이전 매니페스트를 보낸 기존 클라이언트의 방 요청을 `409`로 거부해 오래된 보행·좌석 계약이 섞이지 않게 하며, 새 클라이언트는 `/api/venue/world`의 매니페스트 버전을 확인해 필요하면 페이지를 다시 불러온다. 다음 호환 클라이언트의 방 요청에서 서버가 저장된 매니페스트 버전과 현재 버전의 차이를 감지하면 좌석·포즈·제스처를 포함한 일시적 방 참가자 상태를 비우고 연결은 새 스폰에서 다시 시작한다. 사용자 계정, 채팅·친구·DM·음악 데이터는 이 전환에서 삭제하지 않는다. 이 상태 전환은 기존 `world_preview_rooms.state` JSONB 안에 버전 값을 저장하므로 별도 스키마 마이그레이션은 필요하지 않다.

운영 전환 전에는 Vercel Production 환경에서 `worldMode()`가 통과하는지, `SUPABASE_URL`과 설정된 모든 DB URL이 같은 프로젝트를 가리키는지, `WORLD_PRODUCTION_SUPABASE_REF`가 설정돼 있다면 같은 프로젝트인지 확인한다. `WORLD_ART_03_PRODUCTION_ENABLED`는 파트너 승인과 별도 스테이징 검증이 끝난 뒤에만 Production 범위에서 `1`로 설정한다.

관련 코드 [모드 선택](../../src/venue/world-environment.ts), [공용 에셋 선택](../../src/venue/world-art-release.ts), [서버 방과 좌석 계약](../../src/venue/world-room.ts), [클라이언트 에셋 로더](../../src/venue/preview-assets.ts).
