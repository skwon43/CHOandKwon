# KC / FIRST STAGE

신진·독립 아티스트가 첫 관객을 만나는 공동 청취 및 공연 프로젝트다. 랜딩 페이지에서 `Enter the venue`로 가상 공연장에 입장하거나 `Try shared listening`으로 공동 청취 데모를 열 수 있다.

## 현재 상태

**Phase 03 Authentication & Profiles까지 완료했다. Phase 04 Showcase System은 제품 소유자의 승인을 기다린다.**

프로젝트를 처음 보는 사람이나 개발 에이전트는 [REPORT.md](REPORT.md)에서 제품 목표, 구현 범위와 검증 결과를 확인한다. 작업을 시작할 때는 [AGENTS.md](AGENTS.md)를 읽고 [ROADMAP.md](ROADMAP.md)에서 승인 범위와 다음 완료 기준을 확인한다.

## 로컬 실행

Node.js 24 LTS와 npm을 권장한다. 지원 Node.js 범위는 `package.json`에 명시되어 있다. 명령은 이 저장소 루트에서 실행한다. Windows PowerShell에서 실행 정책이 `npm.ps1`을 차단하면 아래 명령의 `npm` 대신 `npm.cmd`를 사용한다.

```sh
npm ci
npm run db:migrate
npm run dev
```

Phase 03 인증을 사용하기 전에 `.env.example`을 `.env.local`로 복사하고 `BETTER_AUTH_SECRET`을 32바이트 이상의 임의 값으로 바꾼다. 아래 명령으로 값을 생성할 수 있으며 출력값 자체는 Git에 넣지 않는다.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

`BETTER_AUTH_URL`은 실제 로컬 주소와 포트를 사용한다. 기본값은 `http://127.0.0.1:3000`이다. `npm run dev`와 `npm start`는 시작 전에 마이그레이션을 자동 실행한다. 데이터는 기본적으로 Git에서 제외된 `.data/kc-postgres.tar.gz`에 저장된다.

브라우저에서 [로컬 랜딩](http://127.0.0.1:3000)을 연다. 3000번 포트가 점유되어 있으면 `.env.local`의 URL과 실행 포트를 함께 바꾸고 `npm run dev -- --port 3001`처럼 실행한다. 외부 계정이나 유료 서비스는 필요하지 않다.

## 계정과 프로필

1. 랜딩의 `Sign in` 또는 [`/auth`](http://127.0.0.1:3000/auth)에서 계정을 만든다. 이메일, 10~128자 비밀번호, 표시 이름은 필수이며 아티스트 이름과 소개는 선택 사항이다.
2. [`/profile`](http://127.0.0.1:3000/profile)에서 표시 이름, 아티스트 이름, 소개, 활동 지역, 시간대와 선호 언어를 수정한다. 표시 이름은 중복될 수 있고 공개 UUID가 계정을 구분한다.
3. 로그인한 상태로 `/venue`에 들어가면 다른 참가자에게 공개 표시 이름이 보인다. 이메일과 내부 사용자 ID는 전달되지 않는다. 로그아웃해도 비로그인 게스트로 공동 청취와 공연장 이용을 계속할 수 있다.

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

`npm run format`은 소스와 설정 파일의 포맷을 정리한다. `npm run test:watch`는 테스트를 변경할 때 다시 실행한다. 단위 테스트는 랜딩 문구, 서버 시간 기준, 반복 재생 경계, WAV 길이, 공연장 접속 상태와 프로필 입력 검증을 확인한다.

브라우저 실측에는 설치된 Chrome과 Edge가 필요하다. `npm run build` 후 첫 터미널에서 `npm start -- --port 3001`, 두 번째 터미널에서 `npm run test:audio-poc -- http://127.0.0.1:3001`을 실행한다. 정상 재생·중간 입장·재접속의 측정 방법과 기록은 [ROADMAP.md](ROADMAP.md)에 있다.

공연장 검증은 같은 로컬 서버 주소에서 `npm run test:venue -- http://127.0.0.1:3001`을 실행한다. 공연장 경로에서 오디오를 실측하려면 `npm run test:audio-poc -- http://127.0.0.1:3001 /venue`를 실행한다. 서버를 다른 포트에서 시작한 경우 테스트 명령의 포트도 맞춘다.

인증 검증은 비어 있는 테스트용 데이터베이스와 프로덕션 서버를 실행한 뒤 다음 명령을 사용한다. 두 계정 가입, 잘못된 로그인, 권한 분리, 공개 응답, 로그아웃, 공연장 신원 전환과 390px 화면을 검사한다.

```powershell
$env:KC_AUTH_TEST_ID="restart-proof"
npm run test:auth -- http://127.0.0.1:3001
```

`npm run test:auth-persistence -- http://127.0.0.1:3001 restart-proof`는 동일한 `KC_DATABASE_FILE`로 서버를 재시작한 뒤 위 테스트가 만든 기존 계정과 프로필을 확인한다. `KC_SESSION_EXPIRES_IN=2`로 별도 서버를 시작하고 `npm run test:auth-expiry -- http://127.0.0.1:3001`을 실행하면 3.1초 뒤 만료를 확인할 수 있다. 이 만료 변수는 테스트 전용이며 기본값은 604800초다.

## 프로젝트 문서

| 문서 | 내용 |
| --- | --- |
| [AGENTS.md](AGENTS.md) | 첨부 원문의 영어 Master Guideline |
| [PRODUCT.md](PRODUCT.md) | 목적, 핵심 경험, MVP 범위와 지표 |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 로컬 구현과 후속 시스템 경계 |
| [ROADMAP.md](ROADMAP.md) | 단계별 작업, 완료 기준과 검증 기록 |
| [DECISIONS.md](DECISIONS.md) | 적용한 선택, 잠정 수치와 미정 사양 |
| [DESIGN.md](DESIGN.md) | 시각 방향, 랜딩과 공연장 원칙 |
| [REPORT.md](REPORT.md) | Phase 00~03 개발 보고 요약과 인수인계 |
| [Virtual_Concert_Platform.md](Virtual_Concert_Platform.md) | 저장소의 초기 기획 및 플랫폼 탐색 기록. 현재 제품 범위는 [PRODUCT.md](PRODUCT.md) 기준 |
