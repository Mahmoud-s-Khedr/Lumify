import type { FastifyInstance } from 'fastify';

import { requireAdmin } from '../../common/authorization/auth.js';
import { zodSchema } from '../../common/documentation/zod-schema.js';
import { parseRequest } from '../../common/validation/request.js';
import { publicInstructor } from './presenter.js';
import {
  createInstructorSchema,
  updateInstructorSchema,
  instructorParamsSchema,
  listInstructorsSchema,
} from './schemas.js';
import {
  createInstructor,
  updateInstructor,
  deleteInstructor,
  findInstructor,
  listInstructors,
} from './service.js';

export async function instructorRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/instructors',
    {
      schema: {
        tags: ['Instructors'],
        summary: 'List instructor profiles publicly',
        querystring: zodSchema(listInstructorsSchema),
      },
    },
    async (request) => {
      const query = parseRequest(listInstructorsSchema, request.query);
      const result = await listInstructors({
        ...query,
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 20,
      });
      return {
        instructors: result.instructors.map(publicInstructor),
        pagination: result.pagination,
      };
    },
  );
  app.post(
    '/admin/instructors',
    {
      schema: {
        tags: ['Instructors'],
        summary: 'Create an instructor profile',
        body: zodSchema(createInstructorSchema),
      },
    },
    async (request, reply) => {
      const identity = await requireAdmin(request);
      const instructor = await createInstructor(
        parseRequest(createInstructorSchema, request.body),
        BigInt(identity.sub),
      );
      return reply.code(201).send({ instructor: publicInstructor(instructor) });
    },
  );
  app.get(
    '/admin/instructors',
    {
      schema: {
        tags: ['Instructors'],
        summary: 'List instructor profiles',
        querystring: zodSchema(listInstructorsSchema),
      },
    },
    async (request) => {
      await requireAdmin(request);
      const query = parseRequest(listInstructorsSchema, request.query);
      const result = await listInstructors({
        ...query,
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 20,
      });
      return {
        instructors: result.instructors.map(publicInstructor),
        pagination: result.pagination,
      };
    },
  );
  app.get(
    '/admin/instructors/:id',
    {
      schema: {
        tags: ['Instructors'],
        summary: 'Get an instructor profile',
        params: zodSchema(instructorParamsSchema),
      },
    },
    async (request) => {
      await requireAdmin(request);
      const { id } = parseRequest(instructorParamsSchema, request.params);
      return { instructor: publicInstructor(await findInstructor(BigInt(id))) };
    },
  );
  app.patch(
    '/admin/instructors/:id',
    {
      schema: {
        tags: ['Instructors'],
        summary: 'Update an instructor profile',
        params: zodSchema(instructorParamsSchema),
        body: zodSchema(updateInstructorSchema),
      },
    },
    async (request) => {
      const identity = await requireAdmin(request);
      const { id } = parseRequest(instructorParamsSchema, request.params);
      return {
        instructor: publicInstructor(
          await updateInstructor(
            BigInt(id),
            parseRequest(updateInstructorSchema, request.body),
            BigInt(identity.sub),
          ),
        ),
      };
    },
  );
  app.delete(
    '/admin/instructors/:id',
    {
      schema: {
        tags: ['Instructors'],
        summary: 'Delete an instructor and its course assignments',
        params: zodSchema(instructorParamsSchema),
      },
    },
    async (request, reply) => {
      await requireAdmin(request);
      const { id } = parseRequest(instructorParamsSchema, request.params);
      await deleteInstructor(BigInt(id));
      return reply.code(204).send();
    },
  );
}
