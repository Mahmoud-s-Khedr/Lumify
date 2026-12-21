import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requireAdmin, requireUser } from '../../common/authorization/auth.js';
import { zodSchema } from '../../common/documentation/zod-schema.js';
import { AppError } from '../../common/errors/app-error.js';
import { parseRequest } from '../../common/validation/request.js';
import { objectStorage } from '../../infrastructure/r2/storage.js';
import { publicCourse } from './presenter.js';
import {
  courseParamsSchema,
  createCourseSchema,
  listCoursesSchema,
  updateCourseSchema,
} from './schemas.js';
import {
  createCourse,
  deleteCourse,
  findCourse,
  findCourseRatings,
  listCourses,
  updateCourse,
} from './service.js';

async function isCatalogAdmin(request: FastifyRequest, restricted: boolean) {
  if (restricted) {
    await requireAdmin(request);
    return true;
  }
  return request.headers.authorization ? (await requireUser(request)).role === 'ADMIN' : false;
}

export async function courseRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/courses',
    {
      schema: {
        tags: ['Courses'],
        summary: 'List courses in the catalogue',
        description:
          'archived=false or omitted lists regular courses publicly. Corporate training requires admin access. archived=true lists archived courses and archived=null lists all courses; both require administrator access.',
        querystring: zodSchema(listCoursesSchema),
      },
    },
    async (request) => {
      const query = parseRequest(listCoursesSchema, request.query);
      const admin = await isCatalogAdmin(
        request,
        query.archived === 'true' ||
          query.archived === 'null' ||
          query.type === 'CORPORATE_TRAINING',
      );
      const result = await listCourses({
        ...query,
        type: admin ? query.type : 'COURSE',
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 20,
      });
      return {
        courses: await Promise.all(
          result.courses.map((course) =>
            publicCourse(course, result.ratings.get(course.id), admin),
          ),
        ),
        pagination: { page: result.page, pageSize: result.pageSize, total: result.total },
      };
    },
  );

  app.get(
    '/courses/:id',
    {
      schema: {
        tags: ['Courses'],
        summary: 'Get course details',
        params: zodSchema(courseParamsSchema),
      },
    },
    async (request) => {
      const params = parseRequest(courseParamsSchema, request.params);
      const course = await findCourse(BigInt(params.id));
      if (!course) throw new AppError(404, 'Course was not found.', 'COURSE_NOT_FOUND');
      const admin = await isCatalogAdmin(
        request,
        course.archived || course.type === 'CORPORATE_TRAINING',
      );
      const ratings = await findCourseRatings([course.id]);
      return {
        course: await publicCourse(course, ratings.get(course.id), admin),
      };
    },
  );

  app.post(
    '/courses',
    {
      schema: {
        tags: ['Courses'],
        summary: 'Create a course',
        body: zodSchema(createCourseSchema),
      },
    },
    async (request, reply) => {
      const identity = await requireAdmin(request);
      const body = parseRequest(createCourseSchema, request.body);
      const course = await createCourse(body, BigInt(identity.sub));
      return reply.code(201).send({ course: await publicCourse(course, undefined, true) });
    },
  );

  app.patch(
    '/courses/:id',
    {
      schema: {
        tags: ['Courses'],
        summary: 'Update or archive a course',
        params: zodSchema(courseParamsSchema),
        body: zodSchema(updateCourseSchema),
      },
    },
    async (request) => {
      const identity = await requireAdmin(request);
      const params = parseRequest(courseParamsSchema, request.params);
      const body = parseRequest(updateCourseSchema, request.body);
      const course = await updateCourse(BigInt(params.id), body, BigInt(identity.sub));
      return { course: await publicCourse(course, undefined, true) };
    },
  );

  app.delete(
    '/courses/:id',
    {
      schema: {
        tags: ['Courses'],
        summary: 'Delete a course after cancelling its future rounds',
        params: zodSchema(courseParamsSchema),
      },
    },
    async (request, reply) => {
      await requireAdmin(request);
      const params = parseRequest(courseParamsSchema, request.params);
      const orphanedFiles = await deleteCourse(BigInt(params.id));
      await Promise.all(orphanedFiles.map((file) => objectStorage().delete(file.storageKey)));
      return reply.code(204).send();
    },
  );
}
