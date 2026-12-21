# Lumify API reference

The API is served from the application root (for example, `http://localhost:3000`).
The interactive OpenAPI documentation is available at `GET /docs`; its machine-readable
representations are `GET /docs/json` and `GET /docs/yaml`.

## Conventions

- Use `Accept-Language: ar` or `en` for HTTP errors. Regional tags and language weights are supported. English is the fallback. Use the stable `error` code for client logic. Arabic uses a general message for codes without a specific translation.
- Passwords must be 8–200 characters long. OTP emails are in English.

- Resource IDs (`:id`, `:courseId`, `:scheduleId`, and `:materialId`) are decimal strings.
- Protected endpoints use `Authorization: Bearer <access-token>`, obtained from login or
  refresh. `Admin` means an authenticated user with the `ADMIN` role. `Student` means an
  authenticated user with the `STUDENT` role.
- Login and refresh set an HTTP-only `lumify_refresh_token` cookie. Send that cookie to
  `/auth/refresh` and `/auth/logout`.
- Successful delete and password-change operations return `204 No Content` unless noted.
- Validation failures return `400` with `{ "error": "VALIDATION_ERROR", "message": "..." }`.
  Application errors use `{ "error": "ERROR_CODE", "message": "..." }`.

## System and documentation

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | Public | Liveness check; returns `status` and `timestamp`. |
| GET | `/ready` | Public | Database readiness check; returns `200` or `503`. |
| GET | `/docs` | Public | Swagger UI. |
| GET | `/docs/json` | Public | OpenAPI document as JSON. |
| GET | `/docs/yaml` | Public | OpenAPI document as YAML. |

## Authentication

| Method | Path | Access | Body / purpose |
| --- | --- | --- | --- |
| POST | `/auth/register` | Public | Start onboarding with `{ name, email, phone, password }`; returns `202`, `verificationDelivery` (`sent` or `pending`), and the development/notification OTP payload. It does not create a user. Rate-limited by IP and email. |
| POST | `/auth/verify-email` | Public | Verify and create the student with `{ email, code }`, where `code` is six digits. The account is created only after the OTP is valid. |
| POST | `/auth/resend-verification` | Public | Resend verification code for `{ email }`; responds `202` when accepted and `429` when rate-limited. |
| POST | `/auth/login` | Public | Authenticate `{ email, password }`; returns `accessToken` and `user`, and sets refresh cookie. |
| POST | `/auth/refresh` | Refresh cookie | Rotate the refresh session and return a new `accessToken`. |
| POST | `/auth/logout` | Optional refresh cookie | Revoke the current refresh session and clear its cookie. |
| POST | `/auth/forgot-password` | Public | Request reset code for `{ email }`; always responds `202`. |
| POST | `/auth/verify-reset-code` | Public | Verify an unexpired reset code for `{ email, code }`; responds `204` without consuming the code. |
| POST | `/auth/reset-password` | Public | Reset with `{ email, code, newPassword }`. |
| POST | `/auth/change-password` | Authenticated | Change password with `{ currentPassword, newPassword }`; revokes all refresh sessions. |

## User profile

| Method | Path | Access | Body / purpose |
| --- | --- | --- | --- |
| GET | `/public/user/:id` | Authenticated | Get a verified user's shared profile: `id`, `name`, `email`, `phone`, `contactInfo`, and `avatar`. Available to authenticated students and admins; unverified accounts are never returned. |
| GET | `/users/me` | Authenticated | Get the current user profile. |
| PATCH | `/users/me` | Authenticated | Update one or more of `{ name?, phone?, contactInfo?, avatarFileId? }`; `phone`, `contactInfo`, and `avatarFileId` may be `null`. An avatar file must first be uploaded by the current user. |

## Student dashboard

| Method | Path | Access | Body / purpose |
| --- | --- | --- | --- |
| GET | `/student/dashboard` | Student | Return the current student's name, accessible round summaries (with the next future session if any), up to four newest active regular courses without current access, and up to three newest eligible recording summaries. The response excludes join URLs, WhatsApp links, booking/payment data, receipts, and other students' data. |

