# Lumify backend gap report

## Implementation update

The owner clarified the scope after the baseline review. [API reference and integration examples](api.md) describe the current contract. The review below preserves the original evidence and counts for comparison.

| Phase | Outcome |
| --- | --- |
| 1 | Regular-course discovery, booking restrictions, enrollment locks, cancellation seat reservations, accepted filters and pre-deletion round cancellation implemented. |
| 2 | General corporate application, private reference upload and admin queue implemented. |
| 3 | All-role user directory and selected-round grants and revocations implemented. Paid records retain payment history. |
| 4 | Excluded by owner. Payments and refunds remain manual. |
| 5 | Student counts, recorded-session checks and localized HTTP errors implemented. Password validation and English OTP emails remain unchanged. Course acceptance filtering was explicitly dropped. |
| 6 | Instructor profiles are informational only. No instructor accounts or chat permissions are required. |

The [migration](../prisma/migrations/20261218000000_round_access_corporate/migration.sql) accompanies these changes. [Integration tests](../test/backend-scope.test.ts) exercise the revised workflows. The application locale still comes from the client. Unsupported language preferences fall back to English. Arabic HTTP errors without a dedicated translation use a generic localized message. Existing individual cancellation windows remain in place. An admin confirms any required refunds outside the platform before cancelling an upcoming round.

**Verification after implementation** — 67 tests passed across 15 files on a fresh isolated PostgreSQL instance. The Prisma schema, migrations, TypeScript build, ESLint and formatting checks for changed TypeScript files passed. Test storage was in memory and no real email was sent. The migration has not been applied to a deployment.

## Original review before implementation

Reviewed 18 December 2026 against the workspace copy of [lumify.md](../lumify.md) at backend commit `3c53125`. This review covers the Fastify API, Prisma schema, business rules, email and file handling. The older [checklist](backend-api-gap-checklist.md) covers a narrower scope. UI behavior and production configuration are outside this review.

**Three mandatory workflows are missing entirely.** Users cannot submit corporate applications, admins cannot process them, and admins cannot independently grant or revoke course access. The largest incomplete workflows are online payment and separation of corporate training from regular course discovery. Two capacity rules can also leave more enrolled students than seats.

| SRS priority | Covered | Partial | Missing | Shared scope | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Mandatory | 16 | 8 | 3 | 1 | 28 |
| Desirable | 5 | 3 | 0 | 0 | 8 |
| Optional | 0 | 1 | 0 | 0 | 1 |
| **Total** | **21** | **12** | **3** | **1** | **37** |

Covered means the requested backend behavior is present in code. Partial includes differences in rules and cases where enforcement needs clarification. Missing means no end-to-end backend workflow exists. Shared scope means the SRS does not assign the requirement clearly to the backend. Counts give each SRS row equal weight and do not estimate effort.

## Recommended implementation order

### 1. Correct enrollment and visibility rules

