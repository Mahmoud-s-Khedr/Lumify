import { randomUUID } from 'node:crypto';

import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app/app.js';
import { prisma } from '../src/infrastructure/database/prisma.js';
import { setTestObject } from '../src/infrastructure/r2/storage.js';
import { deleteFileIfOrphaned } from '../src/modules/rounds/service.js';

describe('Instructor profiles and course types', () => {
  let app: FastifyInstance;
  let adminId: bigint;
  let studentId: bigint;
  let adminHeaders: { authorization: string };
  let studentHeaders: { authorization: string };

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });
  beforeEach(async () => {
    const admin = await prisma.user.create({
      data: {
        name: 'Admin',
        email: 'instructor-admin@example.com',
        passwordHash: 'unused',
        role: 'ADMIN',
        emailVerified: true,
      },
    });
    const student = await prisma.user.create({
      data: {
        name: 'Student',
        email: 'instructor-student@example.com',
        passwordHash: 'unused',
        phone: '01000000000',
        emailVerified: true,
      },
    });
    adminId = admin.id;
    studentId = student.id;
    adminHeaders = {
      authorization: `Bearer ${app.jwt.sign({ sub: String(admin.id), role: 'ADMIN', email: admin.email })}`,
    };
    studentHeaders = {
      authorization: `Bearer ${app.jwt.sign({ sub: String(student.id), role: 'STUDENT', email: student.email })}`,
    };
  });
  afterEach(async () => {
    await prisma.courseReview.deleteMany();
    await prisma.booking.deleteMany();
    await prisma.session.deleteMany();
    await prisma.roundMaterial.deleteMany();
    await prisma.courseRound.deleteMany();
    await prisma.courseImage.deleteMany();
    await prisma.course.deleteMany();
    await prisma.instructor.deleteMany();
    await prisma.file.deleteMany();
    await prisma.user.deleteMany();
  });
  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  async function request(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    payload?: unknown,
    headers = adminHeaders,
  ) {
    const response = await app.inject({
      method,
      url,
      headers: payload === undefined ? headers : { ...headers, 'content-type': 'application/json' },
      payload: payload === undefined ? undefined : JSON.stringify(payload),
    });
    return {
      status: response.statusCode,
      body: response.statusCode === 204 ? null : response.json(),
    };
  }
  async function profile(name = 'Ada') {
    const response = await request('POST', '/admin/instructors', { name });
    expect(response.status).toBe(201);
    return response.body.instructor;
  }
  async function upload() {
    const response = await request('POST', '/files/uploads', {
      kind: 'INSTRUCTOR_IMAGE',
      originalName: 'photo.webp',
      mimeType: 'image/webp',
    });
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      storageKey: expect.stringMatching(/^instructor-images\//),
      maxSizeBytes: 2 * 1024 * 1024,
    });
    return {
      kind: 'INSTRUCTOR_IMAGE',
      originalName: 'photo.webp',
      mimeType: 'image/webp',
      storageKey: response.body.storageKey,
    };
  }

  it('enforces admin access on every instructor endpoint and supports optional, cleared, and missing profiles', async () => {
    const instructor = await profile('  Ada  ');
    expect(instructor).toMatchObject({
      id: expect.any(String),
      name: 'Ada',
      image: null,
      descriptionMd: null,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
    for (const headers of [{}, studentHeaders]) {
      for (const [method, url, payload] of [
        ['GET', '/admin/instructors', undefined],
        ['POST', '/admin/instructors', { name: 'No' }],
        ['GET', `/admin/instructors/${instructor.id}`, undefined],
        ['PATCH', `/admin/instructors/${instructor.id}`, { name: 'No' }],
        ['DELETE', `/admin/instructors/${instructor.id}`, undefined],
      ] as const)
        expect((await request(method, url, payload, headers)).status).toBe(
          'authorization' in headers ? 403 : 401,
        );
    }
    for (const name of ['', '   ', 'a'.repeat(256)])
      expect((await request('POST', '/admin/instructors', { name })).status).toBe(400);
    expect((await request('PATCH', `/admin/instructors/${instructor.id}`, {})).status).toBe(400);
    const markdown = '# About\n\n**Teacher** <b>raw</b>';
    expect(
      (await request('PATCH', `/admin/instructors/${instructor.id}`, { descriptionMd: markdown }))
        .body.instructor.descriptionMd,
    ).toBe(markdown);
    expect(
      (await request('PATCH', `/admin/instructors/${instructor.id}`, { name: 'Ada Lovelace' })).body
        .instructor.descriptionMd,
    ).toBe(markdown);
    expect(
      (await request('PATCH', `/admin/instructors/${instructor.id}`, { descriptionMd: null })).body
        .instructor.descriptionMd,
    ).toBeNull();
    expect((await request('GET', `/admin/instructors/${instructor.id}`)).body.instructor.name).toBe(
      'Ada Lovelace',
    );
    expect((await request('DELETE', `/admin/instructors/${instructor.id}`)).status).toBe(204);
    for (const method of ['GET', 'PATCH', 'DELETE'] as const)
      expect(
        (
          await request(
            method,
            `/admin/instructors/${instructor.id}`,
            method === 'PATCH' ? { name: 'Missing' } : undefined,
          )
        ).status,
      ).toBe(404);
  });

  it('allows duplicate names, searches case-insensitively, and paginates with stable ID ties', async () => {
    const first = await profile('Ada');
    const second = await profile('ADA');
    await profile('Grace');
    await prisma.instructor.updateMany({ data: { createdAt: new Date('2026-01-01') } });
    const page = await request('GET', '/admin/instructors?q=ada&pageSize=1&page=2');
    expect(page.body).toMatchObject({
      instructors: [{ id: first.id }],
      pagination: { page: 2, pageSize: 1, total: 2 },
    });
    const all = await request('GET', '/admin/instructors?q=AdA');
    expect(all.body.instructors.map((i: { id: string }) => i.id)).toEqual([second.id, first.id]);
    expect(all.body.pagination.pageSize).toBe(20);
    expect((await request('GET', '/admin/instructors?pageSize=101')).status).toBe(400);
  });

  it('lists instructor profiles publicly without authentication and supports search and pagination', async () => {
    const first = await profile('Ada');
    const second = await profile('ADA');
    await profile('Grace');
    await prisma.instructor.updateMany({ data: { createdAt: new Date('2026-01-01') } });

    for (const headers of [{}, studentHeaders]) {
      const page = await request('GET', '/instructors?q=ada&pageSize=1&page=2', undefined, headers);
      expect(page.status).toBe(200);
      expect(page.body).toMatchObject({
        instructors: [{ id: first.id, name: 'Ada' }],
        pagination: { page: 2, pageSize: 1, total: 2 },
      });
    }

    const all = await request('GET', '/instructors?q=AdA', undefined, {});
    expect(all.status).toBe(200);
    expect(all.body.instructors.map((i: { id: string }) => i.id)).toEqual([second.id, first.id]);
    expect(all.body.pagination.pageSize).toBe(20);
    expect((await request('GET', '/instructors?pageSize=101', undefined, {})).status).toBe(400);

    const openapi = (await request('GET', '/docs/json', undefined, {})).body;
    expect(openapi.paths['/instructors'].get.security).toBeUndefined();
    expect(
      openapi.paths['/instructors'].get.responses['200'].content['application/json'].schema
        .properties,
    ).toHaveProperty('instructors');
  });

  it('validates uploads and assignment ownership, makes attached images public, and retains detached files', async () => {
    const input = await upload();
    for (const url of ['/files/uploads', '/files/uploads/complete'])
      expect((await request('POST', url, input, studentHeaders)).status).toBe(403);
    expect(
      (await request('POST', '/files/uploads', { ...input, mimeType: 'image/gif' })).status,
    ).toBe(400);
    expect(
      (
        await request('POST', '/files/uploads/complete', {
          ...input,
          storageKey: `course-images/${randomUUID()}`,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await request('POST', '/files/uploads/complete', {
          ...input,
          storageKey: `instructor-images/${randomUUID()}`,
        })
      ).body.error,
    ).toBe('UPLOAD_NOT_FOUND');
    setTestObject(input.storageKey, { sizeBytes: 1n, mimeType: 'image/png' });
    expect((await request('POST', '/files/uploads/complete', input)).body.error).toBe(
      'INVALID_FILE_TYPE',
    );
    setTestObject(input.storageKey, { sizeBytes: 0n, mimeType: input.mimeType });
    expect((await request('POST', '/files/uploads/complete', input)).body.error).toBe('EMPTY_FILE');
    setTestObject(input.storageKey, {
      sizeBytes: 2n * 1024n * 1024n + 1n,
      mimeType: input.mimeType,
    });
    expect((await request('POST', '/files/uploads/complete', input)).body.error).toBe(
      'FILE_TOO_LARGE',
    );
    setTestObject(input.storageKey, { sizeBytes: 2n * 1024n * 1024n, mimeType: input.mimeType });
    const completed = await request('POST', '/files/uploads/complete', input);
    expect(completed.status).toBe(201);
    const fileId = completed.body.file.id;
    const image = await prisma.file.findUniqueOrThrow({ where: { id: BigInt(fileId) } });
    for (const overrides of [
      { uploadedById: studentId },
      { storageKey: `course-images/${randomUUID()}` },
      { sizeBytes: null },
      { sizeBytes: 0n },
      { sizeBytes: 2097153n },
      { mimeType: 'image/gif' },
    ]) {
      const invalid = await prisma.file.create({
        data: {
          storageKey: `instructor-images/${randomUUID()}`,
          originalName: 'invalid',
          mimeType: image.mimeType,
          sizeBytes: image.sizeBytes,
          uploadedById: adminId,
          ...overrides,
        },
      });
      expect(
        (
          await request('POST', '/admin/instructors', {
            name: 'Bad',
            imageFileId: String(invalid.id),
          })
        ).body.error,
      ).toBe('INVALID_INSTRUCTOR_IMAGE');
    }
    expect(
      (await request('POST', '/admin/instructors', { name: 'Bad', imageFileId: '999999999' }))
        .status,
    ).toBe(400);
    const attached = await request('POST', '/admin/instructors', {
      name: 'Photo',
      imageFileId: fileId,
    });
    const id = attached.body.instructor.id;
    expect(attached.body.instructor.image).toEqual(completed.body.file);
    expect((await app.inject(`/files/${fileId}/download`)).statusCode).toBe(302);
    expect(await deleteFileIfOrphaned(BigInt(fileId))).toBeNull();
    const replacementInput = await upload();
    const replacement = await request('POST', '/files/uploads/complete', replacementInput);
    const replacementId = replacement.body.file.id;
    expect(
      (await request('PATCH', `/admin/instructors/${id}`, { imageFileId: replacementId })).body
        .instructor.image.id,
    ).toBe(replacementId);
    expect((await app.inject(`/files/${fileId}/download`)).statusCode).toBe(401);
    expect(await prisma.file.findUnique({ where: { id: BigInt(fileId) } })).not.toBeNull();
    expect(
      (await request('PATCH', `/admin/instructors/${id}`, { imageFileId: null })).body.instructor
        .image,
    ).toBeNull();
    await request('PATCH', `/admin/instructors/${id}`, { imageFileId: replacementId });
    await request('DELETE', `/admin/instructors/${id}`);
    expect((await app.inject(`/files/${replacementId}/download`)).statusCode).toBe(401);
    expect(await prisma.file.findUnique({ where: { id: BigInt(replacementId) } })).not.toBeNull();
    // Course deletion must also retain an instructor image referenced by another entity.
    const retained = await request('POST', '/admin/instructors', {
      name: 'Shared',
      imageFileId: fileId,
    });
    const course = await prisma.course.create({
      data: { title: 'Shared file', price: 0, images: { create: { fileId: BigInt(fileId) } } },
    });
    expect((await request('DELETE', `/courses/${course.id}`)).status).toBe(204);
    expect(
      (await request('GET', `/admin/instructors/${retained.body.instructor.id}`)).body.instructor
        .image.id,
    ).toBe(fileId);
  });

  it('replaces assignments atomically, defaults the course type, and preserves courses on instructor deletion', async () => {
    const first = await profile();
    const second = await profile('Grace');
    const created = await request('POST', '/courses', {
      title: 'Training',
      price: 75,
      instructorIds: [second.id, first.id],
    });
    expect(created.status).toBe(201);
    const courseId = created.body.course.id;
    expect(created.body.course.type).toBe('COURSE');
    expect(created.body.course.instructors.map((i: { id: string }) => i.id)).toEqual([
      first.id,
      second.id,
    ]);
    const patch = (payload: unknown) => request('PATCH', `/courses/${courseId}`, payload);
    for (const ids of [[first.id, first.id], ['999999999'], [first.id, `0${first.id}`]]) {
      expect(
        (await patch({ title: 'Must roll back', type: 'CORPORATE_TRAINING', instructorIds: ids }))
          .status,
      ).toBe(400);
      expect(
        (await request('POST', '/courses', { title: 'Invalid', price: 0, instructorIds: ids }))
          .status,
      ).toBe(400);
    }
    expect((await request('GET', `/courses/${courseId}`)).body.course).toMatchObject({
      title: 'Training',
      type: 'COURSE',
      instructors: [{ id: first.id }, { id: second.id }],
    });
    expect((await patch({ type: 'CORPORATE_TRAINING' })).body.course.instructors).toHaveLength(2);
    expect((await patch({ instructorIds: [second.id] })).body.course.instructors).toEqual([
      expect.objectContaining({ id: second.id }),
    ]);
    expect((await patch({ instructorIds: [] })).body.course.instructors).toEqual([]);
    await patch({ instructorIds: [first.id, second.id] });
    await request('DELETE', `/admin/instructors/${first.id}`);
    expect((await request('GET', `/courses/${courseId}`)).body.course.instructors).toEqual([
      expect.objectContaining({ id: second.id }),
    ]);
    await request('DELETE', `/admin/instructors/${second.id}`);
    expect((await request('GET', `/courses/${courseId}`)).body.course.instructors).toEqual([]);
    expect(
      (await request('POST', '/courses', { title: 'Unassigned', price: 0 })).body.course,
    ).toMatchObject({ type: 'COURSE', instructors: [] });
    expect((await patch({ type: 'INVALID' })).status).toBe(400);
  });

  it('combines catalogue filters before pagination and serializes profiles in every student response', async () => {
    const unassignedProfile = await profile();
    const completed = await request('POST', '/files/uploads/complete', await upload());
    const instructor = (
      await request('PATCH', `/admin/instructors/${unassignedProfile.id}`, {
        imageFileId: completed.body.file.id,
      })
    ).body.instructor;
    const createCourse = async (title: string, type = 'CORPORATE_TRAINING', archived = false) => {
      const created = await request('POST', '/courses', {
        title,
        type,
        price: 90,
        instructorIds: [instructor.id],
      });
      if (archived) await request('PATCH', `/courses/${created.body.course.id}`, { archived });
      return created.body.course;
    };
    const enrolled = await createCourse('Search enrolled');
    const recommended = await createCourse('Search recommended');
    await createCourse('Other corporate');
    await createCourse('Search ordinary', 'COURSE');
    await createCourse('Search archived', 'CORPORATE_TRAINING', true);
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const round = await prisma.courseRound.create({
      data: { courseId: BigInt(enrolled.id), startDate: today, endDate: today, capacity: 5 },
    });
    await prisma.booking.create({
      data: { studentId, roundId: round.id, price: 90, status: 'CONFIRMED' },
    });
    await prisma.courseReview.create({
      data: {
        courseId: BigInt(enrolled.id),
        studentId,
        rating: 5,
        comment: 'Great',
        status: 'APPROVED',
      },
    });
    await prisma.session.create({
      data: {
        roundId: round.id,
        title: 'Recording',
        sessionDate: new Date(Date.now() - 3600000),
        recordingUrl: 'https://example.com/video',
      },
    });
    const filtered = await request(
      'GET',
      `/courses?type=CORPORATE_TRAINING&instructorId=${instructor.id}&q=search&minRating=4&pageSize=1`,
    );
    expect(filtered.body).toMatchObject({
      courses: [{ id: enrolled.id, type: 'CORPORATE_TRAINING', instructors: [instructor] }],
      pagination: { total: 1 },
    });
    expect(
      (
        await request(
          'GET',
          `/courses?type=CORPORATE_TRAINING&instructorId=${instructor.id}&q=search`,
        )
      ).body.pagination.total,
    ).toBe(2);
    expect(
      (
        await request(
          'GET',
          `/courses?type=CORPORATE_TRAINING&instructorId=${instructor.id}&q=search&archived=null`,
        )
      ).body.pagination.total,
    ).toBe(3);
    const expected = { type: 'CORPORATE_TRAINING', instructors: [instructor] };
    expect(
      (await request('GET', '/student/courses', undefined, studentHeaders)).body.courses[0],
    ).toMatchObject(expected);
    expect(
      (await request('GET', `/student/rounds/${round.id}`, undefined, studentHeaders)).body.course,
    ).toMatchObject(expected);
    const dashboard = (await request('GET', '/student/dashboard', undefined, studentHeaders)).body;
    expect(dashboard.myRounds[0]).toMatchObject(expected);
    expect(
      dashboard.recommendedCourses.find((c: { id: string }) => c.id === recommended.id),
    ).toBeUndefined();
    expect(dashboard.recentRecordings[0].round.course).toMatchObject(expected);
    const openapi = (await request('GET', '/docs/json')).body;
    expect(openapi.components.schemas.Course.properties).toHaveProperty('instructors');
    expect(openapi.paths['/admin/instructors'].post.security).toEqual([{ bearerAuth: [] }]);
    expect(
      openapi.paths['/student/dashboard'].get.responses['200'].content['application/json'].schema
        .properties.myRounds.items.properties,
    ).toHaveProperty('type');
  });
});
