# KC 디자인 방향

## 제품 인상

FIRST STAGE는 독립 음악 커뮤니티의 작은 지하 공연장을 지향한다. 검정, 차콜, 낮은 채도의 보라색을 사용하고 공연자와 음악을 먼저 보여준다. 시각적 기준은 얼터너티브 공연 포스터, 낮은 조도의 무대와 가까이 모인 관객이다. 과도한 네온, 장식 위주의 게임 UI, 범용 SaaS 대시보드 패턴을 피한다.

## Phase 00 랜딩

- 영어 제목과 짧은 소개문으로 첫 관객을 만나는 제품 목적을 보여준다. `How it works`는 같은 페이지의 Listen → Earn → Perform → Connect 설명으로 이동한다.
- 로컬 프로토타입임을 헤더에 표시한다. 화면 텍스트는 `src/i18n/messages.ts`에, 팔레트와 반응형 스타일은 `src/app/globals.css`에 둔다.
- 헤드라인은 굵은 시스템 글꼴을 사용한다. 키보드 포커스 표시, 시맨틱 제목과 목록, 텍스트 뒤 명암 오버레이를 적용한다. 넓은 화면에서는 네 열, 좁은 화면에서는 두 열로 순환 과정을 표시한다.
- 히어로는 내장 이미지 생성 도구로 만든 공연장 콘셉트 정지 이미지다. 1536 × 1024 WebP를 프로젝트에 둔다. [공연장 이미지](public/underground-stage.webp)

## 랜딩 및 공통 탐색 개편

- 랜딩은 실제 SUBLEVEL 01 렌더와 캔버스에서 그린 동심 파동을 겹친다. 공연 여부와 관계없이 첫 화면의 기본 행동은 공연장 입장이고, 음악 탐색은 보조 행동이다. 실제 공연 중에만 아티스트와 곡을 표시한다.
- 모바일에서는 무대 이미지, 제목, 핵심 행동을 세로로 배치한다. 공통 탐색은 콘텐츠와 계정 링크를 나누고 현재 화면을 표시한다. 색상은 검정 바탕과 보라색 무대 조명, 살구색 주요 행동 강조를 사용한다.
- 입장 링크는 일반 HTML로 제공한다. 파동은 크기 변경 시에만 다시 그리며 동작 감소 설정에서는 확대 전환을 생략한다.

## Phase 02 공연장

- 지하 공연장을 고정된 시점에서 보여준다. 앞쪽 관객 구역과 뒤쪽의 높은 무대를 구분하고, 보라색 계열의 무대 조명과 무채색 벽을 사용한다.
- 로컬 아바타의 발밑에 밝은 원을 표시한다. 참가자 카드에서도 아바타 색상과 본인 표시를 확인할 수 있다.
- 이동 버튼과 포커스된 상태의 방향키·WASD를 지원한다. 경량 모드에서는 3D 화면 대신 공연장 사진, 오디오, 참가자 목록을 제공한다.

## Phase 03 계정과 프로필

- `/auth`와 `/profile`은 기존 차콜 배경, 낮은 채도의 보라색, 굵은 대문자 제목과 직선형 테두리를 유지한다. 범용 관리 화면보다 공연장 입장 전 작성하는 간결한 멤버 카드처럼 보이게 구성한다.
- 가입과 로그인은 같은 카드의 탭으로 구분한다. 필수 항목과 선택 항목, 비밀번호 길이, 표시 이름 중복 정책을 문장으로 표시하고 오류와 저장 완료 상태는 보조 기술이 읽을 수 있게 제공한다.
- 넓은 화면에서는 필드를 두 열로 배치하고 390px 화면에서는 한 열로 바꾼다. 키보드 포커스, 명시적 레이블, 기본 브라우저 자동 완성을 유지한다.
- 공연장 참가자 목록은 로그인 사용자에게 공개 표시 이름을 보여주고, 비로그인 사용자는 기존 지역화된 게스트 이름을 사용한다. 이메일과 내부 식별자는 화면에 표시하지 않는다.

## Phase 04 트랙 라이브러리

