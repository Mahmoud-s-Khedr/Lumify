# Frontend Integration Guide — Guest Corporate Applications & Public Instructors

**Commits:**
- `5a243ee` (`feat(corporate-applications): allow guest users to upload corporate references and submit applications`)
- `3e8eaf8` (`feat(instructors): add public endpoint for listing instructor profiles with search and pagination`)

**Migration:** `20261219000000_guest_corporate_applications`

This guide covers the API additions, auth-flow changes, and TypeScript contract updates introduced in these two commits for both the **Public / Student Frontend** and the **Admin Dashboard**.

---

## Summary of Changes

1. **Public Instructor Listing (`GET /instructors`):** Instructor profiles can now be listed, searched, and paginated publicly without authentication.
2. **Guest Corporate Applications (`POST /corporate-applications` + `CORPORATE_REFERENCE` uploads):** Unauthenticated visitors can now upload a corporate reference file and submit a corporate training application without signing in. Signed-in users continue to work as before.
3. **Nullable `userId` on `CorporateApplication` (Breaking Type Change):** `CorporateApplication.userId` is now `string | null` (`null` for guest submissions or deleted users). Update frontend models and admin UI rendering accordingly.

---

## Shared TypeScript Types

```ts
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

export type ApplicationStatus = 'PENDING' | 'RESOLVED';

export interface CorporateApplication {
  id: string;
  userId: string | null; // null for guest submissions
  name: string;
  companyName: string;
  email: string;
  country: string;
  phone: string;
  description: string;
  referenceFileId: string;
  referenceFile: PublicFile;
  status: ApplicationStatus;
  createdAt: string; // ISO-8601 date-time
  updatedAt: string; // ISO-8601 date-time
}

export interface Pagination {
  page: number;
  pageSize: number;
  total: number;
}

export interface SignedUploadResponse {
  storageKey: string;
  uploadUrl: string;
  expiresInSeconds: number;
  maxSizeBytes: number;
}
```

---

## 1. Public Instructor Profiles

### Endpoint

| Method | Path | Access | Success Response |
| --- | --- | --- | --- |
| `GET` | `/instructors` | Public (no auth required) | `200` `{ instructors: Instructor[], pagination: Pagination }` |

### Query Parameters

| Parameter | Type | Default | Constraints |
| --- | --- | --- | --- |
| `q` | `string` | — | Optional. Trimmed, `1–255` chars. Case-insensitive substring match on `name`. |
| `page` | `number` | `1` | Integer `>= 1`. |
| `pageSize` | `number` | `20` | Integer `1–100`. Values `> 100` return `400 VALIDATION_ERROR`. |

### Example Request & Response

```http
GET /instructors?q=ada&page=1&pageSize=20
```

```json
{
  "instructors": [
    {
      "id": "12",
      "name": "Ada Lovelace",
      "descriptionMd": "**Senior Instructor** in algorithms.",
      "image": {
        "id": "88",
        "originalName": "ada.webp",
        "mimeType": "image/webp",
        "sizeBytes": "42100",
        "downloadUrl": "https://api.example.com/files/88/download"
      },
      "createdAt": "2026-12-19T12:00:00.000Z",
      "updatedAt": "2026-12-19T12:00:00.000Z"
    }
  ],
  "pagination": {
    "page": 1,
    "pageSize": 20,
    "total": 1
  }
}
```

### Behavior & UI Notes

- **Ordering:** Results are sorted newest first (`createdAt DESC`, then `id DESC`).
- **Auth:** Works identically for guests and signed-in users (no `Authorization` header needed).
- **Images:** Attached instructor images support anonymous download via `instructor.image.downloadUrl`, so `<img src={instructor.image.downloadUrl} />` works directly on public pages.
- **Biography:** `descriptionMd` is raw Markdown or `null`. Render it through a sanitized Markdown renderer.

---

## 2. Guest & Signed-In Corporate Applications

Corporate training applications are general (no course or round ID is needed) and are now open to **both guests and signed-in users**.

