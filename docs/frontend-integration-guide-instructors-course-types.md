# Frontend Integration Guide — Instructors, Course Types & Ongoing Round Bookings

**Commit:** `3c53125` (`Refactor rounds and student modules for improved instructor handling and schedule validation`)  
**Migration:** `20261128000000_instructors_course_types`

This guide covers all backend API additions, response shape updates, and behavioral changes introduced in commit `3c53125` for both the **Admin Dashboard** and **Public / Student Frontend**.

---

## Summary of Changes

1. **Instructor Profiles (Admin CRUD + Image Uploads):** New `/admin/instructors` endpoints and `INSTRUCTOR_IMAGE` file upload kind. Attached instructor images are publicly downloadable.
2. **Course Types & Instructor Assignments:** Courses now have a `type` (`COURSE` | `CORPORATE_TRAINING`) and `instructors` array across public, admin, and student endpoints, plus new catalogue filters.
3. **Ongoing Round Booking (Breaking Error-Code Change):** Students can now see and book **ongoing** rounds through their `endDate` (inclusive, UTC). The `409 ROUND_ALREADY_STARTED` error has been replaced by `409 ROUND_FINISHED`.

---

## Shared TypeScript Types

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
```

---

## 1. Instructor Profiles (Admin)

Instructor profiles are standalone entities (independent of user/login accounts). Only `name` is required; `imageFileId` and `descriptionMd` are optional and nullable. Duplicate instructor names are allowed.

### 1.1 Uploading an Instructor Image (`INSTRUCTOR_IMAGE`)

Use the standard two-step signed R2 upload flow before creating or updating an instructor:

- **Access:** Admin only
- **Allowed MIME types:** `image/jpeg`, `image/png`, `image/webp`
- **Max file size:** `2 MiB` (`2,097,152` bytes)
- **Storage key prefix:** `instructor-images/<uuid>`

**Step 1 — Request signed upload URL:**

```http
POST /files/uploads
Content-Type: application/json
Authorization: Bearer <admin-token>

{
  "kind": "INSTRUCTOR_IMAGE",
  "originalName": "dr-sara.webp",
  "mimeType": "image/webp"
}
```

**Step 2 — `PUT` the binary file to the returned signed URL.**

**Step 3 — Complete the upload:**

```http
POST /files/uploads/complete
Content-Type: application/json
Authorization: Bearer <admin-token>

{
  "kind": "INSTRUCTOR_IMAGE",
  "originalName": "dr-sara.webp",
  "mimeType": "image/webp",
  "storageKey": "instructor-images/<uuid-from-step-1>"
}
```

Use the returned `file.id` as `imageFileId` in `POST /admin/instructors` or `PATCH /admin/instructors/:id`.

> **Public image access:** `GET /files/:id/download` allows **anonymous/public** access while the image is attached to an instructor profile, so `<img src={instructor.image.downloadUrl} />` works on public pages without auth headers. If the image is later replaced/cleared or the instructor is deleted, the file is retained in storage and reverts to authenticated access rules.

### 1.2 Instructor CRUD Endpoints

All endpoints require Admin authentication.

| Method | Path | Query / Body | Success Response |
| --- | --- | --- | --- |
| `POST` | `/admin/instructors` | `{ name, imageFileId?, descriptionMd? }` | `201` `{ instructor: Instructor }` |
| `GET` | `/admin/instructors` | `?q=&page=1&pageSize=20` (`pageSize` max `100`) | `200` `{ instructors: Instructor[], pagination: Pagination }` |
| `GET` | `/admin/instructors/:id` | — | `200` `{ instructor: Instructor }` |
| `PATCH` | `/admin/instructors/:id` | Partial `{ name?, imageFileId?, descriptionMd? }` | `200` `{ instructor: Instructor }` |
| `DELETE` | `/admin/instructors/:id` | — | `204 No Content` |

#### Field & Behavior Rules

- **`name`:** Trimmed, required, `1–255` characters.
- **`descriptionMd`:** Raw Markdown string (stored unchanged) or `null`. Render with a **sanitized** Markdown renderer on the frontend.
- **`GET /admin/instructors`:**
  - `q` performs a case-insensitive substring search on `name`.
  - Ordered newest first (`createdAt DESC`, then `id DESC`).
- **`PATCH /admin/instructors/:id`:**
  - Omitting a field preserves its current value.
  - Passing `imageFileId: null` or `descriptionMd: null` explicitly clears that field.
  - Sending an empty object `{}` returns `400`.
- **`DELETE /admin/instructors/:id`:**
  - Atomically deletes the instructor and removes all course-instructor links. Affected courses remain valid (with the instructor removed from their `instructors` array).

#### Example — Create Instructor

```http
POST /admin/instructors
Content-Type: application/json

