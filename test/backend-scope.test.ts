import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/common/security/passwords.js';
import { prisma } from '../src/infrastructure/database/prisma.js';
import { api } from './http.js';

const password = 'Backend123!';
const date = (days: number) => new Date(Date.now() + days * 86400000);
async function account(name: string, role: 'ADMIN' | 'STUDENT' = 'STUDENT') {
  const email = name + '@example.com';
  const { id } = await prisma.user.create({
    data: {
      name,
      email,
      role,
      phone: '1234',
      emailVerified: true,
      passwordHash: await hashPassword(password),
    },
  });
  const auth = await api<{ accessToken: string }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  expect(auth.status).toBe(200);
  return { id, headers: { authorization: 'Bearer ' + auth.body.accessToken } };
}
type Account = Awaited<ReturnType<typeof account>>;
const request = (user: Account, path: string, method = 'GET', data?: object) =>
  api(path, { method, headers: user.headers, body: JSON.stringify(data) });
let admin: Account, student: Account, other: Account;
let courseId: bigint;
const round = (capacity = 1, start = 1) =>
  prisma.courseRound.create({
    data: { courseId, startDate: date(start), endDate: date(5), capacity },
  });
const access = (id: bigint, user = student) => `/admin/users/${user.id}/rounds/${id}/access`;

