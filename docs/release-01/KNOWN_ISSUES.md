# RELEASE-01 알려진 문제

## RELEASE-SEC-01 Realtime 권한 검증

아래 분석은 공개 Broadcast를 쓰던 구현 기준이다. 교체된 코드의 범위와 마이그레이션 및 운영 검증 상태는 [현재 인수 기록](REALTIME_AUTHORIZATION_KO.md)을 참고한다.

**위험도 높음. 공개 운영 차단.** 현재 공연의 녹음 음원 접근 제어는 서버 타임라인과 별도의 인가 경로를 사용한다. 공연자 마이크를 여는 정상 UI도 로그인한 활성 공연자인지 서버에서 확인한다. 그러나 Supabase 모드의 공연 신호와 공연장 Presence 클라이언트는 공개 채널을 사용한다. 사용자가 실제로 어떤 역할을 부여받았는지 Supabase 채널이 확인하는 연결은 현재 코드에서 구성되지 않는다. 이 검토는 정적 코드 확인이며 실제 Supabase 설정과 외부 연결은 `NOT_RUN`이다. [Supabase Realtime Authorization](https://supabase.com/docs/guides/realtime/authorization) · [Supabase Realtime Settings](https://supabase.com/docs/guides/realtime/settings)

| 위험 | 현재 검증 경계 |
| --- | --- |
| 공연자 신원과 마이크 신호 위조 | 로컬 `POST /api/showcase/live`의 공연자 시작·오퍼는 인증된 활성 공연자만 제출할 수 있다. Supabase 직접 Broadcast 경로의 동일 메시지는 해당 핸들러를 거치지 않는다. 수신 클라이언트가 메시지 구조, 현재 공연, 연결 대상을 확인하더라도 역할을 증명할 수 없다. |
| 공연 ID·사용자 ID·Presence 위조 | 공연 ID, 발신·수신 연결 ID, 참가자 표시 상태의 구조와 범위를 검사한다. 신호 발신자와 서버가 부여한 사용자·게스트 연결의 결합이 빠져 있다. |
| 관객 반응 위조 | UI는 연결 상태와 반응 종류를 제한한다. 수신 경로는 반응의 실제 발신자와 표시 이름을 독립적으로 검증하지 않는다. |
| 반복 전송과 요청 남용 | 로컬 버퍼는 새 신호를 저장할 때 해당 공연의 60초·500건 상한으로 정리한다. 조회에서 만료를 검사하지 않으며 발신자별 전송률 및 중복 제한이 필요하다. |

검토한 경계는 `src/showcase/use-live-performance.ts`, `src/showcase/live-signals.ts`, `src/app/api/showcase/live/route.ts`, `src/venue/use-realtime-presence.ts`, `src/app/api/venue/identity/route.ts`다.

### 후속 구현 범위와 출시 판정

1. Better Auth 계정과 서명된 단기 게스트 세션을 서버에서 공연·역할·접속에 결합한다. 녹음 공연의 게스트 청취 권한은 계속 열어 둔다.
2. 직접 공개 Broadcast·Presence 의존을 교체한다. 비공개 채널을 쓰는 경우 `realtime.messages`의 RLS를 채널 주제와 작업별로 제한하고, 역할별 발송이 필요한 메시지는 서버가 인가 후 발행한다. 공연 권한 변경, 퇴장, 로그아웃과 만료 시 발송 권한을 회수한다.
3. 표시 이름과 공연·사용자 식별자를 서버가 정하고, 동일 연결의 재접속과 중복을 처리한다. 메시지 유형별 속도·크기·유효 시간과 서버 관측치를 정한다.
4. 격리된 Supabase에서 공연자 1명, 일반 계정과 게스트의 정상 동작 및 역할·공연 불일치, 만료·퇴장, 반응 중복, 요청 제한의 거부를 검증한다. Preview와 공개 운영에서 쓸 동일 권한 모드로 확인한다.

## 배포·성능 제한

- 기존 GitHub `main`에서 Vercel 성공 상태가 확인됐다. 현재 프로젝트 설정은 Vercel 로그인 화면에서 중단됐다. `vercel.json`에는 프레임워크와 빌드 명령만 있다. Preview 자동 생성 조건, 접근 제한, Production과 다른 DB·Storage 연결은 `NOT_RUN`이다. [Vercel Git 배포 설정](https://vercel.com/docs/project-configuration/git-configuration) · [Vercel 환경 구분](https://vercel.com/docs/deployments/environments)
- 실제 Supabase 설정, 다중 서버, 외부 NAT, 물리 모바일 및 백그라운드, 청감상 무중단과 목표 동접 규모 부하는 `NOT_RUN`이다. 로컬 신호 버퍼는 한 프로세스에 있고 기존 WebRTC 구성은 TURN을 제공하지 않는다.
- Supabase 음원의 서명 주소는 발급 후 최대 15분 동안 효력이 남을 수 있다. 권리 철회·삭제의 즉시성에는 이 간격과 기존 버퍼가 포함된다. [Storage 및 환경 인수](STORAGE_AND_ENV.md)
- 트랙 영구 삭제 시 기존 외래 키가 공연 이력을 함께 제거할 수 있다. 신규 크레딧·예약을 시작하기 전에 이력 보존 계약을 확정해야 한다. [이력 보존 계약](../stabilize-01/phase05-history-contract.md)
