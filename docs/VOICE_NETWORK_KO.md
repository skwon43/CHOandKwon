# 공연자 마이크의 외부 연결

2026-12-29 UTC · 운영 설정과 실제로 검증한 경로를 구분한다.

## 현재 상태

- Vercel `kc-first-stage` Production의 `WEBRTC_STUN_URLS`와 `TURNIX_API_TOKEN`을 확인했다. API 토큰은 Production 전용 민감 변수로 등록했다. 키 값, 임시 인증 정보와 원본 SDP는 저장소에 포함하지 않는다.
- Turnix에서 무료 플랜, 월 10GB, 초과 과금 비활성화와 900초 자격 증명 발급을 확인했다. 외부 중계는 운영 DB를 쓰지 않는 로컬 앱과 실제 Turnix 서버를 연결해 확인했다. 운영 공개 무대와 서로 다른 두 기기에서의 실측은 별개다.
- 공개 공연과 실제 마이크를 사용하지 않았다. 별도 DB와 테스트 트랙, 주기적으로 펄스를 내는 가상 입력으로 시험했다. 마이그레이션과 상시 서버 추가는 없다.

## 외부 Turnix 실측 · 2026-12-29 UTC

Windows 한 대에서 Chrome 159.0.8154.113 공연자와 Edge 159.0.4402.78 관객을 분리했다. 두 브라우저 모두 `iceTransportPolicy: relay`를 강제하고 선택된 후보와 실제 수신 파형, RTP 패킷, 재접속 후 새 스트림을 검사했다. 운영 코드는 직접 연결도 허용한다.