- `/tracks`는 범용 파일 관리자보다 공연을 준비하는 아티스트의 개인 라이브러리로 보이게 한다. 굵은 포스터형 제목, 차콜 패널과 낮은 채도의 보라색 강조색을 유지한다.
- 넓은 화면에서는 업로드 폼을 고정된 왼쪽 열, 트랙 편집 목록을 오른쪽 열에 둔다. 48rem 이하에서는 한 열로 쌓아 390px 화면에서도 가로 스크롤 없이 사용한다.
- 업로드 중·성공·실패·빈 목록과 활성·비활성 상태를 텍스트로 표시한다. 파일 제한, 권리 확인, AI 콘텐츠 유형을 제출 전에 볼 수 있고 모든 입력에 명시적 레이블을 둔다.
- 삭제는 확인 대화상자를 거치고, 비활성화는 삭제와 분리한다. 쇼케이스 신청이 성공하면 공연장으로 이동하며 현재 공연자는 라이브 카드에서 마이크를 시작한다.

## Phase 04 라이브 공연 카드

- 녹음 트랙 재생 상태, 공연자 마이크 상태와 공연 순서를 같은 카드 안에서 구분한다. 마이크 시작은 브라우저 권한을 요구하며 헤드폰 사용 안내를 함께 보여준다.
- 관객은 공연자 음성 연결 상태를 확인하고 자동재생이 차단되면 직접 허용할 수 있다. 박수·하트·불꽃 반응은 44px 이상의 버튼과 텍스트 레이블·누적 수치로 제공한다.
- 마이크가 연결되지 않아도 녹음 트랙과 공연 일정은 계속 사용할 수 있어야 한다.

## 후속 공연장 원칙

- 무대와 현재 아티스트를 쉽게 찾을 수 있는 소형 공연장을 구성한다. 로우폴리 3D, 제한된 조명 효과, 단순하고 익명성이 있는 아바타를 사용한다.
- 공연장 입장·퇴장, 접속자와 이동, 현재·다음 공연자, 반응, 채팅, 크레딧 잔액을 찾기 쉽게 배치한다.
- 일반적인 노트북과 스마트폰에서 공동 청취를 먼저 검증한다. 모션 감소 및 경량 모드를 제공하고, 3D를 꺼도 주요 기능에 접근할 수 있어야 한다.

## 원문의 참고 이미지