describe('Backend scope', () => {
  beforeEach(async () => {
    [admin, student, other] = await Promise.all([
      account('owner', 'ADMIN'),
      account('student'),
      account('other'),
    ]);
    courseId = (await prisma.course.create({ data: { title: 'Web', price: 100 } })).id;
  });
  afterEach(async () => {
    await prisma.corporateApplication.deleteMany();
    await prisma.booking.deleteMany();
    await prisma.paymentMethod.deleteMany({ where: { key: 'REBOOK' } });
    await prisma.courseImage.deleteMany();
    await prisma.roundMaterial.deleteMany();
    await prisma.courseRound.deleteMany();
    await prisma.course.deleteMany();
    await prisma.file.deleteMany();
    await prisma.authSession.deleteMany();
    await prisma.authToken.deleteMany();
    await prisma.user.deleteMany();
  });

  it('keeps corporate training out of public discovery and direct booking', async () => {
    await prisma.course.update({ where: { id: courseId }, data: { type: 'CORPORATE_TRAINING' } });
    const r = await round();
    expect((await api('/courses')).body).toMatchObject({ courses: [], pagination: { total: 0 } });
    expect((await request(student, '/courses?type=CORPORATE_TRAINING')).status).toBe(403);
    expect((await request(admin, '/courses')).body).toMatchObject({
      courses: [{ id: String(courseId) }],
    });
    for (const path of [
      `/courses/${courseId}`,
      `/courses/${courseId}/rounds`,
      `/courses/${courseId}/reviews`,
      `/rounds/${r.id}`,
    ]) {
      expect((await request(student, path)).status).toBe(403);
    }
    expect((await request(student, `/rounds/${r.id}/bookings`, 'POST')).status).toBe(409);
  });

  it('accepts minimal applications and persists an optional track without a file', async () => {
    const path = '/corporate-applications';
    const form = { name: 'Guest', companyName: 'Example', phone: '123' };
    const submit = (data: object) => api(path, { method: 'POST', body: JSON.stringify(data) });
    for (const key of Object.keys(form)) {
      expect((await submit({ ...form, [key]: undefined })).status).toBe(400);
    }
    expect((await submit({ ...form, email: 'invalid' })).status).toBe(400);
    const guest = await submit(form);
    expect(guest.status).toBe(201);
    expect(guest.body).toMatchObject({
      application: {
        ...form,
        userId: null,
        email: null,
        country: null,
        track: null,
        description: null,
        referenceFileId: null,
        referenceFile: null,
      },
    });
    const tracked = await request(student, path, 'POST', { ...form, track: ' Analytics ' });
    expect(tracked.status).toBe(201);
    const queue = '/admin' + path;
    expect((await request(admin, queue)).body).toMatchObject({
      applications: [
        { track: 'Analytics', referenceFile: null },
        { track: null, referenceFile: null },
      ],
    });
    const detail = queue + '/' + (tracked.body as { application: { id: string } }).application.id;
    expect((await request(admin, detail, 'PATCH', { status: 'RESOLVED' })).body).toMatchObject({
      application: { track: 'Analytics', referenceFile: null, status: 'RESOLVED' },
    });
  });

  it('accepts an owned private corporate reference and supports admin resolution', async () => {
    const file = {
      kind: 'CORPORATE_REFERENCE',
      originalName: 'brief.pdf',
      mimeType: 'application/pdf',
    };
    const upload = await request(student, '/files/uploads', 'POST', file);
    expect(upload.status).toBe(201);
    const { storageKey } = upload.body as { storageKey: string };
    const completed = await request(student, '/files/uploads/complete', 'POST', {
      ...file,
      storageKey,
    });
    expect(completed.status).toBe(201);
    const referenceFileId = (completed.body as { file: { id: string } }).file.id;
    const form = {
      name: 'Client',
      companyName: 'Company',
      email: 'client@example.com',
      country: 'EG',
      phone: '123',
      description: 'Team training',
      referenceFileId,
    };
    const path = '/corporate-applications';
    expect((await request(other, path, 'POST', form)).status).toBe(400);
    expect((await request(other, `/files/${referenceFileId}/download`)).status).toBe(403);
    const created = await request(student, path, 'POST', form);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      application: { ...form, status: 'PENDING', userId: String(student.id) },
    });
    expect((await request(student, path, 'POST', form)).status).toBe(409);
    const queue = '/admin' + path;
    const detail = queue + '/' + (created.body as { application: { id: string } }).application.id;
    expect((await request(student, queue)).status).toBe(403);
    expect((await request(student, detail, 'PATCH', { status: 'RESOLVED' })).status).toBe(403);
    expect(created.body).toMatchObject({
      application: {
        referenceFile: {
          downloadUrl: expect.stringContaining('/files/' + referenceFileId + '/download'),
        },
      },
    });
    expect((await request(admin, detail)).body).toMatchObject({
      application: {
        ...form,
        referenceFile: {
          downloadUrl: expect.stringMatching(/^memory:\/\/download\/corporate-references\//),
        },
      },
    });
    expect((await request(admin, detail, 'PATCH', { status: 'RESOLVED' })).body).toMatchObject({
      application: { status: 'RESOLVED' },
    });
    expect((await request(admin, queue + '?status=PENDING')).body).toMatchObject({
      applications: [],
    });
    expect((await request(admin, queue + '?status=RESOLVED')).body).toMatchObject({
      pagination: { total: 1 },
    });
  });

  it('allows guests to upload a corporate reference and submit a corporate application', async () => {
    const guest = (path: string, method = 'GET', data?: object) =>
      api(path, { method, body: data ? JSON.stringify(data) : undefined });
    const file = {
      kind: 'CORPORATE_REFERENCE',
      originalName: 'guest-brief.pdf',
      mimeType: 'application/pdf',
    };
    expect(
      (await guest('/files/uploads', 'POST', { ...file, kind: 'COMMUNITY_ATTACHMENT' })).status,
    ).toBe(401);
    const upload = await guest('/files/uploads', 'POST', file);
    expect(upload.status).toBe(201);
    const { storageKey } = upload.body as { storageKey: string };
    const completed = await guest('/files/uploads/complete', 'POST', { ...file, storageKey });
    expect(completed.status).toBe(201);
    const referenceFileId = (completed.body as { file: { id: string } }).file.id;
    const studentUpload = await request(student, '/files/uploads', 'POST', file);
    const studentCompleted = await request(student, '/files/uploads/complete', 'POST', {
      ...file,
      storageKey: (studentUpload.body as { storageKey: string }).storageKey,
    });
    const studentFileId = (studentCompleted.body as { file: { id: string } }).file.id;
    const form = {
      name: 'Guest Client',
      companyName: 'Guest Corp',
      email: 'guest@example.com',
      country: 'EG',
      phone: '555',
      description: 'Guest team training',
      referenceFileId,
    };
    const path = '/corporate-applications';
    expect((await request(student, path, 'POST', form)).status).toBe(400);
    expect((await guest(path, 'POST', { ...form, referenceFileId: studentFileId })).status).toBe(
      400,
    );
    expect((await guest(`/files/${referenceFileId}/download`)).status).toBe(401);
    expect((await request(student, `/files/${referenceFileId}/download`)).status).toBe(403);
    const download = await api(`/files/${referenceFileId}/download`, {
      headers: admin.headers,
      redirect: 'manual',
    });
    expect(download.status).toBe(302);
    expect(download.headers.get('location')).toBe('memory://download/' + storageKey);
    const created = await guest(path, 'POST', form);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      application: { ...form, status: 'PENDING', userId: null },
    });
    expect((await guest(path, 'POST', form)).status).toBe(409);
    expect((await request(admin, '/admin' + path)).body).toMatchObject({
      applications: [{ referenceFile: { downloadUrl: 'memory://download/' + storageKey } }],
    });
    const detail =
      '/admin' + path + '/' + (created.body as { application: { id: string } }).application.id;
    expect(created.body).toMatchObject({
      application: {
        referenceFile: {
          downloadUrl: expect.stringContaining('/files/' + referenceFileId + '/download'),
        },
      },
    });
    expect((await request(admin, detail)).body).toMatchObject({
      application: {
        ...form,
        referenceFile: {
          downloadUrl: expect.stringMatching(/^memory:\/\/download\/corporate-references\//),
        },
      },
    });
    expect((await request(admin, detail, 'PATCH', { status: 'RESOLVED' })).body).toMatchObject({
      application: {
        status: 'RESOLVED',
        userId: null,
        referenceFile: { downloadUrl: 'memory://download/' + storageKey },
      },
    });
  });

  it('grants just the selected round and revokes delivery without changing paid status', async () => {
    const a = await round(1, -1),
      b = await round(1, -1);
    const file = await prisma.file.create({
      data: {
        uploadedById: admin.id,
        storageKey: 'round-materials/sample',
        originalName: 'notes.pdf',
      },
    });
    await prisma.roundMaterial.create({ data: { roundId: a.id, title: 'notes', fileId: file.id } });
    expect((await request(student, access(a.id), 'POST')).status).toBe(403);
    for (let i = 0; i < 2; i++) {
      expect((await request(admin, access(a.id), 'POST')).body).toMatchObject({
        access: { hasAccess: true, status: 'MANUAL_ACCESS' },
      });
    }
    expect((await request(student, `/student/rounds/${b.id}`)).status).toBe(403);
    const paths = [
      `/student/rounds/${a.id}`,
      `/rounds/${a.id}/join`,
      `/rounds/${a.id}/sessions`,
      `/rounds/${a.id}/materials`,
      `/communities/${courseId}/messages`,
    ];
    for (const path of paths) expect((await request(student, path)).status).toBe(200);
    expect((await request(admin, access(a.id), 'DELETE')).body).toMatchObject({
      access: { hasAccess: false },
    });
    for (const path of paths) expect((await request(student, path)).status).toBe(403);
    expect((await request(student, `/files/${file.id}/download`)).status).toBe(403);
    expect((await request(student, '/student/courses')).body).toMatchObject({ courses: [] });
    const paid = await prisma.booking.create({
      data: { studentId: student.id, roundId: b.id, status: 'CONFIRMED', price: 100 },
    });
    await request(admin, access(a.id), 'POST');
    expect((await request(admin, `/admin/students/${student.id}`)).body).toMatchObject({
      student: { bookedCourseCount: 1, bookedRoundCount: 2 },
    });
    expect((await request(admin, '/admin/students?q=student')).body).toMatchObject({
      students: [{ bookedCourseCount: 1, bookedRoundCount: 2 }],
    });
    expect((await request(admin, access(b.id), 'DELETE')).body).toMatchObject({
      access: { hasAccess: false, status: 'CONFIRMED' },
    });
    expect((await request(student, `/rounds/${b.id}/sessions`)).status).toBe(403);
    expect(
      (await request(admin, `/admin/bookings?bookingState=ACCEPTED&roundId=${b.id}`)).body,
    ).toMatchObject({
      bookings: [{ id: String(paid.id), bookingState: 'ACCEPTED', hasAccess: false }],
    });
    expect((await request(admin, access(b.id), 'POST')).body).toMatchObject({
      access: { hasAccess: true, status: 'CONFIRMED' },
    });
    expect((await request(admin, '/admin/users')).body).toMatchObject({ pagination: { total: 3 } });
    expect((await request(admin, '/admin/users?role=ADMIN')).body).toMatchObject({
      users: [{ id: String(admin.id) }],
    });
    expect((await request(student, '/admin/users')).status).toBe(403);
    const detail = await request(admin, `/admin/users/${student.id}`);
    expect(detail.status).toBe(200);
    expect(JSON.stringify(detail.body)).not.toContain('passwordHash');
    expect((await request(admin, `/admin/users/${student.id}/courses`)).body).toMatchObject({
      courses: [{ id: String(courseId) }],
    });
  });

  it('converts a revoked manual grant into a paid booking exactly once', async () => {
    const r = await round(2);
    const path = `/rounds/${r.id}/bookings`;
    await request(admin, access(r.id), 'POST');
    expect((await request(student, path, 'POST')).status).toBe(409);
    await request(admin, access(r.id), 'DELETE');
    const previous = await prisma.booking.findFirstOrThrow({ where: { roundId: r.id } });
    await prisma.course.update({ where: { id: courseId }, data: { price: 235 } });
    const attempts = await Promise.all([
      request(student, path, 'POST'),
      request(student, path, 'POST'),
    ]);
    expect(attempts.map((a) => a.status).sort()).toEqual([201, 409]);
    expect(attempts.find((a) => a.status === 201)?.body).toMatchObject({
      booking: {
        id: String(previous.id),
        price: '235.00',
        status: 'PENDING_PAYMENT',
        hasAccess: false,
      },
    });
    expect(await prisma.booking.findUniqueOrThrow({ where: { id: previous.id } })).toMatchObject({
      accessChangedById: admin.id,
      accessChangedAt: previous.accessChangedAt,
      accessOverride: null,
    });
    await prisma.paymentMethod.create({
      data: { key: 'REBOOK', value: 'account', description: 'Transfer' },
    });
    const file = await prisma.file.create({
      data: {
        uploadedById: student.id,
        storageKey: 'payment-receipts/rebook',
        originalName: 'receipt.png',
      },
    });
    expect(
      (
        await request(student, `/bookings/${previous.id}/payment`, 'POST', {
          paymentMethodKey: 'REBOOK',
          receiptFileId: String(file.id),
        })
      ).status,
    ).toBe(200);
    expect(
      (await request(admin, `/admin/bookings/${previous.id}/approve`, 'POST', {})).body,
    ).toMatchObject({ booking: { status: 'CONFIRMED', hasAccess: true } });
  });

  it('limits corporate images to students with current access and admins', async () => {
    await prisma.course.update({ where: { id: courseId }, data: { type: 'CORPORATE_TRAINING' } });
    const r = await round();
    const image = await prisma.file.create({
      data: {
        uploadedById: admin.id,
        storageKey: 'course-images/private',
        originalName: 'private.png',
        courseImages: { create: { courseId } },
      },
    });
    const expected = { images: [{ downloadUrl: 'memory://download/course-images/private' }] };
    expect((await request(admin, '/courses?type=CORPORATE_TRAINING')).body).toMatchObject({
      courses: [expected],
    });
    expect((await request(admin, '/courses/' + courseId)).body).toMatchObject({ course: expected });
    expect((await api('/files/' + image.id + '/download', { redirect: 'manual' })).status).toBe(
      401,
    );
    const download = (user: Account) =>
      api(`/files/${image.id}/download`, { headers: user.headers, redirect: 'manual' });
    await request(admin, access(r.id), 'POST');
    expect((await download(student)).status).toBe(302);
    expect((await download(other)).status).toBe(403);
    await request(admin, access(r.id), 'DELETE');
    expect((await download(student)).status).toBe(403);
  });

  it('serializes concurrent grants and holds paid seats during manual cancellation review', async () => {
    const a = await round(),
      b = await round();
    const results = await Promise.all(
      [student, other].map((user) => request(admin, access(a.id, user), 'POST')),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const booking = await prisma.booking.create({
      data: { studentId: student.id, roundId: b.id, status: 'CONFIRMED', price: 100 },
    });
    const pending = await prisma.booking.create({
      data: { studentId: other.id, roundId: b.id, status: 'PENDING_REVIEW', price: 100 },
    });
    expect(
      (
        await request(student, `/bookings/${booking.id}/cancellation`, 'POST', {
          reason: 'Unavailable',
        })
      ).status,
    ).toBe(200);
    const approve = () => request(admin, `/admin/bookings/${pending.id}/approve`, 'POST', {});
    expect((await approve()).status).toBe(409);
    expect(
      (
        await request(admin, `/admin/bookings/${booking.id}/cancellation/complete`, 'POST', {
          decision: 'COMPLETE',
        })
      ).status,
    ).toBe(200);
    expect((await approve()).status).toBe(200);
  });

  it('permanently deletes a course after its empty rounds are cancelled', async () => {
    const a = await round(),
      b = await round();
    const cancel = (id: bigint) =>
      request(admin, `/admin/rounds/${id}/cancel`, 'POST', { reason: 'Closing' });
    expect((await cancel(a.id)).status).toBe(200);
    expect((await request(admin, `/courses/${courseId}`, 'DELETE')).status).toBe(409);
    expect((await cancel(b.id)).status).toBe(200);
    expect((await request(admin, `/courses/${courseId}`, 'DELETE')).status).toBe(204);
    expect(await prisma.course.findUnique({ where: { id: courseId } })).toBeNull();
    expect(await prisma.courseRound.count({ where: { courseId } })).toBe(0);
  });

  it('requires round cancellation and manual refund confirmation before course deletion', async () => {
    const r = await round();
    const booking = await prisma.booking.create({
      data: { studentId: student.id, roundId: r.id, status: 'CONFIRMED', price: 100 },
    });
    const remove = () => request(admin, `/courses/${courseId}`, 'DELETE');
    const cancel = (refundsCompleted: boolean) =>
      request(admin, `/admin/rounds/${r.id}/cancel`, 'POST', {
        reason: 'Rescheduling',
        refundsCompleted,
      });
    expect((await remove()).status).toBe(409);
    expect((await cancel(false)).body).toMatchObject({ error: 'REFUNDS_REQUIRED' });
    expect((await cancel(true)).body).toMatchObject({ round: { availability: 'CANCELLED' } });
    expect((await request(admin, access(r.id), 'POST')).status).toBe(404);
    expect((await request(other, `/rounds/${r.id}/bookings`, 'POST')).status).toBe(409);
    expect((await remove()).status).toBe(204);
    expect((await request(admin, `/courses/${courseId}`)).status).toBe(404);
    expect((await request(admin, '/courses?archived=null')).body).toMatchObject({ courses: [] });
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).status).toBe(
      'CANCELLED',
    );
  });

  it('blocks future recordings and returns Arabic validation errors', async () => {
    const r = await round(2, -1);
    expect(
      (
        await request(admin, `/rounds/${r.id}/sessions`, 'POST', {
          title: 'Next',
          sessionDate: date(1).toISOString(),
          recordingUrl: 'https://video.example.com',
        })
      ).status,
    ).toBe(400);
    expect(
      (await request(admin, `/admin/rounds/${r.id}/cancel`, 'POST', { reason: 'Started' })).status,
    ).toBe(409);
    const weak = await api('/auth/register', {
      method: 'POST',
      headers: { 'accept-language': 'ar-EG,en;q=0.5' },
      body: JSON.stringify({
        name: 'A',
        phone: '555',
        email: 'weak@example.com',
        password: 'short',
      }),
    });
    expect(weak.status).toBe(400);
    expect(weak.headers.get('content-language')).toBe('ar');
    expect(weak.body).toMatchObject({ message: expect.stringMatching(/[ا-ي]/) });
  });
});