> **Important — Auth-State Consistency Rule:**  
> All three API calls (`POST /files/uploads`, `POST /files/uploads/complete`, and `POST /corporate-applications`) **must use the exact same authentication state**:
> - **Guest flow:** Omit the `Authorization` header on all three requests.
> - **Signed-in flow:** Send the same `Authorization: Bearer <access-token>` header on all three requests.
>
> Mixing guest and signed-in states (e.g., uploading as a guest and then submitting after logging in, or using another user's file) fails with `400 INVALID_REFERENCE_FILE`.

### Step 1 — Request a Signed Upload URL

- **Access:** Public or Authenticated (only for `kind: "CORPORATE_REFERENCE"`; all other upload kinds still require auth and return `401` for guests)
- **Max file size:** `20 MiB` (`20,971,520` bytes), must be non-empty
- **Original filename:** Trimmed, `1–255` characters
- **Allowed MIME types:**
  - Images: `image/jpeg`, `image/png`, `image/gif`, `image/webp`
  - Documents: `application/pdf`, `text/plain`, `application/msword`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document`, `application/vnd.ms-excel`, `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `application/vnd.ms-powerpoint`, `application/vnd.openxmlformats-officedocument.presentationml.presentation`

```http
POST /files/uploads
Content-Type: application/json
# Authorization: Bearer <access-token>   <-- Include ONLY if signed in

{
  "kind": "CORPORATE_REFERENCE",
  "originalName": "company-brief.pdf",
  "mimeType": "application/pdf"
}
```

**Response (`201 Created`):**

```json
{
  "storageKey": "corporate-references/550e8400-e29b-41d4-a716-446655440000",
  "uploadUrl": "https://storage.example.com/...",
  "expiresInSeconds": 900,
  "maxSizeBytes": 20971520
}
```

### Step 2 — Upload Raw File Bytes to Storage

`PUT` the raw file binary directly to `uploadUrl`.

- Set `Content-Type` to the exact `mimeType` from Step 1.
- Do **not** send the API `Authorization` bearer token.
- Do **not** wrap the body in `multipart/form-data`.

```ts
const putRes = await fetch(upload.uploadUrl, {
  method: 'PUT',
  headers: { 'Content-Type': file.type },
  body: file,
});
if (!putRes.ok) throw new Error('File upload to storage failed');
```

### Step 3 — Complete the Upload

```http
POST /files/uploads/complete
Content-Type: application/json
# Authorization: Bearer <access-token>   <-- Same auth state as Step 1

{
  "kind": "CORPORATE_REFERENCE",
  "originalName": "company-brief.pdf",
  "mimeType": "application/pdf",
  "storageKey": "corporate-references/550e8400-e29b-41d4-a716-446655440000"
}
```

**Response (`201 Created`):**

```json
{
  "file": {
    "id": "42",
    "originalName": "company-brief.pdf",
    "mimeType": "application/pdf",
    "sizeBytes": "184320",
    "downloadUrl": "https://api.example.com/files/42/download"
  }
}
```

### Step 4 — Submit the Corporate Application

The request body is **identical for guests and signed-in users** — all 7 fields are required (unknown fields are rejected with `400 VALIDATION_ERROR`). Signed-in users' profile fields are not auto-filled on the backend, though the frontend may pre-populate the form inputs from `GET /users/me`.

```http
POST /corporate-applications
Content-Type: application/json
# Authorization: Bearer <access-token>   <-- Same auth state as Steps 1 & 3

{
  "name": "Sara Ali",
  "companyName": "Example Corp",
  "email": "sara@example.com",
  "country": "Egypt",
  "phone": "+201000000000",
  "description": "Training for twelve engineers",
  "referenceFileId": "42"
}
```

#### Request Body Validation Rules

| Field | Type | Validation |
| --- | --- | --- |
| `name` | `string` | Required. Trimmed, `1–255` chars. |
| `companyName` | `string` | Required. Trimmed, `1–255` chars. |
| `email` | `string` | Required. Trimmed, valid email, `1–255` chars. |
| `country` | `string` | Required. Trimmed, `1–255` chars. |
| `phone` | `string` | Required. Trimmed, `1–50` chars. |
| `description` | `string` | Required. Trimmed, `1–255` chars. |
| `referenceFileId` | `string` | Required. Decimal ID (`/^\d{1,18}$/`) from Step 3. Each file can only be submitted once. |

**Response (`201 Created`):**

```json
{
  "application": {
    "id": "7",
    "userId": null,
    "name": "Sara Ali",
    "companyName": "Example Corp",
    "email": "sara@example.com",
    "country": "Egypt",
    "phone": "+201000000000",
    "description": "Training for twelve engineers",
    "referenceFileId": "42",
    "referenceFile": {
      "id": "42",
      "originalName": "company-brief.pdf",
      "mimeType": "application/pdf",
      "sizeBytes": "184320",
      "downloadUrl": "https://api.example.com/files/42/download"
    },
    "status": "PENDING",
    "createdAt": "2026-12-19T14:30:00.000Z",
    "updatedAt": "2026-12-19T14:30:00.000Z"
  }
}
```

- For a **guest** submission, `application.userId` is `null`.
- For a **signed-in** submission, `application.userId` is the user's decimal string ID (e.g., `"15"`).

### Reference File Download Rules (`GET /files/:id/download`)

| Caller | Guest-Uploaded Reference | Signed-In User's Reference |
| --- | --- | --- |
| Guest (no token) | `401 UNAUTHORIZED` | `401 UNAUTHORIZED` |
| Other student | `403 FORBIDDEN` | `403 FORBIDDEN` |
| Uploading user | N/A | `302` redirect to signed URL |
| Admin | `302` redirect to signed URL | `302` redirect to signed URL |

> Because guests cannot download their uploaded file after submitting, do **not** render a clickable download link to `referenceFile.downloadUrl` on the guest confirmation screen.

---

## 3. Admin Dashboard Updates

No new admin endpoints were added, but existing corporate application responses (`GET /admin/corporate-applications`, `GET /admin/corporate-applications/:id`, `PATCH /admin/corporate-applications/:id`) can now return `userId: null`:

- Update your TypeScript interface to `userId: string | null`.
- When `userId === null`, display a **Guest** badge/label instead of linking to `/admin/users/:id`.
- Admin download of guest reference files via `GET /files/:id/download` works normally (`302`).

---

## 4. Error Reference

| Status | Error Code | When It Happens |
| --- | --- | --- |
| `400` | `VALIDATION_ERROR` | Invalid query params (e.g., `pageSize=101` on `GET /instructors`), missing/invalid fields, unknown body fields, or unsupported MIME type. |
| `400` | `UPLOAD_NOT_FOUND` | `POST /files/uploads/complete` called before the `PUT` upload succeeded. |
| `400` | `INVALID_REFERENCE_FILE` | `referenceFileId` does not exist, is not a `CORPORATE_REFERENCE`, or its upload auth state does not match the `POST /corporate-applications` auth state. |
| `401` | `UNAUTHORIZED` | Guest attempted a non-`CORPORATE_REFERENCE` upload, sent an invalid/expired bearer token, or attempted `GET /files/:id/download` on a corporate reference. |
| `403` | `FORBIDDEN` | Non-admin user tried to download a guest's or another user's corporate reference file. |
| `409` | `REFERENCE_ALREADY_USED` | The same `referenceFileId` was submitted more than once. |

---

## 5. Frontend Implementation Checklist

### Public / Student Frontend
- [ ] Replace any admin-only or hardcoded instructor lists on public pages with `GET /instructors?q=&page=&pageSize=`.
- [ ] Remove the login gate from the Corporate Training Application form so guests can access it directly.
- [ ] Pre-fill `name`, `email`, and `phone` from the current user profile only when signed in, keeping all 7 fields editable and required.
- [ ] Ensure the upload (`POST /files/uploads`, `POST /files/uploads/complete`) and submission (`POST /corporate-applications`) share the same auth header (if the user logs in or out mid-form, re-upload the file before submitting).
- [ ] Hide or omit the `referenceFile.downloadUrl` link on the confirmation screen for guest users.

### Admin Dashboard
- [ ] Update `CorporateApplication.userId` type to `string | null`.
- [ ] Render a "Guest" indicator when `application.userId === null` instead of a user profile link.
