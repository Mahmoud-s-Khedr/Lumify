# Backend API Gap Checklist

Status: instructor profiles, course types/assignments, and ongoing-round booking implemented.
Recording protection remains deferred and outside this change.

This checklist covers the selected scope from `lumify srs.pdf`: instructor profiles, multiple
instructors per course, course versus corporate training, booking ongoing rounds, and recording
protection. It is not a checklist of every difference identified in the full SRS review.

The implemented scope adds **5 administrator instructor endpoints**. The playback endpoint below
is a deferred proposal pending selection of the video host and protection model.

## 1. Instructor profiles

### Add APIs

All endpoints below require administrator access.

| Review | Method | Endpoint | Behavior |
| --- | --- | --- | --- |
| [x] | POST | `/admin/instructors` | Create a profile with required `name` and optional nullable `imageFileId` and `descriptionMd`. |
| [x] | GET | `/admin/instructors` | Return a paginated list; support name search using `q`, plus `page` and `pageSize`. |
| [x] | GET | `/admin/instructors/:id` | Return one instructor profile for viewing/editing. |
| [x] | PATCH | `/admin/instructors/:id` | Update name, image, or Markdown description. |
| [x] | DELETE | `/admin/instructors/:id` | Delete the profile and remove all course assignments. Keep the courses. |

Example create payload:

```json
{
  "name": "Instructor Name",
  "imageFileId": "42",
  "descriptionMd": "## About\nInstructor biography and experience."
}
```

Implementation requirements:

- Add an instructor model and a many-to-many course–instructor relationship.
- Validate referenced image files and instructor IDs.
- Return an image reference usable by the frontend.
- Store Markdown as text; rendering belongs to the frontend.
- Deleting the only instructor assigned to a course leaves that course with no instructors.
- These are instructor profiles, not new instructor login accounts or a new authentication role.

### Update image APIs

| Review | Method | Existing endpoint | Required change |
| --- | --- | --- | --- |
| [x] | POST | `/files/uploads` | Add admin-only `kind: "INSTRUCTOR_IMAGE"` with supported image MIME types. |
| [x] | POST | `/files/uploads/complete` | Support completed instructor-image uploads and return their file IDs. |
| [x] | GET | `/files/:id/download` | Support images attached to instructor profiles, including display in public course responses. |

Apply the existing upload ownership and completed-file validation patterns. Replaced/deleted profile images are detached without deleting stored files;
attached instructor references prevent orphan cleanup from removing them. JPEG, PNG, and WebP
are accepted with a 2 MiB limit, admin ownership, and the `instructor-images/` storage prefix.

## 2. Course type and instructor assignments

### Update course APIs

| Review | Method | Existing endpoint | Required change |
| --- | --- | --- | --- |
| [x] | POST | `/courses` | Accept `type` and `instructorIds`; return course type and instructor profiles. |
| [x] | PATCH | `/courses/:id` | Allow changing `type` and replacing instructor assignments; return the updated fields. |
| [x] | GET | `/courses` | Return type and instructor profiles; add `type` and `instructorId` filters. |
| [x] | GET | `/courses/:id` | Return type and instructor profiles. |

Example fields for course creation or update:

```json
{
  "type": "CORPORATE_TRAINING",
  "instructorIds": ["12", "15"]
}
```

Rules:

- Allowed types: `COURSE` and `CORPORATE_TRAINING`.
- Default existing course records to `COURSE`; use the same default when omitted during creation.
- On PATCH, omitting `instructorIds` preserves existing assignments.
- On PATCH, supplying `instructorIds` replaces the assignments; `[]` unassigns everyone.
- Reject nonexistent or duplicate instructor IDs.
- Keep course creation and editing admin-only.
- Separate instructor-assignment endpoints are unnecessary for this proposal.

### Update student course payloads

| Review | Method | Existing endpoint | Required change |
| --- | --- | --- | --- |
| [x] | GET | `/student/courses` | Include course type and instructor profiles in course summaries. |
| [x] | GET | `/student/rounds/:id` | Include course type and instructor profiles in course details. |
| [x] | GET | `/student/dashboard` | Include course type and instructor profiles in returned course summaries and recommendations. |

Corporate training's new UI is frontend work. No separate corporate-training API is needed: it uses
the same fields and booking/payment workflow as ordinary courses.

## 3. Booking ongoing rounds

### Update APIs

