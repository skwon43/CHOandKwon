# AGENTS.md — KC Project

## 1. Project Identity

Working project name: KC
Working product name: FIRST STAGE (temporary)

KC is a community-driven virtual music venue
for emerging and independent music creators.

The platform enables creators to discover,
support, and perform for one another.

Core principle:

Listen → Earn → Perform → Connect

This project is NOT:

- A Spotify competitor.
- A conventional music streaming platform.
- A YouTube or Twitch clone.
- A traditional paid online concert service.
- A cryptocurrency project.
- A large-scale metaverse game.

The primary objective is to help emerging
artists find their first genuine audience.


## 2. Product Philosophy

Prioritize music, discovery, and community.

The virtual venue is an interface for musical
interaction, not the primary product itself.

A successful product must provide:

- Low barriers to performing.
- Free access for listeners.
- Meaningful artist discovery.
- Shared listening experiences.
- Genuine audience interaction.
- Fair access to performance opportunities.

Do not prioritize graphical complexity over
music quality, accessibility, or reliability.


## 3. Core User Loop

1. A user enters a virtual music venue.
2. The user listens to other artists.
3. Eligible listening time earns Stage Credits.
4. Credits can be redeemed for performance slots.
5. The user uploads an original music track.
6. The user performs during a scheduled session.
7. Other listeners discover the artist.
8. Listeners may follow or save the artist.
9. The community repeats the cycle.

Users can act as both artists and listeners.

Do not enforce permanent separation between
artist and audience accounts.


## 4. Stage Credit Economy

Stage Credits are internal platform credits.

They are NOT cryptocurrency.

Initial rules:

- No blockchain.
- No cash withdrawals.
- No user-to-user trading.
- No external exchange.
- Credits are earned through eligible listening.
- Credits are spent on performance reservations.
- Daily earning limits must be configurable.
- Reward rates must be configurable.
- Performance costs must be configurable.

Suggested prototype defaults:

- 1 credit per eligible listening minute.
- 30 credits per 5-minute performance slot.
- 60 earned credits per account per day.
- Maximum one performance per showcase.

These values are experimental and must not
be permanently hardcoded.

All credit issuance and spending must be
validated by the server.

Never trust client-submitted credit balances
or listening duration.

Use a transactional credit ledger.

Prevent duplicate issuance and double spending.

Credit rewards must not depend on positive
reviews, likes, or follows.


## 5. MVP Scope

Build the smallest functional product that
can validate the core user loop.

Required MVP features:

- User registration and authentication.
- Artist and listener profiles.
- One virtual music venue.
- Shared music playback.
- Scheduled artist showcases.
- Music upload and validation.
- Real-time participant presence.
- Basic avatars.
- Audience reactions.
- Text chat.
- Listening session tracking.
- Stage Credit transactions.
- Performance reservation queue.
- Artist following.
- Administrative moderation tools.
- Basic product analytics.

Initial target:

- 20–30 concurrent participants.
- One shared venue.
- Scheduled community showcases.
- 5–10 minute artist slots.

Concurrency targets require actual load testing.


## 6. Explicitly Out of Scope

Do not implement the following during MVP:

- Large open worlds.
- VR headset support.
- Cryptocurrency or NFTs.
- Artist cash payouts.
- Real-money credit purchases.
- Advanced avatar customization.
- Complex character physics.
- AI recommendation systems.
- Native mobile applications.
- Live microphone broadcasting.
- Full music distribution services.
- Major-label music catalogs.
- External streaming integrations.
- Automated AI music generation.

Do not add these features without explicit
product owner approval.

Owner-approved exception (2026-12-02):

- Phase 04 may include a limited one-way artist
  microphone proof of concept alongside the
  recorded showcase track.
- Audience members may send lightweight reactions.
- Audience microphone audio, recording, paid relay
  infrastructure, and public deployment remain out
  of scope until separately approved.


## 7. Recommended Technology Stack

Use a simple TypeScript-based web architecture.

Frontend:
- Next.js
- React
- TypeScript
- Tailwind CSS

Virtual venue:
- Babylon.js or Three.js
- Lightweight low-poly graphics

