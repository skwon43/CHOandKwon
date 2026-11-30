# KC / FIRST STAGE

신진·독립 아티스트가 첫 관객을 만나는 공동 청취 및 공연 프로젝트다. 랜딩 페이지에서 `Enter the venue`로 가상 공연장에 입장하거나 `Try shared listening`으로 공동 청취 데모를 열 수 있다.

## 현재 상태

**Phase 02 Virtual Venue까지 완료했다. Phase 03 Authentication & Profiles는 제품 소유자의 승인을 기다린다.**

프로젝트를 처음 보는 사람이나 개발 에이전트는 [REPORT.md](REPORT.md)에서 제품 목표, 구현 범위와 검증 결과를 확인한다. 작업을 시작할 때는 [AGENTS.md](AGENTS.md)를 읽고 [ROADMAP.md](ROADMAP.md)에서 승인 범위와 다음 완료 기준을 확인한다.

## 로컬 실행

Node.js 24 LTS와 npm을 권장한다. 지원 Node.js 범위는 `package.json`에 명시되어 있다. 명령은 이 저장소 루트에서 실행한다. Windows PowerShell에서 실행 정책이 `npm.ps1`을 차단하면 아래 명령의 `npm` 대신 `npm.cmd`를 사용한다.

```sh
npm ci
npm run dev
```

브라우저에서 [로컬 랜딩](http://127.0.0.1:3000)을 연다. 3000번 포트가 점유되어 있으면 터미널에 출력된 주소를 사용하거나 `npm run dev -- --port 3001`로 포트를 지정한다. 이 단계에는 `.env.local`이나 외부 계정이 필요 없다.

## 공동 청취 데모

1. 두 브라우저에서 같은 로컬 서버의 [`/audio-poc`](http://127.0.0.1:3000/audio-poc) 페이지를 연다.
2. 첫 번째 브라우저에서 `Join listening`을 누르고 잠시 후 두 번째 브라우저에서도 참여한다. 곡명, 재생 위치, 연결 상태를 비교한다.
3. 연결 복구를 확인하려면 한 브라우저의 개발자 도구 Network 탭에서 Offline을 적용했다가 해제한다. `Reconnecting` 상태에서 일시 정지한 브라우저가 다시 `Connected`로 표시되며 현재 구간을 재생한다.

`Basement Signal`은 이 데모를 위해 합성한 48초 PCM WAV다. `node scripts/generate-audio-poc.mjs`로 같은 파일을 다시 만들 수 있다.

## 가상 공연장

1. 독립된 두 브라우저에서 같은 로컬 서버의 [`/venue`](http://127.0.0.1:3000/venue)를 연다. 참가자 목록과 발밑 원으로 자신의 아바타를 찾는다.
2. 한 브라우저에서 이동 버튼을 누르거나, 버튼에 포커스를 두고 방향키 또는 WASD로 움직인다. 두 화면에서 아바타 위치를 비교한다.
3. 두 브라우저에서 `Join listening`을 누른다. `Use lightweight mode`로 전환한 뒤에도 재생 상태와 참가자 목록을 확인할 수 있다.
4. `Leave venue`로 나가거나, 개발자 도구의 Offline을 켰다가 해제해 다른 브라우저의 참가자 표시를 확인한다.

## 검사

```sh
npm run lint
npm run format:check
npm run typecheck
npm test
npm run build
```

`npm run format`은 소스와 설정 파일의 포맷을 정리한다. `npm run test:watch`는 테스트를 변경할 때 다시 실행한다. 단위 테스트는 랜딩 문구와 서버 시간 기준, 반복 재생 경계, WAV 길이를 검증한다.

브라우저 실측에는 설치된 Chrome과 Edge가 필요하다. `npm run build` 후 첫 터미널에서 `npm start -- --port 3001`, 두 번째 터미널에서 `npm run test:audio-poc -- http://127.0.0.1:3001`을 실행한다. 정상 재생·중간 입장·재접속의 측정 방법과 기록은 [ROADMAP.md](ROADMAP.md)에 있다.

공연장 검증은 같은 로컬 서버 주소에서 `npm run test:venue -- http://127.0.0.1:3001`을 실행한다. 공연장 경로에서 오디오를 실측하려면 `npm run test:audio-poc -- http://127.0.0.1:3001 /venue`를 실행한다. 서버를 다른 포트에서 시작한 경우 테스트 명령의 포트도 맞춘다.

## 프로젝트 문서

| 문서 | 내용 |
| --- | --- |
| [AGENTS.md](AGENTS.md) | 첨부 원문의 영어 Master Guideline |
| [PRODUCT.md](PRODUCT.md) | 목적, 핵심 경험, MVP 범위와 지표 |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 로컬 구현과 후속 시스템 경계 |
| [ROADMAP.md](ROADMAP.md) | 단계별 작업, 완료 기준과 검증 기록 |
| [DECISIONS.md](DECISIONS.md) | 적용한 선택, 잠정 수치와 미정 사양 |
| [DESIGN.md](DESIGN.md) | 시각 방향, 랜딩과 공연장 원칙 |
| [REPORT.md](REPORT.md) | Phase 00~02 개발 보고 요약과 인수인계 |
| [Virtual_Concert_Platform.md](Virtual_Concert_Platform.md) | 저장소의 초기 기획 및 플랫폼 탐색 기록. 현재 제품 범위는 [PRODUCT.md](PRODUCT.md) 기준 |