{
  "name": "Dr. Sara Ahmed",
  "imageFileId": "42",
  "descriptionMd": "**Senior AI Engineer** with 10+ years of experience."
}
```

```json
{
  "instructor": {
    "id": "7",
    "name": "Dr. Sara Ahmed",
    "descriptionMd": "**Senior AI Engineer** with 10+ years of experience.",
    "image": {
      "id": "42",
      "originalName": "dr-sara.webp",
      "mimeType": "image/webp",
      "sizeBytes": "184320",
      "downloadUrl": "https://api.example.com/files/42/download"
    },
    "createdAt": "2026-11-28T02:30:00.000Z",
    "updatedAt": "2026-11-28T02:30:00.000Z"
  }
}
```

#### Instructor Error Codes

| Status | Code | Cause |
| --- | --- | --- |
| `400` | `INVALID_INSTRUCTOR_IMAGE` | `imageFileId` does not exist, is not owned by the current admin, is not an `INSTRUCTOR_IMAGE` (`instructor-images/`), has an unsupported MIME type, or exceeds 2 MiB. |
| `400` | Validation error | Invalid/empty `name`, empty `PATCH` body, or non-numeric ID. |
| `404` | `INSTRUCTOR_NOT_FOUND` | Instructor ID does not exist. |

---

## 2. Course Types & Instructor Assignments

### 2.1 Admin Course Create & Update

`POST /courses` and `PATCH /courses/:id` accept two new optional fields:

```ts
interface CourseCreateUpdateAdditions {
  type?: 'COURSE' | 'CORPORATE_TRAINING'; // Defaults to 'COURSE' on create
  instructorIds?: string[];               // Numeric ID strings, e.g. ["7", "12"]
}
```

- **`type`:**
  - Defaults to `'COURSE'` for all existing and newly created courses.
  - `'CORPORATE_TRAINING'` is admin-only in the catalog. Students submit [general corporate applications](api.md#corporate-applications) separately.
- **`instructorIds`:**
  - On `POST /courses`: omitting it creates the course with `instructors: []`.
  - On `PATCH /courses/:id`:
    - **Omitted (`undefined`):** preserves existing instructor assignments.
    - **Non-empty array:** replaces the full set of assigned instructors atomically.
    - **Empty array (`[]`):** clears all assigned instructors.
  - Returned `instructors` array is always sorted by **ascending instructor ID**.

#### Course Assignment Error Codes

| Status | Code | Cause |
| --- | --- | --- |
| `400` | `DUPLICATE_INSTRUCTOR` | `instructorIds` contains duplicate IDs. |
| `400` | `INVALID_INSTRUCTOR` | One or more IDs in `instructorIds` do not exist. |

### 2.2 Course Catalogue Filtering (`GET /courses`)

Two new optional query parameters are supported and combine with all existing filters (`q`, `minRating`, `sort`, `archived`, `page`, `pageSize`) before pagination:

```http
GET /courses?type=CORPORATE_TRAINING&instructorId=7&page=1&pageSize=20
Authorization: Bearer <admin-token>
```

| Query Param | Values | Notes |
| --- | --- | --- |
| `type` | `COURSE` \| `CORPORATE_TRAINING` | Only admins can request corporate training. |
| `instructorId` | Numeric string (e.g. `7`) | Filter catalogue to courses assigned to this instructor. |

### 2.3 Response Payloads Updated with `type` and `instructors`

Every endpoint below now returns `type: CourseType` and `instructors: Instructor[]`:

| Endpoint | Location in Response |
| --- | --- |
| `GET /courses` | `courses[].type`, `courses[].instructors` |
| `GET /courses/:id` | `course.type`, `course.instructors` |
| `POST /courses` | `course.type`, `course.instructors` |
| `PATCH /courses/:id` | `course.type`, `course.instructors` |
| `GET /student/courses` | `courses[].type`, `courses[].instructors` |
| `GET /student/rounds/:id` | `course.type`, `course.instructors` |
| `GET /student/dashboard` | `myRounds[].type`, `myRounds[].instructors` |
| `GET /student/dashboard` | `recommendedCourses[].type`, `recommendedCourses[].instructors` |
| `GET /student/dashboard` | `recentRecordings[].round.course.type`, `recentRecordings[].round.course.instructors` |

---

## 3. Ongoing Round Visibility & Booking (Behavioral Change)

Previously, students could only see and book **upcoming** rounds (`startDate > today`). Now, rounds remain visible and bookable **while in progress through their `endDate` inclusive** (evaluated using UTC calendar dates).

### 3.1 `GET /courses/:courseId/rounds`

- **Default (public / student):** Returns both **upcoming** and **ongoing** rounds where `endDate >= today (UTC)` and `confirmedBooked < capacity`.
- **Admin (`?includeUnavailable=true`):** Still returns all rounds regardless of dates or capacity.

### 3.2 `POST /rounds/:id/bookings`

- Students can book any non-archived, non-full round where `endDate >= today (UTC)` (both `UPCOMING` and `IN_PROGRESS` rounds).
- **Breaking error-code change:**
  - Removed: `409 ROUND_ALREADY_STARTED`
  - Added: `409 ROUND_FINISHED` — returned when `endDate < today (UTC)`.
- **Unchanged rules:**
  - Student must have a phone number on their profile.
  - No late-entry price prorating (full course price is snapshotted at booking time).
  - Pending bookings alone consume no seats. Admin grants and bookings under cancellation review reserve seats.
  - Admin manual payment approval can still approve a pending payment after a round ends, granting standard course and historical material access.

---

## Frontend Integration Checklist

- [ ] **Types:** Add `CourseType` and `Instructor` interfaces and add `type` + `instructors` to all course, student course, student round, and student dashboard models.
- [ ] **Admin — Instructors Management:**
  - [ ] Build Instructor list/search (`GET /admin/instructors?q=...&page=...`), create, edit, and delete UI.
  - [ ] Implement `INSTRUCTOR_IMAGE` upload flow (JPEG/PNG/WebP, max 2 MiB) with image preview and clear (`imageFileId: null`) support.
  - [ ] Add Markdown editor/textarea for `descriptionMd` with clear (`descriptionMd: null`) support.
- [ ] **Admin — Course Form:**
  - [ ] Add `type` selector (`COURSE` vs `CORPORATE_TRAINING`, default `COURSE`).
  - [ ] Add multi-select instructor picker wired to `GET /admin/instructors` and submitting `instructorIds`.
  - [ ] Handle `400 DUPLICATE_INSTRUCTOR` and `400 INVALID_INSTRUCTOR` errors.
- [ ] **Public / Student UI:**
  - [ ] Use the optional `instructorId` filter on `GET /courses`. Offer a separate general corporate application form.
  - [ ] Display course type badge and instructor cards (avatar via `image.downloadUrl`, name, and sanitized Markdown bio `descriptionMd`) on course details, student courses, student round view, and dashboard.
- [ ] **Booking Flow:**
  - [ ] Allow booking buttons for both `UPCOMING` and `IN_PROGRESS` rounds (whenever `availability === 'AVAILABLE'` and `endDate >= today` UTC).
  - [ ] Replace any error handling for `ROUND_ALREADY_STARTED` with `ROUND_FINISHED`.