Backend:
- Next.js server-side functionality
- Supabase
- PostgreSQL

Authentication:
- Supabase Auth

Realtime:
- Supabase Realtime for the initial prototype
- Colyseus only if multiplayer requirements
  exceed the initial realtime architecture

Music:
- HTML Audio API
- Web Audio API where necessary
- FFmpeg for future audio processing

Storage:
- Supabase Storage or Cloudflare R2

Testing:
- Vitest
- Playwright

Future integrations:
- LiveKit / WebRTC for live audio
- Stripe for payment processing
- WebXR for optional VR support

Use current compatible stable versions.
Maintain a dependency lockfile.

Avoid adding dependencies without a clear need.


## 8. Architecture Principles

Separate the following systems:

- User interface
- Virtual venue renderer
- Audio playback
- Showcase scheduling
- Realtime presence
- Credit economy
- Authentication
- Database access
- Moderation
- Analytics

Avoid tightly coupling audio playback
to the 3D rendering engine.

The product must remain usable even when
the 3D renderer is disabled.

A lightweight mobile interface must be
possible without rebuilding the backend.

Prefer a modular monolith for the MVP.
Do not introduce microservices prematurely.


## 9. Audio System Requirements

Recorded audio is the primary MVP format.

Artists must be able to upload original
recorded music without using a microphone.

The server manages:

- Active showcase.
- Active performance.
- Active track.
- Authoritative playback start time.
- Playback state.
- Performance queue.

Clients retrieve the audio file and synchronize
their playback with the server timeline.

Required behavior:

- All listeners hear the same track.
- Late arrivals join the current track position.
- Reconnecting users recover playback state.
- Playback drift is detected and corrected.
- Users control their own output volume.
- Browser autoplay restrictions are handled.
- Audio continues independently of frame rate.

Initial supported formats:

- MP3
- WAV

Validate actual file type, size, and duration.

Use only authorized or original test audio.

Never download copyrighted commercial songs
for development or testing.


## 10. Virtual Venue Requirements

Build one intimate underground music club.

Visual direction:

- Dark underground atmosphere.
- Minimal low-poly aesthetic.
- Small standing audience area.
- A visible stage.
- Subtle stage lighting.
- Simple avatars.
- Artist identity displayed near the stage.

Required interactions:

- Enter and leave venue.
- See other participants.
- Move within the venue.
- React to the performance.
- View currently performing artist.
- View upcoming artists.
- Access chat.
- Access credit balance.

Avoid high-cost visual effects.

Provide reduced-motion and lightweight modes.

Target usability on ordinary laptops and
smartphones before advanced graphics.


## 11. Showcase and Reservation System

Use shared showcases instead of separate
concerts for every artist.

A showcase may contain multiple performances.

Example:

Friday Underground Session

21:00 — Venue opens
21:05 — Artist A
21:15 — Artist B
21:25 — Artist C
21:35 — Artist D

Performance states:

- Draft
- Pending review
- Scheduled
- Live
- Completed
- Cancelled

Prevent overlapping performance slots.

Reserve credits transactionally.

Refund credits when the platform cancels
a scheduled performance.

Do not guarantee a minimum audience size.


## 12. Database Requirements

Proposed core entities:

- profiles
- artist_profiles
- tracks
- venues
- showcases
- performances
- reservations
- listening_sessions
- credit_transactions
- follows
- reactions
- chat_messages
- reports
- moderation_actions
- analytics_events

Use PostgreSQL migrations.

Enforce foreign keys and unique constraints.

Use Row Level Security where appropriate.

Ensure credit transactions are atomic.

Store timestamps in UTC.

Use server-side authorization for all
privileged operations.

Do not expose private user data publicly.


## 13. Security Requirements

Never expose service-role credentials
or private API keys to the browser.

Never commit secrets to version control.

Maintain an .env.example file.

Implement:

- Authentication.
- Authorization.
- Input validation.
- Rate limiting.
- Secure file uploads.
- Transactional credit operations.
- Replay protection for reward events.
- Basic bot and duplicate-session prevention.
- Report, block, and moderation functionality.

Treat all client input as untrusted.