| Review | Method | Existing endpoint | Required change |
| --- | --- | --- | --- |
| [x] | POST | `/rounds/:id/bookings` | Allow booking ongoing rounds with available seats through the end date (UTC). |
| [x] | GET | `/courses/:courseId/rounds` | Include ongoing rounds with available seats in the default bookable listing. |

Rules:

- Preserve phone, duplicate-booking, archive, and capacity checks.
- Keep the existing manual-payment and administrator-approval workflow.
- Boundary: booking is accepted through `endDate >= utcCalendarToday()`, including both start
  and end dates. Finished rounds return `409 ROUND_FINISHED`.
- Tests now accept start-day and ongoing-round booking. Pending reviews can be approved after the
  round ends under the existing review policy; historical price snapshots and capacity locks remain.
- Check listing and booking behavior at the start-date and end-date boundaries using the backend's
  existing calendar-date convention.

## 4. Recording protection

Current enrollment checks already restrict access to recordings. Student-facing responses currently
return recording URLs that an authorized student can copy. Stronger protection requires integration
with the video host; it cannot be achieved by hiding a download button.

### Add playback API

| Review | Method | Proposed endpoint | Behavior |
| --- | --- | --- | --- |
| [ ] | POST | `/sessions/:id/playback` | Check session access and issue short-lived playback authorization; return playback details and expiry. |

Requirements:

- Reuse the existing round-access policy for enrolled students and administrators.
- Preserve authorized access after the round ends.
- Do not expose permanent source/download URLs to students.
- Treat authorization responses as private and prevent shared caching.
- The exact playback response depends on the provider: it may contain a signed manifest URL,
  playback token, or protected embed configuration.

### Update recording APIs

| Review | Method | Existing endpoint | Required change |
| --- | --- | --- | --- |
| [ ] | POST | `/rounds/:id/sessions` | Accept/store a protected video reference appropriate to the chosen host. |
| [ ] | PATCH | `/sessions/:id` | Support replacing or removing the protected recording reference. |
| [ ] | GET | `/rounds/:id/sessions` | Replace permanent recording URLs with recording availability and a playback endpoint reference. |
| [ ] | GET | `/student/rounds/:id` | Replace permanent recording URLs in session payloads with availability and playback references. |
| [ ] | GET | `/student/dashboard` | Replace permanent recording URLs in recent recordings with playback references. |
| [ ] | GET | `/admin/sessions` | Return recording metadata suitable for administration under the updated model. |

Changing session create/update behavior also requires checking their response payloads. Review all
recording serializers so permanent URLs are not accidentally exposed through another student API.

### Decisions required before implementation

- [ ] Identify the current and intended video host.
- [ ] Select its supported playback protection: signed playback, protected embeds, or DRM if required.
- [ ] Decide how existing `recordingUrl` records will migrate and whether arbitrary external links
      remain supported. Protection cannot be guaranteed for arbitrary external links.
- [ ] Determine whether provider upload, processing-status, or webhook endpoints are needed. These
      are conditional and are not included in the baseline count of 6 new endpoints.

Signed playback limits unauthorized access and long-lived link sharing. It does not guarantee that
playable videos cannot be downloaded, captured, or screen-recorded. Live meeting and WhatsApp links
remain part of the existing join flow; this proposal concerns session recordings.

## 5. Supporting implementation and verification

- [x] Add database migrations for instructor profiles, course assignments, and course type.
- [ ] Add provider-specific recording fields after the deferred playback decision.
- [x] Update request validation, response schemas, OpenAPI documentation, and affected presenters.
- [x] Test instructor authorization, CRUD, search, image handling, and deletion/unassignment.
- [x] Test multiple-instructor assignment and replacement, invalid IDs, and course filtering.
- [x] Test existing-course defaults and both course types across public/student responses.
- [x] Test ongoing-round booking, finished-round rejection, capacity, and payment review.
- [ ] Test authorized playback, denied access, historical access, and absence of permanent recording
      URLs in student responses.
- [x] Update existing behavior tests where the selected requirements change their expectations.

## 6. Delivery order

1. Apply `20261128000000_instructors_course_types` before the updated application; existing courses
   retain their data with `type: COURSE`.
2. Instructor model, image support, and admin CRUD.
3. Course assignments, course type, filters, and student payloads.
4. Ongoing-round booking and round discovery.
5. Deferred: recording protection after selecting the video host and migration approach.

Other findings from the broader SRS comparison, such as course deletion rules, round capacity
editing, student booking counts, and cancellation restrictions, are outside this selected scope.