- [iF Design · Cloud Music Immersive Community Building](https://images.openai.com/static-rsc-4/9qPC9dT57bDc-X60yjDT3GyZ4SbeXTtK_M4M25CjbpAnRou80fGPgF5-LPoB2vsGJ0-0b7-0LDZXNcQ04vyTztxIf8QYFvCiqC2CrOs5sGhimMpWm_UtBDItgmKZk4kW8gXdKNBLCXFQFzvl3sar60t72ousp5paeyRjcoa-Guw?purpose=inline)
- [Anton Prostiakov · Music Landing page](https://images.openai.com/static-rsc-4/Hibq4yV3NLXbztLxyXWcVp9KuhI1ZsRoLY11ligEu6daziqiYOealeiTR_f2Tp_900nzrrAK2Y49ebglFSpM_Zj4NLx_CfP92ewt7XBp3eA2QA0jXENx7dGYPTxNs99-pjkkI4yq0dXlH0u-HZrFAO7T-z56Fjj93hq3xsA665A?purpose=inline)
- [Rec_Rhythm](https://images.openai.com/static-rsc-4/W1huAQ5tdiLXSJ9WhS7TLWb3_XIRhRPBC7Etzf6RbVjoLfC8hqzY6Nv_NscIGeli2-VwSv3bI66TOaYC1ZSdXgbLZx_KOj4c-YpWSENgUs2Gtwx2OgSfuaTt1WAkb-kKxvL8r8_qjJwOC-ggF_jjkxG61FgrFZk_41LxSjYCiw?purpose=inline)

## Phase 00 이미지 생성 프롬프트

```text
Create one photorealistic editorial film still for the wide hero of an independent music project's local prototype. A tiny standing-room underground music club, seen at eye level from behind an intimate shoulder-to-shoulder audience. A single anonymous performer at a small low stage on the right third, near black silhouettes and gritty old brick, sparse muted violet beams and a few warm white highlights through subtle haze. Wide 3:2 landscape that can be cropped to cinematic panoramic and also cropped to its right side: keep the performer around 70% of the width and 55% down, with the left half shadowy, subdued, and almost empty of highlights for large light text. Restrained alternative music editorial look, tactile subtle 35 mm film grain, charcoal black and smoky gray-purple. Emphasize the close scale of an independent basement gig, not an arena. No readable text, signage, logos, borders, watermark, colored neon signage, or interface.
```

## UI-01 서비스 화면 · 2026-12-02

시각 디자인은 제품 소유자 최종 승인 대기 상태다.

- 차콜 `#0c0d0d`, 아이보리 `#f2eee5`, 코럴 `#f28d79`, Inter를 서비스 토큰으로 사용한다. 데스크톱은 공연 사진과 제목을 겹치고, 모바일은 사진과 내용을 위아래로 배치한다. [Discover](https://www.figma.com/design/w1lGm5oBbXeMvIDRDJURpU/?node-id=2-2) · [Discover Mobile](https://www.figma.com/design/w1lGm5oBbXeMvIDRDJURpU/?node-id=2-62)
- 어두운 검색 입력, 얇은 구분선과 곡 목록, 아티스트 소개 및 행동 영역, 보관함 섹션을 공통 컴포넌트로 구성한다. 공개 프로필 아트워크는 이니셜로 표시한다. [Search](https://www.figma.com/design/w1lGm5oBbXeMvIDRDJURpU/?node-id=2-58) · [Artist](https://www.figma.com/design/w1lGm5oBbXeMvIDRDJURpU/?node-id=2-18) · [Following](https://www.figma.com/design/w1lGm5oBbXeMvIDRDJURpU/?node-id=2-22)
- 홈페이지는 공개 음악·아티스트 조회와 요청 시점의 쇼케이스 일정을 사용한다. 진행 중인 공연이 있으면 현재 아티스트와 곡을 표시하며, 대기열의 첫 항목은 다음 공연으로 표시한다. 공연이 비어 있으면 탐색과 아티스트 목록이 대표 진입점이 된다. 아티스트 프로필에 등록 이미지가 생기면 이니셜과 함께 표시 우선순위를 정한다.

### 전역 재생 아키텍처 검토

UI-01 당시 `/venue`의 `AudioRoom`이 오디오와 서버 타임라인을 관리했다. 페이지를 벗어나면 오디오가 정지했다. 이 구조의 지속 재생 변경은 PLAYER-01에 기록한다.

## UI-02 주요 서비스 화면 · 2026-12-02

- 발견은 넓은 검색창과 음악·아티스트 전환을 중심으로 구성한다. 실제 목록은 곡 정보와 행동을 나란히 배치하고, 아티스트는 이미지 자리와 이름을 먼저 표시한다. [Search](https://www.figma.com/design/w1lGm5oBbXeMvIDRDJURpU/?node-id=2-58)
- 아티스트 화면은 아트워크와 프로필 소개, 팔로우, 라이브 입장을 묶고 공개 음악과 현재·다음 공연을 이어서 배치한다. 보관함은 팔로우 아티스트를 먼저 표시하고, 넓은 화면에서 저장 음악과 팔로우 공연을 나란히 보여준다. [Artist](https://www.figma.com/design/w1lGm5oBbXeMvIDRDJURpU/?node-id=2-18) · [Following](https://www.figma.com/design/w1lGm5oBbXeMvIDRDJURpU/?node-id=2-22)
- Studio는 업로드 화면으로 곧바로 이동할 수 있게 하고, 음악 관리와 기존 쇼케이스 진입을 구분한다. 재생 권한과 권리 확인은 기존 계약을 따른다. [Studio](https://www.figma.com/design/w1lGm5oBbXeMvIDRDJURpU/?node-id=2-26)
- 등록 이미지가 없는 곡과 아티스트는 이니셜과 공통 색면을 사용한다. 미디어 저장과 제공 정책은 MEDIA-01에서, 페이지 이동 시 재생을 유지하는 정책은 PLAYER-01에서 검토한다.

## PLAYER-01 공통 미니 플레이어 · 2026-12-02

미니 플레이어는 기존 차콜 표면과 코럴 버튼, MEDIA-01 커버를 사용한다. 실제 공연과 아티스트, 서버 타임라인, 개인 출력과 연결 상태를 보여준다. 화면 폭이 좁으면 진행 시간과 조작을 줄바꿈하고 페이지 바닥에 도크의 실제 높이만큼 여백을 둔다. Studio에서 라이브를 청취 중이면 미리 듣기로 전환하기 전에 선택할 수 있다. 공연자 제어에는 공연장을 나갈 때 송출이 종료된다는 안내를 표시한다.

## 공연장과 서비스 화면의 연결

홈에서는 동심 파동이 천천히 움직이고 탐색·프로필·스튜디오 상단에서는 같은 색의 곡선이 흐른다. 등록 이미지가 없는 항목에는 이름으로 정한 색과 이니셜을 표시한다. 플레이어 막대는 재생 상태에 반응하는 장식이며 음량 측정값을 표시하지 않는다. 동작 줄이기 설정에서는 전환과 반복 모션을 생략한다.
