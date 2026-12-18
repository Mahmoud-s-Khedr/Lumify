import type { CommunityOptions } from '../communities/socket.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAdmin } from '../../common/authorization/auth.js';
import { zodSchema } from '../../common/documentation/zod-schema.js';
import { parseRequest } from '../../common/validation/request.js';
import { listStudentsQuerySchema } from '../admin-students/schemas.js';
import { getUser, listUsers, setRoundAccess, userCourses } from './service.js';

const querySchema = listStudentsQuerySchema.extend({
  role: z.enum(['STUDENT', 'ADMIN']).optional(),
});
const id = z.string().regex(/^\d{1,18}$/);
const userParams = z.object({ id });
const accessParams = userParams.extend({ roundId: id });

export async function adminUserRoutes(app: FastifyInstance, { joinCommunity }: CommunityOptions) {
  const tags = ['Admin users'];
  app.get(
    '/admin/users',
    { schema: { tags, summary: 'List all accounts', querystring: zodSchema(querySchema) } },
    async (request) => {
      await requireAdmin(request);
      const { q, page, pageSize, role } = parseRequest(querySchema, request.query);
      return listUsers(page ?? 1, pageSize ?? 20, q, role);
    },
  );
  app.get(
    '/admin/users/:id',
    { schema: { tags, summary: 'Get account details', params: zodSchema(userParams) } },
    async (request) => {
      await requireAdmin(request);
      return { user: await getUser(BigInt(parseRequest(userParams, request.params).id)) };
    },
  );
  app.get(
    '/admin/users/:id/courses',
    {
      schema: {
        tags,
        summary: 'List course history and access by round',
        params: zodSchema(userParams),
      },
    },
    async (request) => {
      await requireAdmin(request);
      return { courses: await userCourses(BigInt(parseRequest(userParams, request.params).id)) };
    },
  );
  for (const method of ['POST', 'DELETE'] as const) {
    app.route({
      method,
      url: '/admin/users/:id/rounds/:roundId/access',
      schema: {
        tags,
        summary:
          method === 'POST'
            ? 'Grant round access'
            : 'Revoke round access without refunding payment',
        params: zodSchema(accessParams),
      },
      async handler(request) {
        const admin = await requireAdmin(request);
        const params = parseRequest(accessParams, request.params);
        const studentId = BigInt(params.id);
        const { access, courseId } = await setRoundAccess(
          studentId,
          BigInt(params.roundId),
          BigInt(admin.sub),
          method === 'POST',
        );
        if (access.hasAccess) joinCommunity(studentId, courseId);
        return { access };
      },
    });
  }
}
