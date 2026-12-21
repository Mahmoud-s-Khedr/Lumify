import type { FastifyInstance } from 'fastify';
import { optionalUser, requireAdmin } from '../../common/authorization/auth.js';
import { zodSchema } from '../../common/documentation/zod-schema.js';
import { parseRequest } from '../../common/validation/request.js';
import {
  applicationParams,
  applicationQuery,
  applicationInput,
  applicationUpdate,
} from './schemas.js';
import { getApplication, listApplications, submitApplication } from './service.js';

export async function corporateRoutes(app: FastifyInstance) {
  const tags = ['Corporate applications'];
  app.post(
    '/corporate-applications',
    {
      schema: {
        tags,
        summary: 'Apply for general corporate training with an optional CORPORATE_REFERENCE upload',
        body: zodSchema(applicationInput),
      },
    },
    async (request, reply) => {
      const user = await optionalUser(request);
      return reply.code(201).send({
        application: await submitApplication(
          user ? BigInt(user.sub) : null,
          parseRequest(applicationInput, request.body),
        ),
      });
    },
  );
  app.get(
    '/admin/corporate-applications',
    {
      schema: {
        tags,
        summary: 'List corporate applications',
        querystring: zodSchema(applicationQuery),
      },
    },
    async (request) => {
      await requireAdmin(request);
      const query = parseRequest(applicationQuery, request.query);
      return listApplications({ ...query, page: query.page ?? 1, pageSize: query.pageSize ?? 20 });
    },
  );
  const params = zodSchema(applicationParams);
  app.get(
    '/admin/corporate-applications/:id',
    { schema: { tags, params, summary: 'Get a corporate application' } },
    async (request) => {
      await requireAdmin(request);
      return {
        application: await getApplication(
          BigInt(parseRequest(applicationParams, request.params).id),
        ),
      };
    },
  );
  app.patch(
    '/admin/corporate-applications/:id',
    {
      schema: {
        tags,
        params,
        summary: 'Resolve or reopen a corporate application',
        body: zodSchema(applicationUpdate),
      },
    },
    async (request) => {
      await requireAdmin(request);
      return {
        application: await getApplication(
          BigInt(parseRequest(applicationParams, request.params).id),
          parseRequest(applicationUpdate, request.body),
        ),
      };
    },
  );
}
