# 운영 준비 점검

## 채팅 24시간 정리

- 수정 전 Production에서 24시간을 넘긴 채팅은 33건이었고 모두 48시간을 넘겼다. Vercel에 `CRON_SECRET`이 없어 예약 호출은 인증을 통과할 수 없는 상태였다. 최근 자동 호출 로그는 보존 범위에서 확인하지 못했다.
- Vercel Production에 새 서버 전용 `CRON_SECRET`을 등록했다. 예약 경로는 `/api/maintenance/chat`, 일정은 매일 UTC 03시다. 인증에 성공한 호출만 만료 채팅과 라이브 신호를 정리한다. 채팅 본문 없이 삭제 건수와 예약 호출 여부를 런타임 로그에 남긴다. [Vercel Cron 운영 문서](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs)
- 채팅 조회는 작성 후 24시간이 지난 행을 즉시 숨긴다. 물리 삭제는 일일 작업 때 진행된다. 개인 메시지와 신고에 첨부된 증거는 이 작업의 대상이 아니다. 다음 예약 실행의 성공은 Vercel Cron의 View Logs에서 `Venue retention completed`와 `scheduled: true`를 확인한다.

## DB와 음원 복원

- Production과 연결이 없는 PostgreSQL 17 컨테이너에서 `pg_dump`로 테스트 DB를 보관하고 별도 DB에 `pg_restore`를 실행했다. 21개 마이그레이션 이름·체크섬, 트랙과 신고 RLS, 신고 테이블의 브라우저 역할 접근 차단을 확인했다.
- 음원은 DB와 별도 복원했다. 합성 WAV 원본 2,304,044바이트를 DB가 참조하는 키로 복원했고 SHA-256이 일치했다. 이전 Production 테스트에서 직접 업로드한 같은 합성 음원 한 건도 비공개 Storage에서 읽어 로컬 복사본을 검증했다. 운영 DB나 Storage에는 이 테스트로 쓰지 않았다.
- Docker에서 다시 실행하려면 `node scripts/rehearse-backup-restore.mjs`를 사용한다. 샘플 데이터는 임시 경로에 출력된다. 현재 운영 조직은 Supabase Free 플랜이다. 운영 전체 백업의 보관 위치와 주기, 복구에 걸리는 시간은 아직 정하지 않았다. 무료 환경은 Supabase CLI 논리 백업을 별도로 보관하는 방식이 필요하다. DB와 객체 백업을 같은 복구 시점 기준으로 관리하고, 실제 전체 복원은 운영과 분리된 승인된 대상에서 실시한다. [Supabase 백업 범위](https://supabase.com/docs/guides/platform/backups)

## 비밀번호 복구

- 기존 Production에는 이메일 기반 비밀번호 재설정이 없었다. Better Auth를 사용해 30분 재설정 링크를 발급하고, 성공 시 기존 세션을 종료하는 경로를 추가했다.
- 로컬 테스트에서 등록되지 않은 주소에도 같은 응답을 보이고, 등록 주소에만 메일 전송을 요청하는지 확인했다. 재설정 링크 1회 사용, 기존 세션 해제, 기존 비밀번호 거부, 새 비밀번호 로그인을 검증했다. 실제 발송은 테스트에서 모의 처리했다. [Better Auth 재설정 안내](https://better-auth.com/docs/authentication/email-password)
- 운영 메일을 켜려면 승인된 발신 주소와 메일 계정이 필요하다. Vercel Production에 서버 전용 `RESEND_API_KEY`와 `KC_RESET_EMAIL_FROM`을 설정한 뒤 배포하고, 운영팀 소유 테스트 메일로 링크 도착과 복구를 확인한다. 두 설정 중 하나라도 빠지면 복구 링크는 표시되지 않는다. [Resend 메일 API](https://resend.com/docs/api-reference/emails/send-email)

## 신고 처리

- Production 읽기 전용 집계에서 신고 0건, 처리 이력 0건, 콘텐츠 운영자 0명을 확인했다. 운영에서 신고가 들어와도 검토할 지정 계정이 아직 없다.
- 격리 Chrome에서 신고와 채팅 증거 접수, 콘텐츠 운영자의 검토 및 처리, 이력 저장을 확인했다. 일반 사용자, 신고 대상자, 공연 운영 전용 계정의 운영자 기능 접근은 차단됐다.
- 실제 운영 담당자의 공개 프로필 ID로 콘텐츠 운영 권한을 부여한 뒤 테스트 신고 한 건으로 확인한다. 로컬에서 역할 분리와 처리 결과를 재현하려면 빌드 후 `node tests/world-moderation.browser.mjs 4362`를 실행한다.

## 반영 확인

- Vercel Production은 기능 커밋 `936ef51`을 Ready·Current로 표시했다. Cron Jobs에서 `/api/maintenance/chat` 상태는 Active였고 다음 실행은 UTC 03시였다. 점검 당시 다음 실행까지 약 23시간이 남았으며, 만료 채팅 33건은 아직 남아 있었다. 예약 호출의 첫 성공은 미확인이다. [Production 배포](https://vercel.com/tntechskwon-6722s-projects/kc-first-stage/5nCSnchjUY8SKpWpdouo6NaeCuMU) · [Cron Jobs](https://vercel.com/tntechskwon-6722s-projects/kc-first-stage/schedules/cron-jobs)
- Production 요청에서 비인증 채팅 정리와 신고 검토는 각각 HTTP 401이었다. 메일 미설정 상태의 비밀번호 복구 경로는 HTTP 404였다. 로컬 단위·통합 18건, 신고 Chrome 검증, 타입 검사 및 빌드는 통과했다.