- 자동 배정된 유럽 중부에서 첫 음성 감지 5,486ms, 초기 RTT 298ms, 첫 반주 위치 차이 72ms를 기록했다. 관객 재접속 10회 모두 복구했다. 음성 복구 3,394~4,364ms, 평균 3,846ms, 복귀 후 반주 최대 차이 44ms였다. 최초와 복귀 10회의 두 브라우저 표본 22개가 모두 relay였고 21개는 UDP, 1개는 TCP였다. 첫 362개와 마지막 368개 수신 표본에서 손실은 없었다.
- [계정별 지역 조회](https://turnix.io/docs/api-reference/regions)에서 무료 사용 가능한 두 지역을 확인했다. 브라우저 두 개의 강제 중계 데이터 채널에서 4회씩 왕복 시간을 측정했다. 미국 서부 194~210ms, 유럽 중부 285~291ms였다. 이 값은 마이크와 스피커 사이의 지연이 아니다. [지역 선호 옵션](https://turnix.io/docs/api-reference/credentials)을 사용하면 해당 지역이 불가능할 때 자동 배정될 수 있다.
- 첫 미국 서부 시험은 음성 감지 5,055ms, 재접속 10회 모두 복구, 그중 9회가 5초 이내였다. 6.5초 중단 직후의 한 번이 5,394ms로 기준을 넘었다. 중계 송수신을 다시 시작할 때만 최대 1.8초 동안 신호를 150ms 간격으로 확인하도록 바꿨다. 이 시험은 전체 단위 테스트와 일부 구간이 겹쳤다.
- 신호 조회 수정 후 미국 서부에서 첫 음성은 3,245ms였다. 재접속 1~9회는 2,863~3,958ms였으나 10회차에서 14초 내에 소리가 확인되지 않아 실패했다. 지역 선호를 지정한 `node scripts/verify-venue-local.mjs voice --turnix --stun`의 후반 지연 모의 구간에서 발생했다. 한 번의 시간 초과만으로 중계 지역이나 회선을 원인으로 단정할 수 없다.
- 최종 검사는 `TURNIX_PREFERRED_REGION`을 비우고 동일한 명령으로 실행했다. 유럽 중부가 배정됐고 공연자와 관객 양쪽에서 최초 연결과 재접속 10회의 선택 경로 22개가 모두 UDP relay였다. 첫 수신 후 공연자를 오프라인으로 전환하는 시험까지 마친 뒤 수동 마이크 재시작과 중지도 확인했다.

| 최종 자동 배정 시험 | 관찰 결과 |
| --- | --- |
| 듣기 클릭부터 첫 반주 / 가상 마이크 신호 | 216ms / 4,032ms |
| 입장부터 첫 가상 마이크 신호 | 8,191ms |
| 관객 재접속 후 음성 복구 | 10/10 성공, 최저 2,743ms · 평균 3,470ms · 최고 3,993ms |
| 재접속 후 반주 복구 / 두 반주 위치 차이 | 84~154ms / 2~56ms |
| 첫 음성 표본 / 마지막 표본 | Opus 335 / 396패킷 수신, 두 표본에서 손실 0 |
| 초기 RTT / 가상 펄스 표본 | 295ms / 첫 200~269ms, 마지막 338~372ms |

- 운영은 자동 배정을 사용한다. 새로 배포된 서버의 위치에 따라 실제 지역과 결과는 달라질 수 있다. 시험 후 공급자 조회는 월 10GB, 초과 과금 불가, 사용량 표시 0GB였다. 표시 단위와 집계 지연이 있어 실제 전송량이 0이라는 뜻은 아니다.
- 일부 후보에서 [ICE 오류 701](https://developer.mozilla.org/en-US/docs/Web/API/RTCPeerConnectionIceErrorEvent/errorCode)을 관찰했다. 일부 서버 주소에 접근하지 못했어도 선택된 경로의 송수신 여부를 별도로 검사했다. 사용자별 네트워크와 물리적 거리에 따라 결과가 달라질 수 있다.

## 운영 설정

1. [Cloudflare STUN](https://developers.cloudflare.com/realtime/turn/faq/)은 무료다. `WEBRTC_STUN_URLS=stun:stun.cloudflare.com:3478`을 사용한다. 브라우저가 연결 후보를 만들 때 서비스에 네트워크 주소가 보인다. 이 서버는 음성을 중계하지 않는다.
2. TURN이 필요하면 [Turnix의 무료 프로젝트](https://turnix.io/docs/getting-started/quickstart)에서 결제수단 없이 프로젝트 전용 키를 만든다. 서버의 `TURNIX_API_TOKEN` 한 곳에 설정한다. 운영에서는 Vercel 프로젝트의 Production에만 추가한다. `NEXT_PUBLIC_` 접두사, 클라이언트 코드, 보고서, 로그에는 넣지 않는다. 기존 coturn을 쓸 경우 `WEBRTC_TURN_URLS`와 `WEBRTC_TURN_SECRET`을 함께 설정하고 Turnix 키는 비운다. 유효한 coturn 설정이 우선한다.
   `TURNIX_PREFERRED_REGION`은 필요할 때만 사용한다. 미국 서부 비교 시험은 `us-west`로 실행했다. 생략 시 자동 배정한다. 실제 사용 가능 지역은 [프로젝트 지역 목록](https://turnix.io/docs/api-reference/regions)의 `for_org=1` 결과로 확인한다. 검증할 때도 같은 값을 서버 환경에 적용한다.
3. [Turnix 무료 한도](https://turnix.io/turn-server)는 확인 당시 월 10GB다. [무료 한도에 도달하면 신규 발급에 429를 반환](https://turnix.io/docs/concepts/usage-limits)한다. [현재 사용량 API](https://turnix.io/docs/api-reference/usage)의 `current_plan`이 FREE, `is_overage_available`이 false이고 잔여량이 있을 때만 [15분 자격 증명](https://turnix.io/docs/api-reference/credentials)을 요청한다. 플랜 정보가 없거나 요금이 발생할 수 있으면 발급하지 않는다. 키 없는 환경에서는 외부 발급 API를 호출하지 않는다. 무료 플랜이나 공급자 정책이 바뀌면 재확인한다.
4. 운영 배포 후 기본 도메인의 `/api/venue/identity`에 STUN 주소만 내려오는지 확인한다. TURN은 진행 중인 공연에 로그인한 동일 출처 사용자의 초기 신호 조회에서만 제공한다. 인증 API 토큰과 coturn 원본 비밀키는 브라우저로 전달하지 않는다. TURN 임시 정보는 브라우저에서 사용하므로 수명 안에 재사용될 수 있다. 실제 공연 시 사용량과 승인되지 않은 사용을 점검한다.
5. 공연 중 **Voice connection**을 열어 서버 설정과 경로를 따로 본다. `TURN configured`는 접속 정보를 받았다는 뜻이다. 실제로 선택된 경로는 RTT 앞의 `TURN` 또는 `P2P`로 확인한다. 공연자 표본은 연결된 관객 한 명 기준이다. RTT는 귀에 들리기까지의 지연과 다르다.

## 동작과 비용

- 서버는 기존 신호 읽기와 중계 발급을 동시에 시작한다. 첫 사용량 조회가 3,044ms 걸린 사례를 반영해 Turnix 사용량 조회와 발급의 합산 대기 상한을 1.5초에서 4초로 조정했다. 최초 신호 조회만 6초까지 기다리고 이후 조회는 2초 상한을 유지한다. 같은 서버에서 한 사용자당 3초 이내 반복 요청을 건너뛴다. 분산된 서버 사이에서 이 제한은 공유되지 않는다. 외부 API 장애 시 기존 연결, 녹음 음원, 직접 연결을 유지할 수 있도록 처리했다. 직접 연결도 막힌 환경에서는 라이브 음성이 들리지 않을 수 있다.
- ICE 후보 수집 완료 시 즉시 진행한다. 중계를 설정하면 relay, STUN만 있으면 srflx 후보가 도착한 뒤 최대 140ms를 더 기다린다. 전체 수집 대기는 한쪽당 최대 2.5초와 1.2초다. 늦게 도착하는 후보는 빠질 수 있다. 짧은 단절은 1.4초 동안 기다리고 실패나 지속 단절 시 관객이 이전 연결 정리를 알리고 다시 요청한다. 공연자가 명시적으로 끄거나 오프라인이면 마이크를 자동 재시작하지 않는다.
- 브라우저별 1대1 송신이라 공연자 업로드는 관객 수에 비례한다. 중계를 쓰면 실제 전송량이 한도에서 차감된다. 사용량은 실제 공연 전후 대시보드에서 비교한다. 외부 서비스의 결제 수단 등록, 유료 플랜 전환, 원격 릴레이 서버 개설은 하지 않았다.

## 재현 방법

운영 환경 파일을 복사하지 않은 별도 로컬 사본을 사용한다. Node 24, Chrome, Edge와 Docker Desktop Linux 엔진이 필요하다. 중계 검사는 공식 coturn 이미지의 고정 다이제스트를 사용한다. 포트는 127.0.0.1에만 연결하고 중계 목적지는 같은 컨테이너로 제한한다. 실행별 임의 키를 생성하고 검사가 끝나면 컨테이너를 중지한다.

```powershell
npm ci
npm run lint
npm run format:check
npm run typecheck
npm test -- --maxWorkers=1
npm run build
node scripts/verify-venue-local.mjs voice --stun --drop-answer --startup-only
node scripts/verify-venue-local.mjs voice --blocked-stun --startup-only
node scripts/verify-voice-relay.mjs udp --bad-relay --stun --startup-only
node scripts/verify-voice-relay.mjs tcp --startup-only
node scripts/verify-voice-relay.mjs udp
```

무료 계정의 키만 서버 환경 변수로 주입한 격리 사본에서는 `node scripts/verify-venue-local.mjs voice --turnix --stun --startup-only`로 양쪽 외부 중계를 강제할 수 있다. `--startup-only`를 빼면 10회 재접속도 검사한다. 검증 실행기는 API 토큰과 coturn 서명 키를 로컬 Next.js 서버에만 넘긴다. 브라우저 시험 프로세스는 해당 값이 없음을 시작 시 확인한다. 실제 무료 할당량을 사용한다. 키가 없을 때의 기본 검사에는 외부 중계를 사용하지 않는다.

## 변경 지점과 로컬 실측

- `src/app/api/showcase/live/route.ts`와 `src/showcase/free-relay.ts`는 발급 대상과 요금 조건을 검사한다. `use-live-performance.ts`와 `voice-connection.ts`는 신호 대기와 재접속을 처리한다. `voice-diagnostics.ts`와 `src/app/audio-poc/audio-room.tsx`는 연결 구성과 실제 경로를 표시한다.
- `tests/free-relay.test.ts`, `tests/voice-relay-access.test.ts`, `tests/voice-connection.test.ts`는 외부 API 응답을 모의하고, 권한·시간 제한·회복 동작을 확인한다. `scripts/verify-voice-relay.mjs`, `scripts/verify-venue-local.mjs`, `tests/world-voice-recovery.browser.mjs`는 실제 WebRTC의 송신과 수신, 통계와 파형을 확인한다.
- Windows 1대, Chrome 159.0.8154.113 공연자와 Edge 159.0.4402.78 관객을 사용했다. 두 브라우저에 별도 계정을 만들고 300초 분량의 직접 생성한 테스트 WAV와 가상 마이크로 측정했다. 관객이 듣기를 누른 시각부터 수신 분석기의 첫 신호까지 측정했다. 초기 입장과 실제 사람의 목소리 지연은 포함하지 않는다.

| 최종 빌드 조건 | 선택 경로 | 첫 음성 | 두 반주 위치 차이 | 수신·손실 패킷 표본 |
| --- | --- | ---: | ---: | ---: |
| 외부 STUN, 최초 answer 누락 후 1회 재전송 | 직접 | 2,575ms | 1ms | 363 / 0 |
| 응답 없는 STUN | 직접 | 2,975ms | 1ms | 360 / 0 |
| 로컬 TURN 인증 거부 401, 외부 STUN 유지 | 직접 | 3,503ms | 13ms | 334 / 0 |
| 로컬 TURN TCP만 허용 | 중계 | 3,005ms | 9ms | 331 / 0 |
| 로컬 TURN UDP만 허용 | 중계 | 3,958ms | 35ms | 353 / 0 |

- 최종 빌드의 UDP 중계에서 관객을 오프라인 전환한 뒤 10회 모두 새 스트림으로 다시 수신했다. 매번 양쪽이 UDP relay를 사용했다. 복귀 직후부터 음성 감지까지 986~2,830ms(평균 2,219ms), 반주 복구 53~163ms, 두 반주의 차이는 최대 43ms였다. 5번째 중단은 6.5초, 나머지는 1.8초였다. 후반 5회는 브라우저 요청에 100ms 지연을 추가했다. 이는 실제 외부 회선의 전체 WebRTC 구간을 모사하지 않는다.
- UDP 시험의 가상 입력 펄스는 첫 표본 72~92ms, 마지막 표본 174~195ms였다. 마지막 359패킷 표본에서 손실은 0이었다. 공연자 오프라인 후 수동 재시작과 즉시 중지까지 확인했다. 수신·손실 수치는 짧은 표본이며 전체 통화 품질에 대한 보장은 없다.
- `npm run lint`, `npm run format:check` 각각 452개 파일, 타입 검사, 빌드와 Vitest 71개 파일 420건이 통과했다. 빌드에서 상위 사용자 폴더의 잠금 파일을 무시한다는 기존 경고가 있었다. CLI로 키가 없을 때 외부 TURN 검사가 중단되는 것도 확인했다. 실행 중 일부 구간은 단일 워커 단위 테스트와 겹쳤다.

- 별도로 상대 후보가 없는 상태에서 Chrome 58ms, Edge 93ms에 외부 STUN의 srflx 후보를 확인했다. 같은 기기에서는 통화가 먼저 연결되면 일부 브라우저가 srflx를 수집하지 않고 종료했다. STUN 자체의 응답과 실제 통화에서 선택한 경로를 분리해 검증했다.
- 최초 coturn 기동 중 이미지가 지원하지 않는 옵션을 제거하고 컨테이너 포트 바인딩 권한을 조정했다. UDP 중계 전용 초기 시험의 14초 수신 시간 초과는 로컬 모의 마이크 권한이 있는 Chrome에 루프백 후보가 없을 때 재현됐다. 로컬 중계 검사용 브라우저에만 루프백을 허용하고 다시 시험했다. 운영 브라우저 설정은 바꾸지 않았다.
- 화면 검증을 추가하는 도중 이전 빌드에 대한 새 표시 검사에서 요소를 찾지 못했다. 화면 코드를 다시 빌드한 뒤 위 시나리오에서 설정 표시와 실제 경로를 모두 확인했다.
- 이전 배포 `0471f23`에서 기본 도메인에서 비로그인 신원 응답은 200, STUN 0개, TURN 정보 없음, `private, no-store`였다. [Vercel 환경 변수는 새 배포에 적용](https://vercel.com/docs/environment-variables/managing-environment-variables)된다.

### 배포 전 키 격리 확인

- 검증 실행기의 키 전달 경로를 분리한 후 관련 Vitest 4개 파일 29건, 린트, 포맷, 타입 검사를 다시 통과했다. 로컬 coturn UDP 강제 중계에서 Chrome과 Edge 양쪽 relay 선택, 첫 음성 2,964ms, 수신 330패킷·손실 0, 반주 차이 20ms를 확인했다. 이 측정은 Turnix의 외부 회선 결과에 포함하지 않는다.

- 전체 테스트와 빌드가 겹친 첫 실행에서 `tests/migrations.test.mjs`의 PGlite 초기화가 포함된 검사가 5초를 넘겼다. 기본 제한을 유지한 단독 재실행에서 해당 파일의 10개 검사가 모두 통과했다. 운영 DB 마이그레이션은 실행하지 않았다.
- 최종 빌드와 린트·포맷 검사(452개 파일), 타입 검사를 통과했다. 브라우저 검사와 겹치지 않게 `npm test -- --maxWorkers=1`을 실행해 71개 파일 423개 검사가 통과했다.

## 실제 두 기기와 별도 회선에서 남은 검증

- 승인된 리허설에서 공연자는 유선 또는 Wi-Fi와 헤드폰, 관객은 별도 기기와 셀룰러를 사용한다. 테스트 전 네트워크·브라우저와 음성 입력 장치를 기록한다.
- 관객이 듣기를 누른 시점부터 첫 음성까지, 연결 경로·RTT·지터·손실률과 체감 끊김을 기록한다. 실제 마이크 음질은 가상 신호 검사로 대체할 수 없다.
- 관객 회선을 변경하고 연결 복귀 후 5초 이내 음성 수신, 반주 차이 0.5초 이하를 확인한다. 공연자 회선 중단 후에는 사용자가 다시 시작하기 전까지 마이크가 꺼져 있어야 한다. 마지막으로 한도와 서버 사용량 변화를 확인한다.