Do not claim that listening telemetry proves
a human actually heard the music.

Separate verified server activity from
inferred engagement.


## 14. Copyright and AI Music

Only accept music for which the uploader
has appropriate usage rights.

Track ownership and rights declarations.

Provide content categories:

- Human-made
- AI-assisted
- AI-generated

Prevent unauthorized voice impersonation,
unlicensed samples, and infringing uploads.

Provide reporting and removal workflows.

Do not assume that free music or AI-generated
music is automatically copyright-free.

Do not launch a public commercial service
before the required legal review.

Development fixtures must use original,
properly licensed, or public-domain audio.


## 15. Product Analytics

Primary product objective:

Weekly New Artist–Fan Connections.

Measure genuine discovery separately from
credit-incentivized activity.

Track:

- Venue entry.
- Eligible listening minutes.
- Performance attendance.
- Credits earned.
- Credits spent.
- First performance.
- Repeat performance.
- Artist follows.
- Track saves.
- Cross-artist attendance.
- Return visits.
- Listening after reaching the reward cap.

Never reward users for giving positive
ratings or following artists.

Do not manipulate artist popularity metrics.

Collect only necessary user data.


## 16. Internationalization

The product may target both US and
Japanese independent music communities.

Support internationalization from the
initial application architecture.

Initial interface language:

English.

Prepare translation resources for:

- English
- Japanese
- Korean

Avoid hardcoded user-facing text throughout
the application.

Support Unicode artist names and titles.

Display event times in the user's timezone.

Do not assume all users are located
in the United States.


## 17. Development Workflow

Before each major task:

1. Review applicable project documentation.
2. Identify relevant existing code.
3. Define a limited implementation scope.
4. Identify acceptance criteria.
5. Implement the smallest viable solution.
6. Run appropriate tests.
7. Document significant decisions.
8. Report remaining issues.

Do not rebuild working features unnecessarily.

Do not change the product direction without
product owner approval.

Ask before:

- Introducing paid services.
- Performing destructive database changes.
- Deploying publicly.
- Changing economic rules materially.
- Adding payment functionality.
- Introducing major architecture changes.

Make reversible implementation decisions
when requirements are uncertain.


## 18. Code Quality

Prefer simple, readable implementations.

Use descriptive names and clear modules.

Avoid unnecessary abstractions.

Use strict TypeScript.

Keep UI components reasonably small.

Validate external inputs.

Handle loading, empty, error, and
reconnection states.

Write comments where intent is not obvious.

Do not add redundant comments that merely
describe individual lines of code.

Maintain consistent formatting.


## 19. Testing Standards

Every completed development phase must
include relevant verification.

Required test areas:

- User authentication.
- Audio synchronization.
- Late entry and reconnection.
- Showcase reservation.
- Credit issuance.
- Credit spending.
- Duplicate reward prevention.
- Concurrent credit transactions.
- Authorization boundaries.
- File upload validation.
- Mobile browser usability.
- Moderation actions.

Never claim that a test passed unless
it was actually executed successfully.

Report untested functionality explicitly.


## 20. Definition of Done

A feature is complete only when:

- Its acceptance criteria are satisfied.
- The implementation is functional.
- Relevant tests have passed.
- No known critical security issue remains.
- Error states are handled.
- Documentation is updated.
- The change does not break existing features.

A visually convincing mockup is not a
functional implementation.

Do not substitute fake backend behavior
for completed functionality without
clearly labeling it as a prototype.


## 21. Development Reporting

At the end of each milestone, provide:

- Summary of implementation.
- Files created or modified.
- Architecture decisions.
- Commands used.
- Tests executed and results.
- Known limitations.
- Estimated infrastructure implications.
- Instructions to run locally.
- Recommended next milestone.

Maintain ROADMAP.md and DECISIONS.md.

Communicate implementation reports in
Korean when practical.

Keep source code and technical identifiers
in English.


## 22. Final Principle

The objective is not to build the largest
virtual world.

The objective is to prove that emerging
artists can discover one another, earn
performance opportunities, and form
genuine audience relationships.

Build only what is needed to validate
that objective.