- **Separate corporate training from course discovery.** [Course routes](../src/modules/courses/routes.ts#L26) restrict archives only. [Course queries](../src/modules/courses/service.ts#L155) accept the caller's type or return both types. [Student recommendations](../src/modules/student/service.ts#L192) omit a type check. [Rounds](../src/modules/rounds/routes.ts#L52) and [booking creation](../src/modules/bookings/service.ts#L72) also lack a corporate restriction. Enforce the regular-course filter before pagination for guests and students, including explicit type filters, direct detail requests and recommendations. Keep both types available to admins. Confirm whether corporate rounds may ever be booked directly and how to handle existing enrollments before changing delivery access.
- **Lock capacity after registration.** [Round updates](../src/modules/rounds/service.ts#L261) guard dates but allow capacity changes, including reductions below confirmed enrollment. Apply a consistent registration rule under the existing round lock. Test that a confirmed registration blocks date, schedule, capacity and deletion changes while materials remain editable. [The existing test](../test/rounds.test.ts#L242) allows a capacity edit with a pending booking. Decide which pending, rejected and cancelled records count as registrations.
- **Prevent overbooking during cancellation review.** [Access rules](../src/common/business/bookings.ts#L4) retain access during review. [Approval](../src/modules/bookings/service.ts#L219) counts only confirmed seats, and [cancellation rejection](../src/modules/bookings/service.ts#L306) restores confirmation without checking capacity. In a one-seat round, A requests cancellation, B is approved, then A's cancellation is rejected. Both are confirmed. Reserve the seat through review and use the same counts for availability, rosters and approval. Test both rejection and completion, including concurrent approvals. [Current tests](../test/delivery-cancellation.test.ts#L250) expect the seat to appear empty during review.
- **Update conflicting tests.** [Instructor tests](../test/instructors.test.ts#L411) explicitly expect corporate recommendations for students. The catalog helper defaults to admin credentials. Add separate guest, student and admin cases for lists, filters and direct IDs.

### 2. Complete the missing transaction flows

- **Corporate applications.** Add persistence, submission, admin listing, state filtering and transitions between the agreed states. Capture name, company name, email, country, phone, description and REF file. The [upload schemas](../src/modules/files/schemas.ts#L34) lack a corporate file kind. Validate upload ownership and limit downloads to authorized viewers. Test that an applicant cannot use another user's file or access the admin queue. Confirm REF format, size limits and whether applications reference a specific hidden course.
- **Online checkout.** [Payment submission](../src/modules/bookings/service.ts#L102) requires a completed receipt. Payment-method metadata alone cannot collect funds. Keep manual review and add a provider checkout with verified payment results, amount and currency checks, duplicate-event handling and a policy for a successful payment when the round fills. Test success, failure, repeat notifications and the last seat. Agree on provider, currency, refund handling and whether online success requires admin approval.
- **User administration and access.** Extend the student-only directory to all roles with course history. Define whether a course grant includes all rounds, selected rounds or future rounds, and whether revocation overrides a paid booking. Keep grants auditable and separate from payment status. Test grant, repeat grant and revoke across student pages, join details, sessions, material downloads and community access. Current checks are split across [sessions](../src/modules/sessions/repository.ts#L14), [materials](../src/modules/rounds/service.ts#L463), [student pages](../src/modules/student/service.ts#L100) and [community](../src/modules/communities/service.ts#L53).

### 3. Resolve remaining contract differences

- **Course deletion.** [Deletion](../src/modules/courses/service.ts#L290) rejects any round or community history. The SRS allows deletion before any round starts. Define what happens to future bookings, payments and files before allowing deletion. Test empty future rounds, paid future rounds, a round starting today and a completed round. Preserve financial history.
- **Admin filters.** Define course “acceptance state” separately from archive status. No such field exists on [Course](../prisma/schema.prisma#L204). Map accepted bookings to `CONFIRMED` and pending to both pending statuses consistently across [booking filters](../src/modules/bookings/schemas.ts#L6) and the [round roster](../src/modules/admin-students/routes.ts#L104). Test all four requested states within one round.
- **Passwords and language.** Agree on password strength criteria and whether reset confirmation belongs in the API. Current validation checks length only. Decide whether the backend should localize email, API messages or course content. Device-language selection belongs to the client. If backend localization is required, test Arabic, English and unsupported-language fallback.

## Traceability by SRS row

IDs follow the source document in order. Paths below are relative to [src/modules](../src/modules) unless otherwise indicated. Priority abbreviations are M for mandatory, D for desirable and O for optional.

| ID | Priority | Use case | Status | Backend evidence and remaining work |
| ---: | :---: | --- | --- | --- |
| 1 | M | Login | Covered | `auth/schemas.ts` and `auth/service.ts` validate email, password and credentials and report errors. |
| 2 | M | Register | Covered | `auth/service.ts` stores pending registration details and verifies an email OTP before account creation. |
| 3 | M | Forgot password | Partial | `auth/schemas.ts` and `auth/service.ts` support OTP verification and reset. Only one new password is accepted, with an 8–200 character rule. |
| 4 | M | Localization | Shared scope | [OTP email](../src/infrastructure/resend/mailer.ts#L18) and API messages are English. No locale selection or fallback in the backend. |
| 5 | M | Show profile | Covered | `users/presenter.ts` returns ID, name, email, phone and contact info. |
| 6 | M | Edit profile | Covered | `PATCH /users/me` accepts name, phone and contact info. |
| 7 | M | Change password | Partial | `auth/service.ts` checks the current password. New password strength is limited to the length rule. |
| 8 | M | Add instructor | Covered | `instructors/schemas.ts` supports name, image and Markdown description. Image and description are optional. |
| 9 | M | Update instructor | Covered | `instructors/routes.ts` supports editing all profile fields. |
| 10 | M | Delete instructor | Covered | [Assignment cascades](../prisma/schema.prisma#L193) remove links and preserve courses, including those left without instructors. |
| 11 | M | List instructors | Covered | `instructors/service.ts` supports paginated name search. |
| 12 | M | Add course | Covered | `courses/schemas.ts` and `courses/service.ts` support both types, images, one demo URL, outcomes, skills, prerequisites and multiple instructors. |
| 13 | M | See available courses | Partial | Search covers title, description and skills. Rating, instructor and archive filters exist. Corporate visibility and acceptance filtering remain open. |
| 14 | M | Update course | Covered | `courses/service.ts` updates course fields and related assignments, images and prerequisites. |
| 15 | M | Delete course | Partial | Any existing round blocks deletion, including future rounds. |
| 16 | D | Archive course | Covered | `courses/routes.ts` and `courses/schemas.ts` support archive changes and admin archive queries. |
| 17 | M | Open round | Covered | `rounds/schemas.ts` supports dates, capacity and weekday time ranges. File and link materials use separate calls. |
| 18 | M | Update round | Partial | Dates and schedules lock on any booking. Capacity remains editable. Material changes remain available. |
| 19 | M | Delete round | Covered | `rounds/service.ts` blocks deletion on any booking, including historical records. Confirm the registration definition in item 18. |
| 20 | M | My booked rounds | Covered | `GET /bookings` exposes pending, rejected and cancelled via `bookingState`, and upcoming, in progress and finished via `roundState`. These filters are independent. |
| 21 | M | Add join links | Covered | `sessions/service.ts` permits admin live and WhatsApp links from the UTC start date. The SRS actor column is taken as authoritative here. |
| 22 | M | Book round | Partial | Phone, availability, ongoing rounds and manual receipts are supported. Online payment is missing. |
| 23 | M | Corporate application | Missing | No application model, submission route or REF upload category. |
| 24 | D | Cancel booking | Partial | [Cancellation rules](../src/common/business/bookings.ts#L33) cancel pending bookings immediately and limit confirmed requests to before start or fewer than two sessions while in progress. No money transfer is recorded. Confirm refund policy. |
| 25 | D | List cancellation orders | Covered | `bookings/routes.ts` lists requests and supports completion or rejection. Completion removes booking-based access for that round. See the seat-count issue above. |
| 26 | M | List booking requests | Partial | Round roster includes receipt, time and seats. Approval and rejection exist. Global filters omit accepted and round filters use raw statuses. |
| 27 | M | List corporate bookings | Missing | No admin queue, pending/resolved filter or status update. |
| 28 | D | List students | Partial | `admin-students/service.ts` reports total and confirmed bookings. Separate distinct course and round counts are needed. Test two rounds of one course. |
| 29 | D | List round students | Covered | `GET /admin/rounds/:roundId/students` includes student and booking details with status filtering. |
| 30 | M | Join session | Covered | `GET /rounds/:id/join` supplies instructions and links to authorized users. |
| 31 | D | Create session | Partial | `sessions/schemas.ts` and `sessions/service.ts` accept future dates and optional recordings. Confirm whether post-meeting creation and a recording are mandatory or scheduling must remain available. |
| 32 | D | Delete session | Covered | `sessions/routes.ts` provides admin deletion. |
| 33 | D | Update session | Covered | `sessions/service.ts` updates date, title and recording URL. |
| 34 | M | List round sessions | Covered | `sessions/repository.ts` and `sessions/service.ts` permit admins and eligible students without a round-end cutoff. |
| 35 | O | Community messaging | Partial | `communities/service.ts` supports files and chat across rounds for confirmed students and admins. Instructor profiles have no linked login or assignment-based chat access. |
| 36 | M | List users | Partial | `admin-students/service.ts` lists students and their bookings. Admin accounts are excluded. |
| 37 | M | Grant or revoke course access | Missing | [Prisma models](../prisma/schema.prisma) and [registered routes](../src/app/app.ts#L157) provide no independent course grant or revocation workflow. |

## Additional finding outside the SRS

[Shared profiles](../src/modules/users/routes.ts#L11) require authentication, but the [response](../src/modules/users/presenter.ts#L32) includes another verified user's email, phone and contact information. Confirm intended visibility before exposing these fields to peers. Add a response-field test for ordinary users and admins.

## Verification and limits

Ran `npm test` against a fresh, isolated PostgreSQL instance after applying the repository migrations. **60 tests passed across 14 files.** The test server uses in-memory object storage and skips email delivery. No production data, live email, object storage or payment service was tested. Findings beyond the existing suite come from code inspection. The overbooking sequence is inferred from the state transitions and has no dedicated regression test in this review.
