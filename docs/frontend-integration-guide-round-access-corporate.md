# Lumify frontend integration guide

Use this file for the student app, public catalogue and admin portal. It includes the changes accompanying migration `20261218000000_round_access_corporate`, the affected workflows and the current HTTP and Socket.IO contracts. Confirm the target environment has the migration before enabling the new screens.

| Task                        | Go to                                                                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Update the shared client    | [Authentication and localization](#language-and-passwords) · [Shared types](#shared-types)                                                                                                  |
| Migrate existing screens    | [Existing endpoint checklist](#existing-endpoint-checklist) · [Bookings and seats](#bookings-rosters-and-seats)                                                                             |
| Build new screens           | [New endpoints](#new-endpoints) · [Applications](#submit-a-general-application) · [User access](#admin-directory-and-round-access) · [Round cancellation](#cancel-an-entire-upcoming-round) |
| Integrate learning features | [Student delivery](#student-delivery-and-recordings) · [Chat](#course-communities) · [Certificates](#certificates)                                                                          |
| Look up a request           | [HTTP reference](#http-reference) · [File types and limits](#files) · [Instructor profiles](#instructor-profiles) · [Courses](#courses)                                                     |
| Test the release            | [Release checks](#release-checks)                                                                                                                                                           |

## Start with the shared client

| Screen or decision                                 | Use this value                                              |
| -------------------------------------------------- | ----------------------------------------------------------- |
| Show learning content                              | `booking.hasAccess` or membership in `GET /student/courses` |
| Show payment history and available payment actions | Raw `booking.status`                                        |
| Filter accepted requests                           | `bookingState=ACCEPTED`                                     |
| Show remaining capacity                            | Server-provided `emptySeats` and `availability`             |
| Display the next lesson                            | Nullable `nextSession` with an opaque string ID             |
| Open corporate training                            | General application form for guests and signed-in users     |

Paths are relative to the API origin. Send `Authorization: Bearer <access-token>` on protected API calls. Use JSON for request bodies and skip JSON parsing on `204`. Keep database IDs as decimal strings. Paginated lists below use `page` starting at 1, `pageSize` defaulting to 20 with a maximum of 100, and `pagination: { page, pageSize, total }`.

If you generate API types, refresh them from `GET /docs/json`. Check the new `CorporateApplication` and `RoundAccess` schemas, the student counts and the expanded booking and availability enums. Keep separate types for response states and query filters.

### Language and passwords

Send the app locale in `Accept-Language` for localized HTTP errors. For example, `ar-EG, en;q=0.8` selects Arabic. HTTP errors support Arabic and English with English fallback. OTP emails remain in English. Read `Content-Language` for the selected HTTP language. Branch on `error` in responses such as `{"error":"ROUND_FULL","message":"لا توجد مقاعد متاحة."}`. Some Arabic messages are generic. Keep field-level validation in the client.

Passwords must be 8–200 characters long. Registration and password changes keep their existing request bodies. For `POST /auth/reset-password`, send `email`, `code` and `newPassword`. Keep the six-digit OTP as a string to preserve leading zeros.

## New endpoints

| Method and path                                  | Access    | Success                             |
| ------------------------------------------------ | --------- | ----------------------------------- |
| `POST /corporate-applications`                   | Public / Signed in | `201 { application }`               |
| `GET /admin/corporate-applications`              | Admin     | `200 { applications, pagination }`  |
| `GET /admin/corporate-applications/:id`          | Admin     | `200 { application }`               |
| `PATCH /admin/corporate-applications/:id`        | Admin     | `200 { application }`               |
| `GET /admin/users`                               | Admin     | `200 { users, pagination }`         |
| `GET /admin/users/:id`                           | Admin     | `200 { user }`                      |
| `GET /admin/users/:id/courses`                   | Admin     | `200 { courses }` grouped by course |
| `POST /admin/users/:id/rounds/:roundId/access`   | Admin     | `200 { access }` after grant        |
| `DELETE /admin/users/:id/rounds/:roundId/access` | Admin     | `200 { access }` after revocation   |
| `POST /admin/rounds/:id/cancel`                  | Admin     | `200 { round }`                     |

## Catalogue and corporate applications

### Separate discovery from enrolled content

Guests and students see active `COURSE` entries in `GET /courses`. Corporate prerequisites are omitted and dashboard recommendations exclude corporate, archived, deleted and already accessible courses. Remove the corporate filter from public search. A signed-in admin can see both types, filter by `type=CORPORATE_TRAINING` and use `archived=true` for archived only or literal `archived=null` for both. There is no course acceptance filter. Scope catalogue caches by role and omit stale bearer tokens on guest requests.

For corporate or archived courses, `GET /courses/:id`, `GET /courses/:courseId/rounds`, `GET /rounds/:id` and `GET /courses/:courseId/reviews` require admin access. Cancelled round details also require an admin token. Handle guest `401` and student `403` on old links. For existing students, keep accessible corporate cards and open `GET /student/rounds/:id` from My Courses. Use the round ID. Direct `POST /rounds/:id/bookings` for corporate or cancelled rounds can return `409 ROUND_UNAVAILABLE`.

### Submit a general application

Only `name`, `companyName` and `phone` are required. Omit unused `email`, `country`, `track` (up to 255 characters), `description` and `referenceFileId` fields. Without an attachment, skip the upload steps and submit directly to `POST /corporate-applications`. Missing optional fields return as `null`, including `referenceFile` when absent.

Admin list, detail and status responses include a temporary signed `referenceFile.downloadUrl` when a file exists. Use it directly without an Authorization header. Preview image MIME types and offer downloads for other files. Keep the URL private and refresh the application to renew an expired link.

Open to both guests and signed-in users. There is no course or round selector. Allow one optional nonempty reference file up to 20 MiB. Accept JPEG, PNG, GIF, WebP, PDF, TXT, DOC/DOCX, XLS/XLSX or PPT/PPTX using the [allowed MIME types](#files). The original filename must be 1–255 characters after trimming. Use the same auth state (guest or signed-in bearer token) for the upload and the submission.

1. `POST /files/uploads` with the metadata below. The `201` body contains `storageKey`, `uploadUrl`, `expiresInSeconds` and `maxSizeBytes`.
2. `PUT` the raw file bytes to `uploadUrl` using the exact MIME type as `Content-Type`. Omit the API bearer token and multipart wrapper. Check the upload succeeded.
3. `POST /files/uploads/complete` with the same three fields plus the returned `storageKey`. Read `file.id` from the `201 { file }` response.
4. `POST /corporate-applications` with that ID as `referenceFileId`. Disable duplicate submits. Show the returned application ID and pending state on success.

```json
{
  "kind": "CORPORATE_REFERENCE",
  "originalName": "brief.pdf",
  "mimeType": "application/pdf"
}
```

The submission accepts exactly these seven required fields. Trim text and reject blank values. Name, company, valid email and country allow up to 255 characters each, phone up to 50 and description up to 10,000. Send a 1–18 digit file ID.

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

The API returns `201 { application }` with the submitted fields, `id`, `userId`, `status: "PENDING"`, `createdAt`, `updatedAt` and `referenceFile`. Its metadata includes `id`, `originalName`, `mimeType`, `sizeBytes` (string or null) and `downloadUrl`. Only the uploader and admins can download the reference. Fetch `GET /files/:id/download` with authorization and follow the redirect. Avoid persisting the signed destination.

| Error                                                                         | Recovery                                                                                        |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `400 UPLOAD_NOT_FOUND`, `INVALID_FILE_TYPE`, `FILE_TOO_LARGE` or `EMPTY_FILE` | Check the upload, size and MIME type, then restart with a valid file.                           |
| `400 INVALID_REFERENCE_FILE`                                                  | Use a completed corporate reference owned by the applicant.                                     |
| `409 REFERENCE_ALREADY_USED`                                                  | The file was submitted already. Check for a previous success before starting a new application. |

### Admin inbox

| Request                                                               | Result                                                                                                                                               |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /admin/corporate-applications?status=PENDING&page=1&pageSize=20` | `{ applications, pagination }`, newest IDs first. Omit status for all or use `RESOLVED`.                                                             |
| `GET /admin/corporate-applications/:id`                               | `{ application }` with reference metadata. Handle `404 APPLICATION_NOT_FOUND` by refreshing the queue.                                               |
| `PATCH /admin/corporate-applications/:id`                             | Send `{"status":"RESOLVED"}` to close or `{"status":"PENDING"}` to reopen. Replace the detail with the returned `application` and refresh both tabs. |

Resolution only changes the application status. Grant round access separately if needed.

## Admin directory and round access

1. Search `GET /admin/users?q=sara&role=STUDENT&page=1` by name, email or phone. Omit `role` for all accounts or use `ADMIN`. The response contains `users` and `pagination`. Fetch `GET /admin/users/:id` for `{ user }`. Show access controls only for students.
2. Load `GET /admin/users/:id/courses` for `{ courses: [{ id, title, rounds }] }`. Each round has the fields shown under `access` below. History only includes existing records. To grant a new round, select a course and load `GET /courses/:courseId/rounds?includeUnavailable=true` as admin. Exclude cancelled rounds.
3. Grant with `POST /admin/users/:id/rounds/:roundId/access` or revoke with `DELETE /admin/users/:id/rounds/:roundId/access` with no body. Both return `200`. Each action affects only the selected round. Repeating the current decision is safe.

A successful revocation can leave a paid booking confirmed.

```json
{
  "access": {
    "roundId": "17",
    "status": "CONFIRMED",
    "hasAccess": false,
    "accessOverride": false,
    "accessChangedById": "3",
    "accessChangedAt": "2026-12-18T10:00:00.000Z"
  }
}
```

Use `hasAccess` as the current decision. A boolean `accessOverride` takes precedence. With `null`, only `CONFIRMED` and `CANCELLATION_REQUESTED` provide access. The admin ID and timestamp can be null or reflect an earlier decision. Regular booking responses expose `hasAccess`. Use admin history for audit fields.

| Situation                                         | Access and capacity                                                                                                                                                                              |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Grant without a booking                           | Creates a zero-price `MANUAL_ACCESS` record and reserves one seat. Hide payment and student cancellation actions for this status.                                                                |
| Grant on existing record                          | Preserves status, price and receipt. An existing reserved seat is counted once.                                                                                                                  |
| Revoke confirmed or cancellation-requested access | Blocks delivery and retains the seat and payment history. No refund occurs.                                                                                                                      |
| Revoke manual-only access                         | Releases the seat. A later eligible regular booking reuses the ID, snapshots the current price, clears the override and starts at `PENDING_PAYMENT`. Replace cached data even if the ID matches. |

On `409 ROUND_FULL`, refresh seats and leave the access control unchanged. On `404 STUDENT_NOT_FOUND`, `ROUND_NOT_FOUND` or `ENROLLMENT_NOT_FOUND`, reload the selection. After success refresh user history, student counts, bookings, rosters and round availability.

`GET /admin/students` and `GET /admin/students/:id` add `bookedCourseCount` and `bookedRoundCount` to student objects. Two accessible rounds of one course count as one course and two rounds. Keep `enrollmentCount` for all records and `confirmedEnrollmentCount` for raw confirmations.

## Bookings, rosters and seats

| Raw response `status`               | Response `bookingState`  | Allowed as a `bookingState` query |
| ----------------------------------- | ------------------------ | --------------------------------- |
| `PENDING_PAYMENT`, `PENDING_REVIEW` | `PENDING`                | Yes                               |
| `CONFIRMED`                         | `ACCEPTED`               | Yes                               |
| `PAYMENT_REJECTED`                  | `REJECTED`               | Yes                               |
| `CANCELLED`                         | `CANCELLED`              | Yes                               |
| `CANCELLATION_REQUESTED`            | `CANCELLATION_REQUESTED` | No                                |
| `MANUAL_ACCESS`                     | `MANUAL_ACCESS`          | No                                |

- Student `GET /bookings?bookingState=ACCEPTED&roundState=UPCOMING` and admin `GET /admin/bookings?roundId=17&bookingState=PENDING` return `{ bookings }`. Filters are optional. Omit the state to include all statuses.
- `GET /admin/courses/:courseId/students` and `GET /admin/rounds/:roundId/students` return `{ bookings, pagination }`. Use `q` and either raw `status=MANUAL_ACCESS` or grouped `bookingState=ACCEPTED`. Sending both returns `400 VALIDATION_ERROR`. A course roster can repeat a student across rounds.
- `confirmedBooked` counts reserved seats including active grants and requests under cancellation review. Pending payments alone reserve nothing. Use the server counts even when viewing a filtered roster. Approval and grants can race for the last seat, so handle `409 ROUND_FULL` on either action.

After `POST /admin/bookings/:id/approve`, read the returned `booking.hasAccess`. An existing grant already holds a seat. Approval preserves any explicit override, so a revoked grant can leave a newly confirmed student without access.

Payments and refunds remain manual. `POST /bookings/:id/cancellation` with `{ reason }` cancels pending bookings immediately. Confirmed students can request cancellation before the start or while in progress with fewer than two sessions. Keep their seat reserved during review. Admins load `GET /admin/cancellations` and send `POST /admin/bookings/:id/cancellation/complete` with an explicit `decision` and optional `adminNote`. `REJECT` restores confirmation. `COMPLETE` (the default) follows external refund processing, clears the override and releases the seat.

## Round editor and course deletion

Any booking, including pending, historical or manual records, locks dates, capacity, timetable mode, weekly schedules, custom occurrences and round deletion. An empty seat count cannot tell you whether edits are allowed. On `409 ROUND_HAS_BOOKINGS`, refresh the editor and disable those controls. Materials remain editable on non-cancelled rounds.

### Cancel an entire upcoming round

1. Load all bookings for the round. Review receipts and finish any external refunds. Require explicit admin confirmation for `CONFIRMED`, `CANCELLATION_REQUESTED` or `PENDING_REVIEW` records. Never preselect the refund checkbox.
2. Send `POST /admin/rounds/:id/cancel` with a trimmed reason of 1–2,000 characters. The flag may be omitted when no records require confirmation.

   ```json
   {
     "reason": "Venue unavailable",
     "refundsCompleted": true
   }
   ```

3. On `409 REFUNDS_REQUIRED`, reload bookings and review payments again. On `409 ROUND_STARTED`, stop. Cancellation requires a start date after today in UTC. An already cancelled round can return `404 ROUND_NOT_FOUND` on retry.
4. On `200 { round }`, refresh availability, rosters, cancellations and access. Bookings become cancelled and delivery ends. The admin list with `includeUnavailable=true` retains the round with `cancelledAt`, `cancellationReason` and `availability: "CANCELLED"`. Otherwise those cancellation fields are nullable. Disable booking even if `emptySeats` is positive. Keep `CANCELLED` separate from date-based `roundState`.

### Delete or archive a course

Call `DELETE /courses/:id` after cancelling all remaining rounds. On `204`, remove the course from catalogue, prerequisite picker and community caches. Stale course, published review and community requests can return `404 COURSE_NOT_FOUND`. Courses with booking history are permanently hidden to preserve records. `409 COURSE_HAS_ROUNDS` means uncancelled rounds remain. Started rounds must be retained. For started rounds or `409 COURSE_HAS_COMMUNITY_HISTORY`, offer `PATCH /courses/:id` with `{"archived":true}`.

## Student delivery and recordings

### Next lesson

`GET /student/dashboard` and `GET /student/courses` select the earliest future start from the active UTC timetable and any legacy scheduled sessions. Render no next lesson when the field is null. Convert the instant for display.

```json
{
  "nextSession": {
    "id": "weekly:42:2026-12-21",
    "title": "Data Analysis",
    "sessionDate": "2026-12-21T14:00:00.000Z"
  }
}
```

Weekly and custom entries such as `occurrence:17` use the course title. Legacy sessions keep their own title and ID. Never parse these IDs as numbers or use a timetable ID for recording edits. Planned entries do not increment `recordingCount`. Use `GET /rounds/:id/join` with the **round ID** for live and WhatsApp actions.

Preserve the server order of dashboard `myRounds`. The earliest next lesson comes first, followed by rounds without a next lesson. Ties use round start date and then round ID. On My Courses, `recordings=AVAILABLE` can still include a legacy future session with a recording URL.

### Admin recording form

Schedule future lessons through the timetable before enrollment. For a completed lesson, send `POST /rounds/:id/sessions` with all three fields.

```json
{
  "title": "Lesson 1",
  "sessionDate": "2026-12-17T14:00:00+02:00",
  "recordingUrl": "https://example.com/recordings/lesson-1"
}
```

Use a trimmed title of 1–255 characters, an ISO date-time with offset no later than now, and a valid URL up to 2,000 characters. `PATCH /sessions/:id` accepts a nonempty subset and validates the resulting record. Repair legacy future dates or missing URLs in the same edit. Handle `400 VALIDATION_ERROR`, `SESSION_IN_FUTURE` and `RECORDING_REQUIRED`. Get editable IDs from `GET /admin/sessions?roundId=17`.

### Refresh protected content

| Request                                                                       | What to handle when eligibility changes                                       |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `GET /student/rounds/:id`, `GET /rounds/:id/join`, `GET /rounds/:id/sessions` | `403 COURSE_ACCESS_FORBIDDEN` after losing round access                       |
| `GET /rounds/:id/materials` and `GET /files/:id/download`                     | `403 MATERIAL_ACCESS_FORBIDDEN` and `403 FILE_ACCESS_FORBIDDEN`, respectively |
| `POST /courses/:courseId/reviews` and `PATCH /courses/:courseId/reviews/me`   | `403 REVIEW_NOT_ELIGIBLE` after losing access to the last round               |
| Course community                                                              | `403 COMMUNITY_ACCESS_FORBIDDEN` after losing access to the last round        |

After whole-round cancellation, join, session list and material list requests can return `404 ROUND_NOT_FOUND` even while admins see the round in history. Close stale delivery views and disable `PATCH /admin/rounds/:id/join` and `POST /rounds/:id/sessions` for cancelled rounds.

- Revalidate the dashboard, My Courses and open round on focus or after a booking change. Round access covers the student page, sessions, join details, materials and protected material files. On access denial, clear cached content and links. Existing signed storage URLs can work until expiry.
- Access to any round of the course enables private course images, review submission or revision and course chat, including eligible attachments on visible messages. Active regular course images remain public. Losing one round can leave course access through another. Automatic certificate issuance still requires a finished round and a confirmed booking without revocation.
- The server joins connected sockets after a grant or qualifying approval. Treat `community:ready` as an initial snapshot. Refresh `GET /communities` without forcing a reconnect. Delivery stops after the last eligible round is lost. Clear stale threads when access disappears. Archived chat is read-only. Instructors are display profiles with no separate chat role.

## Existing endpoint checklist

These routes existed before this release. Each row describes a change to a request, response or server decision, including changes inherited from shared booking and authorization logic. The language header and localized HTTP errors described [above](#language-and-passwords) apply across the API, even on routes with no other changes.

### Uploads and downloads

| Existing endpoint                | Frontend migration                                                                                                                                                                                                           |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /files/uploads`            | Add `CORPORATE_REFERENCE` to the authenticated file picker. Use the 20 MiB limit.                                                                                                                                            |
| `POST /files/uploads/complete`   | Accept the same new kind and the returned `corporate-references/` key. Submit the resulting file ID.                                                                                                                         |
| `GET /files/:id/download`        | Use authenticated downloads for private images, references, materials and chat files. Corporate images lose public visibility. Recheck round access for materials and course access for images and visible chat attachments. |

### Course catalogue and reviews

| Existing endpoint                     | Frontend migration                                                                                                                                      |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /courses`                        | Guest and student pages contain only regular courses. Send admin credentials to include corporate training. Omit deleted courses even in admin results. |
| `GET /courses/:id`                    | Corporate details require admin access. Non-admin detail and list responses omit corporate IDs from `prerequisiteCourseIds`.                            |
| `POST /courses`                       | Remove deleted IDs from prerequisite selections. A stale ID can cause `400 INVALID_PREREQUISITE`.                                                       |
| `PATCH /courses/:id`                  | Apply the same prerequisite check. A permanently hidden course returns `404 COURSE_NOT_FOUND`.                                                          |
| `DELETE /courses/:id`                 | Previously any round blocked deletion. Cancel remaining rounds first. Retained community history still blocks deletion.                                 |
| `GET /courses/:courseId/reviews`      | Corporate published reviews now require an admin token. Skip this public query on enrolled corporate pages.                                             |
| `GET /courses/:courseId/reviews/me`   | A deleted course returns `404 COURSE_NOT_FOUND`. Clear the cached personal review.                                                                      |
| `POST /courses/:courseId/reviews`     | Enable submission with access to any course round, including a manual grant.                                                                            |
| `PATCH /courses/:courseId/reviews/me` | Recheck the same eligibility before resubmission. Handle `403 REVIEW_NOT_ELIGIBLE` after revocation.                                                    |

### Round, schedule and material editors

Full round responses now include nullable `cancelledAt` and `cancellationReason`. Extend `availability` from `AVAILABLE | FULL` to `AVAILABLE | FULL | CANCELLED`. Booking summaries use a separate nested round shape. For the locked operations below, handle `409 ROUND_HAS_BOOKINGS` even when the round has no reserved seats.

| Existing endpoint                              | Frontend migration                                                                                                                      |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /courses/:courseId/rounds`                | Corporate lists require admin access. Default lists exclude cancelled and full rounds. Use admin `includeUnavailable=true` for history. |
| `GET /rounds/:id`                              | Corporate and cancelled rounds require admin access. Use the new availability and reserved-seat counts.                                 |
| `POST /courses/:courseId/rounds`               | Read the expanded round response. A deleted parent course is unavailable.                                                               |
| `PATCH /rounds/:id`                            | Capacity now locks alongside dates after any booking.                                                                                   |
| `DELETE /rounds/:id`                           | The no-bookings rule remains. A cancelled round now returns `404 ROUND_NOT_FOUND`.                                                      |
| `PATCH /rounds/:id/schedule-mode`              | Lock timetable replacement after the first booking.                                                                                     |
| `POST /rounds/:id/schedules`                   | Lock adding weekly entries after the first booking.                                                                                     |
| `PATCH /rounds/:id/schedules/:scheduleId`      | Lock weekly edits after the first booking.                                                                                              |
| `DELETE /rounds/:id/schedules/:scheduleId`     | Lock weekly removal after the first booking.                                                                                            |
| `POST /rounds/:id/occurrences`                 | Lock adding custom lessons after the first booking.                                                                                     |
| `PATCH /rounds/:id/occurrences/:occurrenceId`  | Lock custom lesson edits after the first booking.                                                                                       |
| `DELETE /rounds/:id/occurrences/:occurrenceId` | Lock custom lesson removal after the first booking.                                                                                     |
| `GET /rounds/:id/materials`                    | Apply effective round access. A cancelled round returns `404 ROUND_NOT_FOUND`.                                                          |
| `POST /rounds/:id/materials`                   | Keep enabled after bookings. A cancelled round returns `404 ROUND_NOT_FOUND`.                                                           |
| `PATCH /rounds/:id/materials/:materialId`      | Disable after round cancellation. A stale update returns `404 MATERIAL_NOT_FOUND`.                                                      |
| `DELETE /rounds/:id/materials/:materialId`     | Disable after round cancellation. A stale delete returns `404 MATERIAL_NOT_FOUND`.                                                      |

### Booking actions and admin rosters

Update **every** booking parser, including mutation responses, student history and roster rows. The following excerpts show the same confirmed booking before and after an admin revokes delivery under the new API.

```json
{
  "previousApi": { "status": "CONFIRMED", "bookingState": "CONFIRMED" },
  "updatedApiAfterRevocation": {
    "status": "CONFIRMED",
    "bookingState": "ACCEPTED",
    "hasAccess": false
  }
}
```

The two outer keys are comparison labels. The wire response still uses `booking` or `bookings`. Support `MANUAL_ACCESS` in both response enums. Nested `round.confirmedBooked` and `round.emptySeats` use reserved seats. See the [filter mapping](#bookings-rosters-and-seats) before updating query types.

| Existing endpoint                                | Frontend migration                                                                                                              |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `GET /bookings`                                  | Add `bookingState=ACCEPTED`. Keep the independent `roundState` filter. Render manual access and paid revocations.               |
| `GET /admin/bookings`                            | Add optional `roundId` and `bookingState=ACCEPTED`. Combine both to scope accepted requests to one round.                       |
| `POST /rounds/:id/bookings`                      | Handle `409 ROUND_UNAVAILABLE` and reserved-seat capacity. A revoked manual record may return with the same ID and a new price. |
| `POST /bookings/:id/payment`                     | Read updated seat counts and `hasAccess` from the returned booking. A pending review can have a separate grant.                 |
| `POST /admin/bookings/:id/approve`               | Handle reserved-seat conflicts. Approval preserves overrides and joins eligible connected sockets.                              |
| `POST /admin/bookings/:id/reject`                | A rejected payment can retain manually granted access. Use the returned decision.                                               |
| `POST /bookings/:id/cancellation`                | Keep the seat during review. Immediate cancellation clears any grant.                                                           |
| `GET /admin/cancellations`                       | Pending cancellation rows still count toward occupied seats. Read `hasAccess` separately.                                       |
| `POST /admin/bookings/:id/cancellation/complete` | Completion clears overrides and frees the seat. Rejection restores confirmation without taking a second seat.                   |
| `GET /admin/students`                            | Show `bookedCourseCount` and `bookedRoundCount` per student alongside historical counts.                                        |
| `GET /admin/students/:id`                        | Read both new counts under `student` and the changed booking fields in `bookings[]`.                                            |
| `GET /admin/courses/:courseId/students`          | Add grouped `bookingState` or raw `status=MANUAL_ACCESS`. Keep rows keyed by enrollment.                                        |
| `GET /admin/rounds/:roundId/students`            | Apply the same mutually exclusive filters. Use `hasAccess` to identify who can attend.                                          |

### Student pages, session management and community

| Existing endpoint                     | Frontend migration                                                                                                                            |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /student/dashboard`              | `myRounds` and `recentRecordings` follow access. `recommendedCourses` excludes corporate training. `nextSession` can come from the timetable. |
| `GET /student/courses`                | Include grants and remove revoked rounds. Accept weekly and custom string IDs in `nextSession`.                                               |
| `GET /student/rounds/:id`             | Use the student route for accessible corporate content. Clear stale round data on access loss.                                                |
| `PATCH /admin/rounds/:id/join`        | Disable join settings for cancelled rounds.                                                                                                   |
| `GET /rounds/:id/join`                | Check current round access. A cancelled round returns `404 ROUND_NOT_FOUND`.                                                                  |
| `GET /rounds/:id/sessions`            | Apply the same access and cancellation handling to recordings.                                                                                |
| `POST /rounds/:id/sessions`           | Replace optional or null recording URLs with a required URL. Reject future dates and disable creation for cancelled rounds.                   |
| `PATCH /sessions/:id`                 | Validate the full resulting recording even on title-only edits. Fix missing URLs and future dates together.                                   |
| `GET /communities`                    | Refresh after access changes. Include courses with at least one accessible round. Deleted courses disappear from the admin inbox.             |
| `GET /communities/:courseId/messages` | Allow current grants and eligible cancellation requests. Close history after loss of the last round.                                          |
| `POST /communities/:courseId/read`    | Apply the same access check to read receipts. Stop retrying on `403 COMMUNITY_ACCESS_FORBIDDEN`.                                              |

Socket.IO applies the same eligibility checks to `community:sendMessage`, `community:deleteMessage`, `community:read` and event delivery. Their payloads stay the same.

**Certificate screens.** The internal issuance job now skips revoked confirmations. A manual grant alone does not qualify. Continue reading issued certificates from `GET /certificates`. Its response contract is unchanged.

## Release checks

- [ ] Reset using a leading-zero OTP, verify the 8–200 character password limit and check Arabic errors plus English fallback.
- [ ] Compare guest, student and admin search results. Open an accessible corporate round from My Courses.
- [ ] Upload a private reference, submit once, check duplicate rejection, resolve and reopen as admin.
- [ ] Grant one of two rounds, verify only that round opens, then revoke it and check chat and files. Repeat with a paid booking and confirm its seat stays reserved.
- [ ] Request cancellation in a full round. Verify approval of another student fails until completion. Check rejection keeps the original seat.
- [ ] Confirm a pending booking locks timetable edits. Exercise refund confirmation, whole-round cancellation and course deletion on disposable data.
- [ ] Render weekly, custom and null next lessons. Reject a future recording and verify a completed recording appears separately.

## Shared types

These TypeScript definitions cover the fields used to make UI decisions. `BookingSummary` is a subset of the full booking response.

```ts
export type CourseType = 'COURSE' | 'CORPORATE_TRAINING';

export interface PublicFile {
  id: string;
  originalName: string;
  mimeType: string | null;
  sizeBytes: string | null;
  downloadUrl: string;
}

export interface Instructor {
  id: string;
  name: string;
  descriptionMd: string | null;
  image: PublicFile | null;
  createdAt: string; // ISO-8601 date-time
  updatedAt: string; // ISO-8601 date-time
}

export interface Pagination {
  page: number;
  pageSize: number;
  total: number;
}

export type BookingStatus =
  | 'PENDING_PAYMENT'
  | 'PENDING_REVIEW'
  | 'PAYMENT_REJECTED'
  | 'CONFIRMED'
  | 'CANCELLATION_REQUESTED'
  | 'CANCELLED'
  | 'MANUAL_ACCESS';
export type BookingFilter = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
export type BookingState = BookingFilter | 'CANCELLATION_REQUESTED' | 'MANUAL_ACCESS';
export type RoundState = 'UPCOMING' | 'IN_PROGRESS' | 'FINISHED';
export type Availability = 'AVAILABLE' | 'FULL' | 'CANCELLED';
export type NextSession = { id: string; title: string; sessionDate: string } | null;

export interface BookingSummary {
  id: string;
  status: BookingStatus;
  bookingState: BookingState;
  hasAccess: boolean;
  price: string;
  receipt: PublicFile | null;
  round: {
    id: string;
    state: RoundState;
    capacity: number;
    confirmedBooked: number;
    emptySeats: number;
  };
}

export interface RoundAccess {
  roundId: string;
  status: BookingStatus;
  hasAccess: boolean;
  accessOverride: boolean | null;
  accessChangedAt: string | null;
  accessChangedById: string | null;
}

export interface CorporateApplication {
  id: string;
  userId: string | null;
  name: string;
  companyName: string;
  email: string | null;
  country: string | null;
  track: string | null;
  phone: string;
  description: string | null;
  referenceFileId: string | null;
  referenceFile: PublicFile | null;
  status: 'PENDING' | 'RESOLVED';
  createdAt: string;
  updatedAt: string;
}
```

## HTTP reference

Use the API origin directly, for example `http://localhost:3000` in local development. The [new endpoint table](#new-endpoints) and workflows above cover the ten additions. The following sections include existing request bodies, filters, permissions and related calls. A trailing `?` marks an optional field.

Login and refresh set the HTTP-only `lumify_refresh_token` cookie. Enable credentials on browser login, refresh and logout requests. Send the access token as a bearer token on protected HTTP calls. After changing a password, clear the local session and prompt for login. Successful deletes normally return `204`. Access revocation returns JSON.

### System and documentation

| Method | Path         | Access | Purpose                                           |
| ------ | ------------ | ------ | ------------------------------------------------- |
| GET    | `/health`    | Public | Liveness check. Returns `status` and `timestamp`. |
| GET    | `/ready`     | Public | Database readiness check. Returns `200` or `503`. |
| GET    | `/docs`      | Public | Swagger UI.                                       |
| GET    | `/docs/json` | Public | OpenAPI document as JSON.                         |
| GET    | `/docs/yaml` | Public | OpenAPI document as YAML.                         |

### Authentication

| Method | Path                        | Access                  | Body / purpose                                                                                                                                                                                                                |
| ------ | --------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/auth/register`            | Public                  | Start onboarding with `{ name, email, phone, password }`. Returns `202`, `verificationDelivery` (`sent` or `pending`), and the development/notification OTP payload. It does not create a user. Rate-limited by IP and email. |
| POST   | `/auth/verify-email`        | Public                  | Verify and create the student with `{ email, code }`, where `code` is six digits. The account is created only after the OTP is valid.                                                                                         |
| POST   | `/auth/resend-verification` | Public                  | Resend verification code for `{ email }`. Responds `202` when accepted and `429` when rate-limited.                                                                                                                           |
| POST   | `/auth/login`               | Public                  | Authenticate `{ email, password }`. Returns `accessToken` and `user`, and sets refresh cookie.                                                                                                                                |
| POST   | `/auth/refresh`             | Refresh cookie          | Rotate the refresh session and return a new `accessToken`.                                                                                                                                                                    |
| POST   | `/auth/logout`              | Optional refresh cookie | Revoke the current refresh session and clear its cookie.                                                                                                                                                                      |
| POST   | `/auth/forgot-password`     | Public                  | Request reset code for `{ email }`. Returns `202` for both known and unknown emails.                                                                                                                                          |
| POST   | `/auth/verify-reset-code`   | Public                  | Verify an unexpired reset code for `{ email, code }`. Responds `204` without consuming the code.                                                                                                                              |
| POST   | `/auth/reset-password`      | Public                  | Reset with `{ email, code, newPassword }`.                                                                                                                                                                   |
| POST   | `/auth/change-password`     | Authenticated           | Change password with `{ currentPassword, newPassword }`. Revokes all refresh sessions.                                                                                                                                        |

### User profile

| Method | Path               | Access        | Body / purpose                                                                                                                                                                               |
| ------ | ------------------ | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/public/user/:id` | Authenticated | Get a verified user's shared profile: `id`, `name`, `email`, `phone`, `contactInfo`, and `avatar`. Available to authenticated students and admins. Unverified accounts are never returned.   |
| GET    | `/users/me`        | Authenticated | Get the current user profile.                                                                                                                                                                |
| PATCH  | `/users/me`        | Authenticated | Update one or more of `{ name?, phone?, contactInfo?, avatarFileId? }`. `phone`, `contactInfo`, and `avatarFileId` may be `null`. An avatar file must first be uploaded by the current user. |

### Student dashboard

| Method | Path                 | Access  | Body / purpose                                                                                                                                                                                                                                                                                                                        |
| ------ | -------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/student/dashboard` | Student | Return the current student's name, accessible round summaries (with the next future session if any), up to four newest active regular courses without current access, and up to three newest eligible recording summaries. The response excludes join URLs, WhatsApp links, booking/payment data, receipts, and other students' data. |

### Student course pages

Both endpoints require a student token. Access follows the same round-level decision as materials, downloads, sessions and join links.

| Method | Path                  | Access           | Body / purpose                                                                                                                                                                                                                                                                                                                                         |
| ------ | --------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/student/courses`    | Student          | List card-ready accessible course rounds. Query: `q?` (case-insensitive course-title match), `roundState=UPCOMING\|IN_PROGRESS\|FINISHED`, `recordings=AVAILABLE\|NONE`, `page?` (default `1`), and `pageSize?` (default `20`, max `100`). Results sort in-progress first, then upcoming by nearest start date, then finished by most recent end date. |
| GET    | `/student/rounds/:id` | Enrolled student | Return the enrolled course and round page data. A missing round returns `404`. A round without an accessible enrollment returns `403`.                                                                                                                                                                                                                 |

`GET /student/courses` returns `{ courses, pagination }`. Each course card contains
`courseId`, `title`, `image` (the first course-image file metadata and download URL, or `null`),
`roundId`, `startDate`, `endDate`, calculated `state`, `nextSession` (or `null`), and
`recordingCount`. `AVAILABLE` means one or more sessions have a non-null `recordingUrl`, even if
the session is in the future. `NONE` means no session has one.

On both the dashboard and course cards, `nextSession` is the earliest future start from the active UTC timetable or a previously scheduled session. It is `null` when none remains. Timetable entries use the course title and an opaque string ID such as `weekly:42:2026-12-21` or `occurrence:17`. These IDs identify planned lessons and cannot be used to edit recordings. Existing scheduled sessions retain their own titles and IDs. Timetable entries do not affect `recordingCount`.

`GET /student/rounds/:id` returns `{ course, round, sessions, materials }`. `course` contains
`id`, `title`, and `description`. `round` contains `id`, dates, calculated `state`,
`scheduleMode`, `schedules`, and `occurrences` (the inactive timetable collection is empty);
sessions are chronological and expose only `id`, `title`, `sessionDate`, and
`recordingUrl`. Materials use the existing material shape (`id`, `title`, `kind`, `file`,
`externalUrl`, `createdAt`), including file metadata and its protected download URL. This payload
never includes live-join, WhatsApp, or joining-instruction values. Use `GET /rounds/:id/join`
when the student selects a session to join. Its `join.actions.live.url` and `join.actions.whatsapp.url` are
the delivery links. Hide each action when its value is null.

### Payment methods

| Method | Path                    | Access | Body / purpose                                                                                |
| ------ | ----------------------- | ------ | --------------------------------------------------------------------------------------------- |
| GET    | `/payment-methods`      | Public | List configured manual-payment methods.                                                       |
| POST   | `/payment-methods`      | Admin  | Create `{ key, value, description }`. Keys are uppercase identifiers such as `VODAFONE_CASH`. |
| PATCH  | `/payment-methods/:key` | Admin  | Update one or both of `{ value?, description? }`.                                             |
| DELETE | `/payment-methods/:key` | Admin  | Delete a payment method.                                                                      |

### Admin students

All endpoints in this section require an administrator. Student-directory rows are account-level
records. Course and round rosters are booking-level records, so a student enrolled in more than
one round appears once for each enrollment.

| Method | Path                                | Purpose                                                                                                                                                                                                             |
| ------ | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/admin/students`                   | Paginated student directory. Query: `q?` (name, email, or phone), `page?` (default `1`), and `pageSize?` (default `20`, max `100`). Each row includes safe profile data plus total and confirmed enrollment counts. |
| GET    | `/admin/students/:id`               | Student profile and complete booking history. IDs that do not identify a student return `STUDENT_NOT_FOUND`.                                                                                                        |
| GET    | `/admin/courses/:courseId/students` | Paginated enrollment roster for a course. Query: `q?`, either `status?` or `bookingState?`, `page?`, and `pageSize?`.                                                                                               |
| GET    | `/admin/rounds/:roundId/students`   | Paginated enrollment roster for one round, with the same query options.                                                                                                                                             |

Roster responses use the booking payload, including student contact details, course/round context,
payment evidence metadata, review/cancellation state, and capacity counts. Omit both filters to list every enrollment. Use `hasAccess` for attendance.

### Files

Use the [signed upload sequence](#submit-a-general-application) for all file kinds. Replace the kind and metadata and attach the completed `file.id` to the appropriate resource.

| Request                                                                            | Result                                                                                                                                                               |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /files/uploads` with `{ kind, originalName, mimeType }`                      | `201 { storageKey, uploadUrl, expiresInSeconds, maxSizeBytes }`                                                                                                      |
| `PUT` to the signed URL with raw bytes                                             | Wait for a successful storage response before completion.                                                                                                            |
| `POST /files/uploads/complete` with `{ kind, originalName, mimeType, storageKey }` | `201 { file }`                                                                                                                                                       |
| `GET /files/:id/download`                                                          | Redirect to temporary storage after authorization. For protected images, fetch with the bearer token, display a blob URL and release it when the component unmounts. |

| Kind                                          | Uploader  | Maximum | Accepted MIME types                                                      |
| --------------------------------------------- | --------- | ------- | ------------------------------------------------------------------------ |
| `CORPORATE_REFERENCE`                         | Public / Signed in | 20 MiB  | Shared list below                                                        |
| `COMMUNITY_ATTACHMENT`                        | Signed in          | 20 MiB  | Shared list below                                                        |
| `PROFILE_AVATAR`                              | Signed in | 2 MiB   | `image/jpeg`, `image/png`, `image/gif`                                   |
| `PAYMENT_RECEIPT`                             | Signed in | 10 MiB  | Valid MIME type                                                          |
| `INSTRUCTOR_IMAGE`                            | Admin     | 2 MiB   | `image/jpeg`, `image/png`, `image/webp`                                  |
| `COURSE_IMAGE`                                | Admin     | 50 MiB  | Instructor image types plus `video/mp4`, `video/webm`, `video/quicktime` |
| `ROUND_MATERIAL`                              | Admin     | 100 MiB | Valid MIME type                                                          |
| `CERTIFICATE_TEMPLATE`                        | Admin     | 20 MiB  | `application/pdf`                                                        |

Use this allowlist for corporate references and community attachments.

```ts
export const attachmentTypes = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'application/pdf',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
] as const;
```

Attached avatars, instructor images and active regular course images are public. Corporate references stay private to the uploader and admins. Students need current course access for private course images and visible community attachments. Material downloads follow round access.

### Instructor profiles

Instructor profiles are independent of login accounts. Only `name` is required: it is trimmed,
nonempty, and at most 255 characters. Duplicate names are allowed. `imageFileId` and `descriptionMd`
are optional and default to null. Markdown is stored unchanged for frontend rendering.

| Method | Path                     | Access | Body / purpose                                                                                                                                                                                          |
| ------ | ------------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/admin/instructors`     | Admin  | Create `{ name, imageFileId?, descriptionMd? }`. Returns `201` with `{ instructor }`.                                                                                                                   |
| GET    | `/admin/instructors`     | Admin  | Case-insensitive name search with `q?`. `page?` defaults to 1, `pageSize?` defaults to 20 (max 100). Return `{ instructors, pagination: { page, pageSize, total } }`, newest first, then descending ID. |
| GET    | `/admin/instructors/:id` | Admin  | Return `{ instructor }`, or `404 INSTRUCTOR_NOT_FOUND`.                                                                                                                                                 |
| PATCH  | `/admin/instructors/:id` | Admin  | Update supplied fields. Omission preserves values, null clears image or biography. Empty updates return `400`.                                                                                          |
| DELETE | `/admin/instructors/:id` | Admin  | Atomically delete profile and course assignments. Returns `204`, or `404`. Courses remain valid.                                                                                                        |

Every profile contains string `id`, `name`, nullable `descriptionMd`, nullable `image` using the
standard file object, `createdAt`, and `updatedAt`. Image assignment requires a completed
`INSTRUCTOR_IMAGE` upload owned by the current administrator, with a supported MIME type, the
`instructor-images/` prefix, and a positive size no greater than 2 MiB. Attached images allow
anonymous download. Replacing/clearing an image or deleting a profile detaches it without deleting
the file or stored object. Detached images follow existing authenticated file-access rules.

Render `descriptionMd` with a sanitized Markdown renderer. To attach a photo, complete an `INSTRUCTOR_IMAGE` upload and send its ID as `imageFileId`. Handle `400 INVALID_INSTRUCTOR_IMAGE` by checking ownership, type and size.

### Courses

| Method | Path           | Access                                                                   | Body / purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------ | -------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/courses`     | Public for regular courses. Corporate and archived queries require admin | List published courses by default. Query: `q?`, `page?` (default `1`), `pageSize?` (default `20`, max `100`), `type=COURSE\|CORPORATE_TRAINING`, `instructorId?`, `minRating?` (1–5), `sort=rating_desc\|rating_asc`, and `archived=true\|false\|null`. `true` returns archived courses (admin only). `false` or omitted returns published courses (public). The literal query value `null` returns all courses (admin only). Course results include approved-review `averageRating` (or `null`) and `reviewCount`. |
| GET    | `/courses/:id` | Public for active regular courses. Admin for corporate or archived       | Get course details, including approved-review rating summary.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| POST   | `/courses`     | Admin                                                                    | Create a course. Required: `{ title, price }`. Optional: `type`, `instructorIds`, `description`, `outcomes`, `skills`, `prerequisiteSkills`, `prerequisiteCourseIds`, `demoVideoUrl`, `imageFileIds`. `prerequisiteCourseIds` is an array of course IDs and replaces the full prerequisite set when supplied to `PATCH /courses/:id`.                                                                                                                                                                               |
| PATCH  | `/courses/:id` | Admin                                                                    | Update one or more create fields, plus `archived`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| DELETE | `/courses/:id` | Admin                                                                    | Cancel all rounds first. Started rounds or community history block deletion. Courses with cancelled bookings are permanently hidden to preserve financial records.                                                                                                                                                                                                                                                                                                                                                  |

Course responses include `type` (`COURSE` by default for existing and new courses) and full
`instructors` profiles sorted by ascending instructor ID. Only admins can discover corporate training. Existing enrollments retain delivery access. Students cannot book a corporate round directly. Creation without `instructorIds` produces `instructors: []`.
PATCH omission preserves assignments. An array replaces all assignments and `[]` clears them.
Duplicate or missing instructor IDs return `400`. Validation and writes are atomic with course
changes. Deleting the last instructor leaves an empty assignment list. Catalogue type and instructor
filters combine with search, rating, and archive filters before pagination.

The same `type` and `instructors` fields appear on `/student/courses` entries, inside `course` on
`/student/rounds/:id`, on dashboard `myRounds` and `recommendedCourses` entries, and inside
`recentRecordings[].round.course`.

For example, `PATCH /courses/12` with `{"instructorIds":["7","9"]}` replaces all assignments. Handle `400 DUPLICATE_INSTRUCTOR` or `400 INVALID_INSTRUCTOR` before retrying.

### Rounds and timetables

Rounds have a `scheduleMode`: `WEEKLY` (the default for existing and newly created legacy-style rounds) or `CUSTOM`. Weekly times are UTC: `weekday` is one of `SATURDAY`, `SUNDAY`, `MONDAY`, `TUESDAY`, `WEDNESDAY`, `THURSDAY`, or `FRIDAY`, and `startTime`/`endTime` use `HH:MM`. When `endTime` is earlier than `startTime`, the lesson ends on the following UTC day. Responses return `endsNextDay`. Custom `startAt` and `endAt` values must be UTC ISO timestamps ending in `Z`. Their start must be within the round's dates, although an overnight end can extend beyond its final date. Both timetable kinds reject overlaps but allow back-to-back entries. A round response always contains `scheduleMode`, `schedules`, and `occurrences`. The inactive collection is empty. Timetable entries never create or modify delivery sessions or recordings.

| Method | Path                                    | Access                                                                        | Body / purpose                                                                                                                                                                                                                                                                          |
| ------ | --------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/courses/:courseId/rounds`             | Public for active regular courses. Admin for corporate or archived            | List upcoming and ongoing rounds with available seats through the end date, inclusive (UTC calendar dates). Each round includes `confirmedBooked`, `emptySeats`, and `availability` (`AVAILABLE`, `FULL` or `CANCELLED`). Admins may use `includeUnavailable=true` to list every round. |
| GET    | `/rounds/:id`                           | Public for active regular courses. Admin for corporate, archived or cancelled | Get a round and its active timetable, capacity counts, and availability.                                                                                                                                                                                                                |
| POST   | `/courses/:courseId/rounds`             | Admin                                                                         | Create a weekly round with `{ startDate, endDate, capacity, scheduleMode?: "WEEKLY", schedules? }`, or a custom round with `{ startDate, endDate, capacity, scheduleMode: "CUSTOM", occurrences? }`.                                                                                    |
| PATCH  | `/rounds/:id`                           | Admin                                                                         | Update one or more of `{ startDate, endDate, capacity }`. Dates and capacity lock after the first booking.                                                                                                                                                                              |
| DELETE | `/rounds/:id`                           | Admin                                                                         | Delete a round with no bookings.                                                                                                                                                                                                                                                        |
| PATCH  | `/rounds/:id/schedule-mode`             | Admin                                                                         | Atomically replace the timetable: `{ scheduleMode: "WEEKLY", schedules: [...] }` or `{ scheduleMode: "CUSTOM", occurrences: [...] }`. Replaces and discards both previous collections, and is blocked after bookings.                                                                   |
| POST   | `/rounds/:id/schedules`                 | Admin                                                                         | Add `{ weekday, startTime, endTime }` to a `WEEKLY` round. Blocked after bookings.                                                                                                                                                                                                      |
| PATCH  | `/rounds/:id/schedules/:scheduleId`     | Admin                                                                         | Update `{ weekday?, startTime?, endTime? }` on a `WEEKLY` round. Blocked after bookings.                                                                                                                                                                                                |
| DELETE | `/rounds/:id/schedules/:scheduleId`     | Admin                                                                         | Delete a weekly entry. Blocked after bookings.                                                                                                                                                                                                                                          |
| POST   | `/rounds/:id/occurrences`               | Admin                                                                         | Add `{ startAt, endAt }` to a `CUSTOM` round.                                                                                                                                                                                                                                           |
| PATCH  | `/rounds/:id/occurrences/:occurrenceId` | Admin                                                                         | Update `{ startAt?, endAt? }` on a `CUSTOM` round.                                                                                                                                                                                                                                      |
| DELETE | `/rounds/:id/occurrences/:occurrenceId` | Admin                                                                         | Delete a custom occurrence.                                                                                                                                                                                                                                                             |

### Course communities

Students with access to at least one round can use the course community. Admins may access all communities. Instructor profiles are display-only. Responses exclude email addresses.

| Method | Path                              | Access                    | Purpose                                                                                                                                                                                                |
| ------ | --------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/communities`                    | Eligible student or admin | List accessible courses, `readOnly` archive state, latest visible-message preview, and `unreadCount` (messages from other members not yet read by the current user).                                   |
| GET    | `/communities/:courseId/messages` | Eligible student or admin | Newest-first history. `limit` defaults to 50 (max 100), and `nextBefore` is the ID for the next page.                                                                                                  |
| POST   | `/communities/:courseId/read`     | Eligible student or admin | Mark received messages through `{ messageId? }` as read. Omit `messageId` to mark every currently visible message in the community as read. Returns `{ courseId, messageId, readCount, unreadCount }`. |

For history, send the previous `nextBefore` as `before`. Stop at null. Upsert live and historical rows by message ID. On reconnect, refresh the inbox and open history to recover missed changes.

The inbox returns `{ communities: CommunitySummary[] }`. History returns `{ messages: CommunityMessage[], nextBefore: string | null }`.

```ts
type ChatFile = {
  id: string;
  originalName: string;
  mimeType: string | null;
  sizeBytes: string | null;
  // Absolute API URL. It requires Authorization and redirects to a short-lived storage URL.
  downloadUrl: string;
};

type ChatSender = {
  id: string;
  name: string;
  avatar: ChatFile | null;
};

type CommunityMessage = {
  id: string;
  courseId: string;
  content: string | null;
  createdAt: string; // ISO-8601 UTC timestamp
  sender: ChatSender;
  attachments: ChatFile[];
};

type CommunitySummary = {
  course: {
    id: string;
    title: string;
    description: string | null;
    archived: boolean;
  };
  readOnly: boolean;
  unreadCount: number;
  latestMessage: CommunityMessage | null;
};

type ChatError = {
  error: string;
  message: string;
};
```

`content` is `null` when a message contains attachments only. A message always has either
non-empty text or at least one attachment.

#### Socket.IO connection

Connect to the API origin with `io(apiOrigin, { auth: { token: accessToken } })`. Wait for `community:ready`. Supply a fresh token on reconnect. Keep the socket open after a grant or payment approval. Use the [access refresh rules](#refresh-protected-content) when a student's eligibility changes. A message accepts up to ten completed `COMMUNITY_ATTACHMENT` file IDs. Authors may delete their own messages and admins may delete any message.

Every mutation uses a Socket.IO acknowledgement callback. A success has `ok: true`. Failures have
`error` and `message` and do **not** include `ok: false`.

```ts
type ChatAck<T extends object> = ({ ok: true } & T) | ChatError;
```

| Event                     | Payload                                  | Success acknowledgement                                             |
| ------------------------- | ---------------------------------------- | ------------------------------------------------------------------- |
| `community:sendMessage`   | `{ courseId, content?, attachmentIds? }` | `{ ok: true, message: CommunityMessage }`                           |
| `community:deleteMessage` | `{ messageId }`                          | `{ ok: true, message: { id, courseId } }`                           |
| `community:read`          | `{ courseId, messageId? }`               | `{ ok: true, courseId, userId, messageId, unreadCount, readCount }` |

```ts
function emitWithAck<T extends object>(event: string, payload: object): Promise<ChatAck<T>> {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}

const result = await emitWithAck<{ message: CommunityMessage }>('community:sendMessage', {
  courseId: '12',
  content: 'Hello everyone',
});

if ('error' in result) {
  // Show result.message. Use result.error for a typed UI action.
} else {
  // Merge result.message by ID. The same message also arrives as messageCreated.
}
```

`content` is trimmed by the server and has a 5,000-character maximum. Send either non-whitespace
text or one/more attachment IDs. Do not add a message twice: merge the acknowledgement result and
the `community:messageCreated` event by `message.id`.

#### Incoming events

The server emits room events to every eligible connected member, including the member who performed
the action.

| Event                      | Payload                                                                                | Client action                                                                                                                                    |
| -------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `community:ready`          | `{ courseIds: string[], error: string \| null }`                                       | Record available real-time courses. If `error` is non-null, REST may still be usable. Retry/reconnect according to app policy.                   |
| `community:messageCreated` | `CommunityMessage`                                                                     | Upsert the message, update its community preview, and increase unread only when it is from another user and the conversation is not marked read. |
| `community:messageDeleted` | `{ id: string, courseId: string }`                                                     | Remove the message if loaded and refresh/update the community preview if needed.                                                                 |
| `community:read`           | `{ courseId: string, userId: string, messageId: string \| null, unreadCount: number }` | Apply unread state only when `userId` is the current user. Other users' read markers can be ignored unless the product later displays them.      |

```ts
socket.on('connect_error', (error) => {
  const authError = error.data as ChatError | undefined;
  // Invalid/missing handshake tokens use authError.error === 'UNAUTHENTICATED'.
});

socket.on('community:messageCreated', (message: CommunityMessage) => {
  // upsert by message.id
});

socket.on('community:messageDeleted', ({ id, courseId }) => {
  // remove id from loaded history for courseId
});
```

REST errors use the same JSON shape as socket acknowledgement failures:

```json
{
  "error": "COMMUNITY_ACCESS_FORBIDDEN",
  "message": "You need access to a round of this course to use its community."
}
```

| Error code                                                                | Typical client response                                                                          |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `UNAUTHENTICATED`                                                         | Refresh/login and reconnect with a new token.                                                    |
| `COMMUNITY_ACCESS_FORBIDDEN`                                              | Remove/lock the community and refresh the community list.                                        |
| `COMMUNITY_READ_ONLY`                                                     | Disable composer/delete controls and preserve readable history.                                  |
| `MESSAGE_DELETE_FORBIDDEN`                                                | Keep the message. Show that only its author or an admin may delete it.                           |
| `MESSAGE_NOT_FOUND` / `MESSAGE_ALREADY_DELETED`                           | Treat local content as deleted and refetch if necessary.                                         |
| `INVALID_CURSOR`                                                          | Reset history pagination and reload the first page.                                              |
| `INVALID_MESSAGE`                                                         | Do not advance the read marker. Refresh the current history.                                     |
| `VALIDATION_ERROR`                                                        | Show local validation feedback. Verify text and attachment count.                                |
| `INVALID_ATTACHMENT` / `ATTACHMENT_FORBIDDEN` / `ATTACHMENT_ALREADY_USED` | Remove the invalid attachment from the composer and require a new upload if it was already used. |
| `FILE_ACCESS_FORBIDDEN`                                                   | Do not display/download the attachment. Refresh access state.                                    |
| `FILE_STORAGE_UNAVAILABLE`                                                | Keep the draft and offer retry once storage is available.                                        |

### Round materials and course delivery

| Method | Path                                | Access                             | Body / purpose                                                                                                                                              |
| ------ | ----------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/rounds/:id/materials`             | Admin or student with round access | List protected materials.                                                                                                                                   |
| POST   | `/rounds/:id/materials`             | Admin                              | Add `{ kind: "FILE", title, fileId }` or `{ kind: "LINK", title, externalUrl }`.                                                                            |
| PATCH  | `/rounds/:id/materials/:materialId` | Admin                              | Update `title`. Changing source requires `kind` plus `fileId` (`FILE`) or `externalUrl` (`LINK`).                                                           |
| DELETE | `/rounds/:id/materials/:materialId` | Admin                              | Delete a material.                                                                                                                                          |
| PATCH  | `/admin/rounds/:id/join`            | Admin                              | Set `{ liveJoinUrl?, whatsappUrl?, joiningInstructions? }`. Live/WhatsApp URLs cannot be added before the round starts. Fields may be `null` to clear them. |
| GET    | `/rounds/:id/join`                  | Admin or student with round access | Get protected joining instructions and live/WhatsApp actions.                                                                                               |

### Sessions

| Method | Path                   | Access                             | Body / purpose                                                                                                                                    |
| ------ | ---------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/rounds/:id/sessions` | Admin or student with round access | List protected recorded sessions for a round.                                                                                                     |
| GET    | `/admin/sessions`      | Admin                              | List sessions across rounds. Optional query `roundId`.                                                                                            |
| POST   | `/rounds/:id/sessions` | Admin                              | Create `{ title, sessionDate, recordingUrl }`. Creation and edits require a recording URL and an offset-aware ISO date that is no later than now. |
| PATCH  | `/sessions/:id`        | Admin                              | Update one or more of `{ title, sessionDate, recordingUrl }`.                                                                                     |
| DELETE | `/sessions/:id`        | Admin                              | Delete a recorded session.                                                                                                                        |

### Bookings and cancellations

| Method | Path                                        | Access        | Body / purpose                                                                                                                                                                                                                                                                        |
| ------ | ------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/rounds/:id/bookings`                      | Student       | Book an upcoming or ongoing available round through its end date, inclusive (UTC calendar dates). Finished rounds return `409 ROUND_FINISHED`. The student's profile must have a phone number.                                                                                        |
| POST   | `/bookings/:id/payment`                     | Student owner | Submit or resubmit manual-payment evidence: `{ paymentMethodKey, receiptFileId, transactionReference? }`. Set `transactionReference` to `null` or omit it to clear it. The receipt must be the student's completed `PAYMENT_RECEIPT` upload. Booking owner/admin payloads include it. |
| GET    | `/bookings`                                 | Student       | List the current student's bookings. Optional query: `bookingState=PENDING\|ACCEPTED\|REJECTED\|CANCELLED` and `roundState=UPCOMING\|IN_PROGRESS\|FINISHED`.                                                                                                                          |
| GET    | `/admin/bookings`                           | Admin         | List bookings for review. Optional `roundId` and `bookingState=PENDING\|ACCEPTED\|REJECTED\|CANCELLED`.                                                                                                                                                                               |
| POST   | `/admin/bookings/:id/approve`               | Admin         | Approve a pending payment review. Optional body `{ adminNote? }`.                                                                                                                                                                                                                     |
| POST   | `/admin/bookings/:id/reject`                | Admin         | Reject a pending payment review. Optional body `{ adminNote? }`.                                                                                                                                                                                                                      |
| POST   | `/bookings/:id/cancellation`                | Student owner | Cancel a pending booking immediately, or request cancellation of a confirmed booking that is upcoming or has fewer than two sessions in progress: `{ reason }`.                                                                                                                       |
| GET    | `/admin/cancellations`                      | Admin         | List cancellation requests awaiting external refund.                                                                                                                                                                                                                                  |
| POST   | `/admin/bookings/:id/cancellation/complete` | Admin         | Resolve a cancellation request. Body `{ decision?: COMPLETE\|REJECT, adminNote? }`. `COMPLETE` is the default and marks an externally refunded booking `CANCELLED`, while `REJECT` restores it to `CONFIRMED`.                                                                        |

Use `409 ROUND_FINISHED` in place of the old `ROUND_ALREADY_STARTED`. Ongoing rounds remain bookable at the full price through the UTC end date. Approval after the end date is still subject to capacity and review rules.

### Course reviews

Students with access to at least one round may submit one review per course. A review has `{ rating, comment }`, where rating is an integer from 1 through 5. New
and revised reviews are `PENDING`. Only `APPROVED` reviews are public and count toward course
ratings.

| Method | Path                            | Access                                                             | Body / purpose                                                                                                      |
| ------ | ------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| GET    | `/courses/:courseId/reviews`    | Public for active regular courses. Admin for corporate or archived | Paginate approved reviews with `page?` and `pageSize?`.                                                             |
| GET    | `/courses/:courseId/reviews/me` | Student                                                            | Get the student's own review, including moderation status and note.                                                 |
| POST   | `/courses/:courseId/reviews`    | Eligible student                                                   | Submit `{ rating, comment }` for moderation.                                                                        |
| PATCH  | `/courses/:courseId/reviews/me` | Eligible student                                                   | Revise `{ rating, comment }`. Resubmits the review as pending and clears prior moderation data.                     |
| GET    | `/admin/reviews`                | Admin                                                              | Paginate reviews for moderation. Optional `courseId`, `status=PENDING\|APPROVED\|REJECTED`, `page`, and `pageSize`. |
| POST   | `/admin/reviews/:id/approve`    | Admin                                                              | Approve a pending review. Optional `{ adminNote? }`.                                                                |
| POST   | `/admin/reviews/:id/reject`     | Admin                                                              | Reject a pending review. Optional `{ adminNote? }`.                                                                 |

### Certificates

| Method | Path                                  | Access         | Request and result                                                                                                                         |
| ------ | ------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| POST   | `/admin/certificate-template/inspect` | Admin          | Send `{ fileId }` for a completed PDF upload. Read `{ fieldReport }`.                                                                      |
| PUT    | `/admin/certificate-template`         | Admin          | Activate with `{ fileId }`. Read `{ template }`.                                                                                           |
| GET    | `/admin/certificate-template`         | Admin          | Read the active `{ template }`.                                                                                                            |
| GET    | `/certificates`                       | Student        | Read `{ certificates }`. Rows contain `id`, `publicId`, `issuedAt`, `completionDate`, `course`, `student` and nullable `emailDeliveredAt`. |
| GET    | `/certificates/:id/download`          | Owner or admin | Follow the authorized redirect using the internal certificate ID.                                                                          |
| GET    | `/certificates/:publicId/verify`      | Public         | Use the opaque public ID. Success returns `{ valid, certificateId, studentName, courseTitle, completionDate }`.                            |