## Corporate applications

Only `name`, `companyName` and `phone` are required. Omit unused `email`, `country`, `track` (up to 255 characters), `description` and `referenceFileId` fields. Without an attachment, skip the upload steps and submit directly to `POST /corporate-applications`. Missing optional fields return as `null`, including `referenceFile` when absent.

Admin list, detail and status responses include a temporary signed `referenceFile.downloadUrl` when a file exists. Use it directly without an Authorization header. Preview image MIME types and offer downloads for other files. Keep the URL private and refresh the application to renew an expired link.

Applications are general. No course or round ID is needed. Both guests and signed-in users can apply. For an optional attachment, use the existing two-step upload process with `kind: "CORPORATE_REFERENCE"` and the same formats as community attachments, up to 20 MiB. Each file must match the applicant's auth state (uploaded by the same user, or uploaded anonymously for guests) and can be submitted once. Only the uploader (when signed in) and admins may download it.

| Method | Path | Access | Contract |
| --- | --- | --- | --- |
| POST | `/corporate-applications` | Public / Authenticated | Submit the fields below. Returns `201` and `{ application }` with `status: "PENDING"` and `userId` (string or `null` for guests). |
| GET | `/admin/corporate-applications` | Admin | Filter by optional `status=PENDING` or `status=RESOLVED`, `page` and `pageSize`. Returns `{ applications, pagination }`. |
| GET | `/admin/corporate-applications/:id` | Admin | Read the application and reference file metadata. |
| PATCH | `/admin/corporate-applications/:id` | Admin | Send `{"status":"RESOLVED"}` or reopen with `PENDING`. |

```json
{
  "name": "Sara Ali",
  "companyName": "Example",
  "email": "sara@example.com",
  "country": "Egypt",
  "phone": "+201000000000",
  "description": "Training for twelve engineers",
  "track": "Data analytics",
  "referenceFileId": "42"
}
```

## Round access

All routes in this table require an admin token.

| Method | Path | Contract |
| --- | --- | --- |
| GET | `/admin/users` | Paginated `users`, searchable by `q` and filterable by `role=ADMIN` or `role=STUDENT`. |
| GET | `/admin/users/:id` | Returns `{ user }`. |
| GET | `/admin/users/:id/courses` | Returns `{ courses }` with booking history grouped by course. Each round includes `status`, `hasAccess`, `accessOverride`, `accessChangedAt` and `accessChangedById`. |
| POST | `/admin/users/:id/rounds/:roundId/access` | Grant a student access to one round. No body. Returns `200 { access }`. |
| DELETE | `/admin/users/:id/rounds/:roundId/access` | Revoke access, including paid access. No body. Returns `200 { access }`. |

Use `hasAccess` for delivery. An explicit override takes precedence over booking status. With a null override, confirmed and cancellation-requested bookings have access. A grant without an existing booking creates a zero-price `MANUAL_ACCESS` enrollment. A grant against an existing record preserves its payment and receipt history. A grant reserves one seat and returns `409 ROUND_FULL` if no seat remains. Repeating a grant or revocation is safe. Revoking a paid enrollment retains its seat until cancellation is completed. Revoking a manual-only grant releases the seat. If the student later books that round normally, the API reuses the revoked manual enrollment ID, snapshots the current course price, clears the override and starts payment at `PENDING_PAYMENT`. The previous admin and change time remain on record. Revocation cannot invalidate previously issued storage URLs before they expire.

The student directory and details expose `bookedCourseCount` and `bookedRoundCount` for distinct currently accessible courses and rounds, alongside historical enrollment counts. Use either `bookingState` or raw `status` on roster queries.

## Student course pages

Both endpoints require a student token. Access follows the same round-level decision as materials, downloads, sessions and join links. See [round access](#round-access).

| Method | Path | Access | Body / purpose |
| --- | --- | --- | --- |
| GET | `/student/courses` | Student | List card-ready accessible course rounds. Query: `q?` (case-insensitive course-title match), `roundState=UPCOMING\|IN_PROGRESS\|FINISHED`, `recordings=AVAILABLE\|NONE`, `page?` (default `1`), and `pageSize?` (default `20`, max `100`). Results sort in-progress first, then upcoming by nearest start date, then finished by most recent end date. |
| GET | `/student/rounds/:id` | Enrolled student | Return the enrolled course and round page data. A missing round returns `404`; a round without an accessible enrollment returns `403`. |

`GET /student/courses` returns `{ courses, pagination }`. Each course card contains
`courseId`, `title`, `image` (the first course-image file metadata and download URL, or `null`),
`roundId`, `startDate`, `endDate`, calculated `state`, `nextSession` (or `null`), and
`recordingCount`. `AVAILABLE` means one or more sessions have a non-null `recordingUrl`, even if
the session is in the future; `NONE` means no session has one.

On both the dashboard and course cards, `nextSession` is the earliest future start from the active UTC timetable or a previously scheduled session. It is `null` when none remains. Timetable entries use the course title and an opaque string ID such as `weekly:42:2026-12-21` or `occurrence:17`. These IDs identify planned lessons and cannot be used to edit recordings. Existing scheduled sessions retain their own titles and IDs. Timetable entries do not affect `recordingCount`.

`GET /student/rounds/:id` returns `{ course, round, sessions, materials }`. `course` contains
`id`, `title`, and `description`; `round` contains `id`, dates, calculated `state`,
`scheduleMode`, `schedules`, and `occurrences` (the inactive timetable collection is empty);
sessions are chronological and expose only `id`, `title`, `sessionDate`, and
`recordingUrl`. Materials use the existing material shape (`id`, `title`, `kind`, `file`,
`externalUrl`, `createdAt`), including file metadata and its protected download URL. This payload
never includes live-join, WhatsApp, or joining-instruction values. Use `GET /rounds/:id/join`
when the student selects a session to join; its `actions.live.url` and `actions.whatsapp.url` are
the delivery links.

## Payment methods

| Method | Path | Access | Body / purpose |
| --- | --- | --- | --- |
| GET | `/payment-methods` | Public | List configured manual-payment methods. |
| POST | `/payment-methods` | Admin | Create `{ key, value, description }`; keys are uppercase identifiers such as `VODAFONE_CASH`. |
| PATCH | `/payment-methods/:key` | Admin | Update one or both of `{ value?, description? }`. |
| DELETE | `/payment-methods/:key` | Admin | Delete a payment method. |

## Admin students

All endpoints in this section require an administrator. Student-directory rows are account-level
records; course and round rosters are booking-level records, so a student enrolled in more than
one round appears once for each enrollment.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/admin/students` | Paginated student directory. Query: `q?` (name, email, or phone), `page?` (default `1`), and `pageSize?` (default `20`, max `100`). Each row includes safe profile data plus total and confirmed enrollment counts. |
| GET | `/admin/students/:id` | Student profile and complete booking history. IDs that do not identify a student return `STUDENT_NOT_FOUND`. |
| GET | `/admin/courses/:courseId/students` | Paginated enrollment roster for a course. Query: `q?`, exact raw booking `status?`, `page?`, and `pageSize?`. |
| GET | `/admin/rounds/:roundId/students` | Paginated enrollment roster for one round, with the same query options. |

Roster responses use the booking payload, including student contact details, course/round context,
payment evidence metadata, review/cancellation state, and capacity counts. Omitting `status`
includes every enrollment state; use `status=CONFIRMED` for the active class roster.

## Files

| Method | Path | Access | Body / purpose |
| --- | --- | --- | --- |
| POST | `/files/uploads` | Authenticated for receipts, avatars, and community attachments; Admin for course images/materials, instructor images, and certificate templates | Create a signed upload URL. `INSTRUCTOR_IMAGE` permits JPEG, PNG, and WebP up to 2 MiB under `instructor-images/`. `COURSE_IMAGE` permits JPEG, PNG, WebP, MP4, WebM, and MOV, up to 50 MB. `COMMUNITY_ATTACHMENT` permits JPEG, PNG, GIF, WebP, PDF, TXT, DOC/DOCX, XLS/XLSX, and PPT/PPTX, up to 20 MB. |
| POST | `/files/uploads/complete` | Same as upload | Persist a completed upload. Community files use the private `community-attachments/` key prefix. |
| GET | `/files/:id/download` | Public for images of active regular courses, attached profile avatars, and attached instructor images; otherwise authorized | Students can download private course images while they have access to any round of that course. Community attachments are available to their uploader/admin and eligible community members while the message remains visible. |

## Instructor profiles

Instructor profiles are independent of login accounts. Only `name` is required: it is trimmed,
nonempty, and at most 255 characters. Duplicate names are allowed. `imageFileId` and `descriptionMd`
are optional and default to null. Markdown is stored unchanged for frontend rendering.

| Method | Path | Access | Body / purpose |
| --- | --- | --- | --- |
| GET | `/instructors` | Public | Public paginated list of instructor profiles. Case-insensitive name search with `q?`; `page?` defaults to 1, `pageSize?` defaults to 20 (max 100). Return `{ instructors, pagination: { page, pageSize, total } }`, newest first, then descending ID. |
| POST | `/admin/instructors` | Admin | Create `{ name, imageFileId?, descriptionMd? }`; return `201` with `{ instructor }`. |
| GET | `/admin/instructors` | Admin | Case-insensitive name search with `q?`; `page?` defaults to 1, `pageSize?` defaults to 20 (max 100). Return `{ instructors, pagination: { page, pageSize, total } }`, newest first, then descending ID. |
| GET | `/admin/instructors/:id` | Admin | Return `{ instructor }`, or `404 INSTRUCTOR_NOT_FOUND`. |
| PATCH | `/admin/instructors/:id` | Admin | Update supplied fields; omission preserves values, null clears image or biography. Empty updates return `400`. |
| DELETE | `/admin/instructors/:id` | Admin | Atomically delete profile and course assignments; return `204`, or `404`. Courses remain valid. |

Every profile contains string `id`, `name`, nullable `descriptionMd`, nullable `image` using the
standard file object, `createdAt`, and `updatedAt`. Image assignment requires a completed
`INSTRUCTOR_IMAGE` upload owned by the current administrator, with a supported MIME type, the
`instructor-images/` prefix, and a positive size no greater than 2 MiB. Attached images allow
anonymous download. Replacing/clearing an image or deleting a profile detaches it without deleting
the file or stored object; detached images follow existing authenticated file-access rules.

## Courses

Admin course responses include temporary signed `images[].downloadUrl` links for corporate training. Load them directly without an API token and refresh the course when they expire.

| Method | Path | Access | Body / purpose |
| --- | --- | --- | --- |
| GET | `/courses` | Public for regular courses. Corporate and archived queries require admin | List published courses by default. Query: `q?`, `page?` (default `1`), `pageSize?` (default `20`, max `100`), `type=COURSE\|CORPORATE_TRAINING`, `instructorId?`, `minRating?` (1–5), `sort=rating_desc\|rating_asc`, and `archived=true\|false\|null`. `true` returns archived courses (admin only); `false` or omitted returns published courses (public); the literal query value `null` returns all courses (admin only). Course results include approved-review `averageRating` (or `null`) and `reviewCount`. |
| GET | `/courses/:id` | Public for active regular courses. Admin for corporate or archived | Get course details, including approved-review rating summary. |
| POST | `/courses` | Admin | Create a course. Required: `{ title, price }`; optional: `type`, `instructorIds`, `description`, `outcomes`, `skills`, `prerequisiteSkills`, `prerequisiteCourseIds`, `demoVideoUrl`, `imageFileIds`. `prerequisiteCourseIds` is an array of course IDs and replaces the full prerequisite set when supplied to `PATCH /courses/:id`. |
| PATCH | `/courses/:id` | Admin | Update one or more create fields, plus `archived`. |
| DELETE | `/courses/:id` | Admin | Cancel all rounds first. Started rounds or community history block deletion. Courses with cancelled bookings are permanently hidden to preserve financial records. |

Course responses include `type` (`COURSE` by default for existing and new courses) and full
`instructors` profiles sorted by ascending instructor ID. Only admins can discover corporate training. Existing enrollments retain delivery access. Students cannot book a corporate round directly. Creation without `instructorIds` produces `instructors: []`.
PATCH omission preserves assignments; an array replaces all assignments and `[]` clears them.
Duplicate or missing instructor IDs return `400`; validation and writes are atomic with course
changes. Deleting the last instructor leaves an empty assignment list. Catalogue type and instructor
filters combine with search, rating, and archive filters before pagination.

The same `type` and `instructors` fields appear on `/student/courses` entries, inside `course` on
`/student/rounds/:id`, on dashboard `myRounds` and `recommendedCourses` entries, and inside
`recentRecordings[].round.course`.

## Rounds and timetables

All timetable and capacity edits lock once any booking exists, including pending requests. Materials remain editable. Admins can cancel an upcoming round with `POST /admin/rounds/:id/cancel` and `{"reason":"Venue unavailable","refundsCompleted":true}`. Review payments and complete refunds manually first. The confirmation is required for confirmed, cancellation-requested and pending-review bookings. The operation cancels bookings, clears access and prevents new bookings. Cancelled rounds appear with `availability: "CANCELLED"` in the admin list with `includeUnavailable=true`.

Rounds have a `scheduleMode`: `WEEKLY` (the default for existing and newly created legacy-style rounds) or `CUSTOM`. Weekly times are UTC: `weekday` is one of `SATURDAY`, `SUNDAY`, `MONDAY`, `TUESDAY`, `WEDNESDAY`, `THURSDAY`, or `FRIDAY`, and `startTime`/`endTime` use `HH:MM`. When `endTime` is earlier than `startTime`, the lesson ends on the following UTC day; responses return `endsNextDay`. Custom `startAt` and `endAt` values must be UTC ISO timestamps ending in `Z`; their start must be within the round's dates, although an overnight end can extend beyond its final date. Both timetable kinds reject overlaps but allow back-to-back entries. A round response always contains `scheduleMode`, `schedules`, and `occurrences`; the inactive collection is empty. Timetable entries never create or modify delivery sessions or recordings.

| Method | Path | Access | Body / purpose |
| --- | --- | --- | --- |
| GET | `/courses/:courseId/rounds` | Public for active regular courses. Admin for corporate or archived | List upcoming and ongoing rounds with available seats through the end date, inclusive (UTC calendar dates). Each round includes `confirmedBooked`, `emptySeats`, and `availability` (`AVAILABLE` or `FULL`). Admins may use `includeUnavailable=true` to list every round. |
| GET | `/rounds/:id` | Public for active regular courses. Admin for corporate or archived | Get a round and its active timetable, capacity counts, and availability. |
| POST | `/courses/:courseId/rounds` | Admin | Create a weekly round with `{ startDate, endDate, capacity, scheduleMode?: "WEEKLY", schedules? }`, or a custom round with `{ startDate, endDate, capacity, scheduleMode: "CUSTOM", occurrences? }`. |
| PATCH | `/rounds/:id` | Admin | Update one or more of `{ startDate, endDate, capacity }`. Dates and capacity lock after the first booking. |
| DELETE | `/rounds/:id` | Admin | Delete a round with no bookings. |
| PATCH | `/rounds/:id/schedule-mode` | Admin | Atomically replace the timetable: `{ scheduleMode: "WEEKLY", schedules: [...] }` or `{ scheduleMode: "CUSTOM", occurrences: [...] }`. Replaces and discards both previous collections, and is blocked after bookings. |
| POST | `/rounds/:id/schedules` | Admin | Add `{ weekday, startTime, endTime }` to a `WEEKLY` round; blocked after bookings. |
| PATCH | `/rounds/:id/schedules/:scheduleId` | Admin | Update `{ weekday?, startTime?, endTime? }` on a `WEEKLY` round; blocked after bookings. |
| DELETE | `/rounds/:id/schedules/:scheduleId` | Admin | Delete a weekly entry; blocked after bookings. |
| POST | `/rounds/:id/occurrences` | Admin | Add `{ startAt, endAt }` to a `CUSTOM` round. |
| PATCH | `/rounds/:id/occurrences/:occurrenceId` | Admin | Update `{ startAt?, endAt? }` on a `CUSTOM` round. |
| DELETE | `/rounds/:id/occurrences/:occurrenceId` | Admin | Delete a custom occurrence. |

## Course communities

Students with access to at least one round can use the course community. Admins may access all communities. Instructor profiles are display-only. Responses exclude email addresses.

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/communities` | Eligible student or admin | List accessible courses, `readOnly` archive state, latest visible-message preview, and `unreadCount` (messages from other members not yet read by the current user). |
| GET | `/communities/:courseId/messages?before=&limit=` | Eligible student or admin | Newest-first history; `limit` defaults to 50 (max 100), and `nextBefore` is the ID for the next page. |
| POST | `/communities/:courseId/read` | Eligible student or admin | Mark received messages through `{ messageId? }` as read. Omit `messageId` to mark every currently visible message in the community as read. Returns `{ courseId, messageId, readCount, unreadCount }`. |

Connect Socket.IO with `{ auth: { token: accessToken } }`. The server authenticates the socket
once during the connection handshake, then joins every eligible course community automatically;
wait for `community:ready` with `{ courseIds, error }` before treating the socket as ready. Current
course membership is still re-checked for every community action and delivery. Client events are
`community:sendMessage` with `{ courseId, content?, attachmentIds? }`, `community:deleteMessage`
with `{ messageId }`, and `community:read` with `{ courseId, messageId? }`. A socket remains
authenticated until it disconnects, even if its handshake access token later expires. A new
connection must provide a valid access token. Text is trimmed and limited to 5,000 characters; each
message can have at most ten uploaded community attachments. Server events are `community:messageCreated` (a complete public message),
`community:messageDeleted` (`{ id, courseId }`), and `community:read`
(`{ courseId, userId, messageId, unreadCount }`). Acknowledgement failures use `{ error, message }`.
Authors can delete their own messages; admins can delete any message. Deleted rows remain for
audit but disappear from history, and their attachments are no longer downloadable by other
students. Archived communities are fully read-only: both sending and deleting messages return
`COMMUNITY_READ_ONLY`.

## Round materials and course delivery

| Method | Path | Access | Body / purpose |
| --- | --- | --- | --- |
| GET | `/rounds/:id/materials` | Admin or student with round access | List protected materials. |
| POST | `/rounds/:id/materials` | Admin | Add `{ kind: "FILE", title, fileId }` or `{ kind: "LINK", title, externalUrl }`. |
| PATCH | `/rounds/:id/materials/:materialId` | Admin | Update `title`; changing source requires `kind` plus `fileId` (`FILE`) or `externalUrl` (`LINK`). |
| DELETE | `/rounds/:id/materials/:materialId` | Admin | Delete a material. |
| PATCH | `/admin/rounds/:id/join` | Admin | Set `{ liveJoinUrl?, whatsappUrl?, joiningInstructions? }`; live/WhatsApp URLs cannot be added before the round starts. Fields may be `null` to clear them. |
| GET | `/rounds/:id/join` | Admin or student with round access | Get protected joining instructions and live/WhatsApp actions. |

## Sessions

| Method | Path | Access | Body / purpose |
| --- | --- | --- | --- |
| GET | `/rounds/:id/sessions` | Admin or student with round access | List protected recorded sessions for a round. |
| GET | `/admin/sessions` | Admin | List sessions across rounds; optional query `roundId`. |
| POST | `/rounds/:id/sessions` | Admin | Create `{ title, sessionDate, recordingUrl }`. Creation and edits require a recording URL and an offset-aware ISO date that is no later than now. |
| PATCH | `/sessions/:id` | Admin | Update one or more of `{ title, sessionDate, recordingUrl }`. |
| DELETE | `/sessions/:id` | Admin | Delete a recorded session. |

## Bookings and cancellations

| Method | Path | Access | Body / purpose |
| --- | --- | --- | --- |
| POST | `/rounds/:id/bookings` | Student | Book an upcoming or ongoing available round through its end date, inclusive (UTC calendar dates). Finished rounds return `409 ROUND_FINISHED`. The student's profile must have a phone number. |
| POST | `/bookings/:id/payment` | Student owner | Submit or resubmit manual-payment evidence: `{ paymentMethodKey, receiptFileId, transactionReference? }`. Set `transactionReference` to `null` or omit it to clear it. The receipt must be the student's completed `PAYMENT_RECEIPT` upload. Booking owner/admin payloads include it. |
| GET | `/bookings` | Student | List the current student's bookings. Optional query: `bookingState=PENDING\|ACCEPTED\|REJECTED\|CANCELLED` and `roundState=UPCOMING\|IN_PROGRESS\|FINISHED`. |
| GET | `/admin/bookings` | Admin | List bookings for review. Optional `roundId` and `bookingState=PENDING\|ACCEPTED\|REJECTED\|CANCELLED`. |
| POST | `/admin/bookings/:id/approve` | Admin | Approve a pending payment review. Optional body `{ adminNote? }`. |
| POST | `/admin/bookings/:id/reject` | Admin | Reject a pending payment review. Optional body `{ adminNote? }`. |
| POST | `/bookings/:id/cancellation` | Student owner | Cancel a pending booking immediately, or request cancellation of a confirmed booking that is upcoming or has fewer than two sessions in progress: `{ reason }`. |
| GET | `/admin/cancellations` | Admin | List cancellation requests awaiting external refund. |
| POST | `/admin/bookings/:id/cancellation/complete` | Admin | Resolve a cancellation request. Body `{ decision?: COMPLETE\|REJECT, adminNote? }`; `COMPLETE` is the default and marks an externally refunded booking `CANCELLED`, while `REJECT` restores it to `CONFIRMED`. |

Booking retains phone, archive, duplicate-booking, and reserved-seat capacity checks. The `confirmedBooked` field counts reserved seats, including manual grants and cancellation requests. Pending requests alone do not consume seats. Prices remain snapshots of the price at booking, with no late-entry
prorating. Manual review can still approve a pending payment after the round ends, subject to the
existing review and capacity policy. Approval grants the usual course and historical material access.

## Booking states

The API response field `status` uses internal values such as `PENDING_PAYMENT`,
`PENDING_REVIEW`, `PAYMENT_REJECTED`, `CONFIRMED`, `CANCELLATION_REQUESTED`, and
`CANCELLED`. The list-filter field `bookingState` groups the first two as `PENDING` and
`PAYMENT_REJECTED` as `REJECTED`. `CONFIRMED` maps to `ACCEPTED`. Manual grants without a payment booking use `MANUAL_ACCESS`.

## Course reviews

Students with access to at least one round may submit one review per course. A review has `{ rating, comment }`, where rating is an integer from 1 through 5. New
and revised reviews are `PENDING`; only `APPROVED` reviews are public and count toward course
ratings.

| Method | Path | Access | Body / purpose |
| --- | --- | --- | --- |
| GET | `/courses/:courseId/reviews` | Public for active regular courses. Admin for corporate or archived | Paginate approved reviews with `page?` and `pageSize?`. |
| GET | `/courses/:courseId/reviews/me` | Student | Get the student's own review, including moderation status and note. |
| POST | `/courses/:courseId/reviews` | Eligible student | Submit `{ rating, comment }` for moderation. |
| PATCH | `/courses/:courseId/reviews/me` | Eligible student | Revise `{ rating, comment }`; resubmits the review as pending and clears prior moderation data. |
| GET | `/admin/reviews` | Admin | Paginate reviews for moderation. Optional `courseId`, `status=PENDING\|APPROVED\|REJECTED`, `page`, and `pageSize`. |
| POST | `/admin/reviews/:id/approve` | Admin | Approve a pending review. Optional `{ adminNote? }`. |
| POST | `/admin/reviews/:id/reject` | Admin | Reject a pending review. Optional `{ adminNote? }`. |
