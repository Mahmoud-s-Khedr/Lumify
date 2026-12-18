import type { FastifyInstance, FastifyRequest } from 'fastify';

import { requireAdmin, requireUser } from '../../common/authorization/auth.js';
import { zodSchema } from '../../common/documentation/zod-schema.js';
import { AppError } from '../../common/errors/app-error.js';
import { parseRequest } from '../../common/validation/request.js';
import { objectStorage } from '../../infrastructure/r2/storage.js';
import { publicMaterial, publicRound } from './presenter.js';
import {
  cancelRoundSchema,
  courseParamsSchema,
  createMaterialSchema,
  createRoundSchema,
  listRoundsQuerySchema,
  materialParamsSchema,
  occurrenceParamsSchema,
  occurrenceValuesSchema,
  replaceScheduleModeSchema,
  roundParamsSchema,
  scheduleParamsSchema,
  scheduleValuesSchema,
  updateMaterialSchema,
  updateOccurrenceSchema,
  updateRoundSchema,
  updateScheduleSchema,
} from './schemas.js';
import {
  cancelRound,
  createMaterial,
  createOccurrence,
  createRound,
  createSchedule,
  deleteFileIfOrphaned,
  deleteMaterial,
  deleteOccurrence,
  deleteRound,
  deleteSchedule,
  findCourseForRounds,
  findRound,
  findRoundForMaterials,
  hasMaterialAccess,
  listCourseRounds,
  listMaterials,
  replaceScheduleMode,
  updateMaterial,
  updateOccurrence,
  updateRound,
  updateSchedule,
} from './service.js';

async function requireVisibleRound(request: FastifyRequest, id: bigint) {
  const round = await findRound(id);
  if (!round) throw new AppError(404, 'Round was not found.', 'ROUND_NOT_FOUND');
  if (round.cancelledAt || round.course.archived || round.course.type === 'CORPORATE_TRAINING')
    await requireAdmin(request);
  return round;
}

async function requireMaterialAccess(request: FastifyRequest, roundId: bigint): Promise<void> {
  const identity = await requireUser(request);
  if (identity.role === 'ADMIN') return;
  if (!(await hasMaterialAccess(roundId, BigInt(identity.sub))))
    throw new AppError(
      403,
      'You need access to this round to view its materials.',
      'MATERIAL_ACCESS_FORBIDDEN',
    );
}

export async function roundRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/courses/:courseId/rounds',
    {
      schema: {
        tags: ['Rounds'],
        summary: 'List bookable rounds for a course',
        params: zodSchema(courseParamsSchema),
        querystring: zodSchema(listRoundsQuerySchema),
      },
    },
    async (request) => {
      const params = parseRequest(courseParamsSchema, request.params);
      const query = parseRequest(listRoundsQuerySchema, request.query);
      if (query.includeUnavailable) await requireAdmin(request);
      const course = await findCourseForRounds(BigInt(params.courseId));
      if (!course) throw new AppError(404, 'Course was not found.', 'COURSE_NOT_FOUND');
      if (course.archived || course.type === 'CORPORATE_TRAINING') await requireAdmin(request);
      const rounds = await listCourseRounds(
        BigInt(params.courseId),
        Boolean(query.includeUnavailable),
      );
      return { rounds: rounds.map(publicRound) };
    },
  );

  app.get(
    '/rounds/:id',
    {
      schema: {
        tags: ['Rounds'],
        summary: 'Get round details and its timetable',
        params: zodSchema(roundParamsSchema),
      },
    },
    async (request) => {
      const params = parseRequest(roundParamsSchema, request.params);
      return { round: publicRound(await requireVisibleRound(request, BigInt(params.id))) };
    },
  );

  app.post(
    '/courses/:courseId/rounds',
    {
      schema: {
        tags: ['Rounds'],
        summary: 'Create a course round with a weekly or custom timetable',
        params: zodSchema(courseParamsSchema),
        body: zodSchema(createRoundSchema),
      },
    },
    async (request, reply) => {
      await requireAdmin(request);
      const params = parseRequest(courseParamsSchema, request.params);
      const body = parseRequest(createRoundSchema, request.body);
      const round = await createRound(BigInt(params.courseId), body);
      return reply.code(201).send({ round: publicRound(round) });
    },
  );

  app.patch(
    '/rounds/:id',
    {
      schema: {
        tags: ['Rounds'],
        summary: 'Update round dates and capacity before enrollment',
        params: zodSchema(roundParamsSchema),
        body: zodSchema(updateRoundSchema),
      },
    },
    async (request) => {
      await requireAdmin(request);
      const params = parseRequest(roundParamsSchema, request.params);
      const body = parseRequest(updateRoundSchema, request.body);
      return { round: publicRound(await updateRound(BigInt(params.id), body)) };
    },
  );

  app.post(
    '/admin/rounds/:id/cancel',
    {
      schema: {
        tags: ['Rounds'],
        summary: 'Cancel an upcoming round after manual refunds',
        params: zodSchema(roundParamsSchema),
        body: zodSchema(cancelRoundSchema),
      },
    },
    async (request) => {
      await requireAdmin(request);
      const { id } = parseRequest(roundParamsSchema, request.params);
      const { reason, refundsCompleted } = parseRequest(cancelRoundSchema, request.body);
      return {
        round: publicRound(await cancelRound(BigInt(id), reason, refundsCompleted ?? false)),
      };
    },
  );
  app.delete(
    '/rounds/:id',
    {
      schema: {
        tags: ['Rounds'],
        summary: 'Delete a round that has no bookings',
        params: zodSchema(roundParamsSchema),
      },
    },
    async (request, reply) => {
      await requireAdmin(request);
      const params = parseRequest(roundParamsSchema, request.params);
      const materialFileIds = await deleteRound(BigInt(params.id));
      const files = await Promise.all(
        [...new Set(materialFileIds)].map((fileId) => deleteFileIfOrphaned(fileId)),
      );
      await Promise.all(
        files.flatMap((file) => (file === null ? [] : [objectStorage().delete(file.storageKey)])),
      );
      return reply.code(204).send();
    },
  );

  app.patch(
    '/rounds/:id/schedule-mode',
    {
      schema: {
        tags: ['Rounds'],
        summary: 'Atomically replace a round timetable and scheduling mode',
        params: zodSchema(roundParamsSchema),
        body: zodSchema(replaceScheduleModeSchema),
      },
    },
    async (request) => {
      await requireAdmin(request);
      const params = parseRequest(roundParamsSchema, request.params);
      const body = parseRequest(replaceScheduleModeSchema, request.body);
      return { round: publicRound(await replaceScheduleMode(BigInt(params.id), body)) };
    },
  );

  app.post(
    '/rounds/:id/schedules',
    {
      schema: {
        tags: ['Rounds'],
        summary: 'Add a weekly schedule entry',
        params: zodSchema(roundParamsSchema),
        body: zodSchema(scheduleValuesSchema),
      },
    },
    async (request, reply) => {
      await requireAdmin(request);
      const params = parseRequest(roundParamsSchema, request.params);
      const body = parseRequest(scheduleValuesSchema, request.body);
      const round = await createSchedule(BigInt(params.id), body);
      return reply.code(201).send({ round: publicRound(round) });
    },
  );

  app.patch(
    '/rounds/:id/schedules/:scheduleId',
    {
      schema: {
        tags: ['Rounds'],
        summary: 'Update a weekly schedule entry',
        params: zodSchema(scheduleParamsSchema),
        body: zodSchema(updateScheduleSchema),
      },
    },
    async (request) => {
      await requireAdmin(request);
      const params = parseRequest(scheduleParamsSchema, request.params);
      const body = parseRequest(updateScheduleSchema, request.body);
      const round = await updateSchedule(BigInt(params.id), BigInt(params.scheduleId), body);
      return { round: publicRound(round) };
    },
  );

  app.delete(
    '/rounds/:id/schedules/:scheduleId',
    {
      schema: {
        tags: ['Rounds'],
        summary: 'Delete a weekly schedule entry',
        params: zodSchema(scheduleParamsSchema),
      },
    },
    async (request, reply) => {
      await requireAdmin(request);
      const params = parseRequest(scheduleParamsSchema, request.params);
      await deleteSchedule(BigInt(params.id), BigInt(params.scheduleId));
      return reply.code(204).send();
    },
  );

  app.post(
    '/rounds/:id/occurrences',
    {
      schema: {
        tags: ['Rounds'],
        summary: 'Add a custom UTC occurrence',
        params: zodSchema(roundParamsSchema),
        body: zodSchema(occurrenceValuesSchema),
      },
    },
    async (request, reply) => {
      await requireAdmin(request);
      const params = parseRequest(roundParamsSchema, request.params);
      const body = parseRequest(occurrenceValuesSchema, request.body);
      const round = await createOccurrence(BigInt(params.id), body);
      return reply.code(201).send({ round: publicRound(round) });
    },
  );

  app.patch(
    '/rounds/:id/occurrences/:occurrenceId',
    {
      schema: {
        tags: ['Rounds'],
        summary: 'Update a custom UTC occurrence',
        params: zodSchema(occurrenceParamsSchema),
        body: zodSchema(updateOccurrenceSchema),
      },
    },
    async (request) => {
      await requireAdmin(request);
      const params = parseRequest(occurrenceParamsSchema, request.params);
      const body = parseRequest(updateOccurrenceSchema, request.body);
      return {
        round: publicRound(
          await updateOccurrence(BigInt(params.id), BigInt(params.occurrenceId), body),
        ),
      };
    },
  );

  app.delete(
    '/rounds/:id/occurrences/:occurrenceId',
    {
      schema: {
        tags: ['Rounds'],
        summary: 'Delete a custom occurrence',
        params: zodSchema(occurrenceParamsSchema),
      },
    },
    async (request, reply) => {
      await requireAdmin(request);
      const params = parseRequest(occurrenceParamsSchema, request.params);
      await deleteOccurrence(BigInt(params.id), BigInt(params.occurrenceId));
      return reply.code(204).send();
    },
  );

  app.get(
    '/rounds/:id/materials',
    {
      schema: {
        tags: ['Round materials'],
        summary: 'List protected round materials',
        params: zodSchema(roundParamsSchema),
      },
    },
    async (request) => {
      const params = parseRequest(roundParamsSchema, request.params);
      const roundId = BigInt(params.id);
      if (!(await findRoundForMaterials(roundId)))
        throw new AppError(404, 'Round was not found.', 'ROUND_NOT_FOUND');
      await requireMaterialAccess(request, roundId);
      const materials = await listMaterials(roundId);
      return { materials: materials.map(publicMaterial) };
    },
  );

  app.post(
    '/rounds/:id/materials',
    {
      schema: {
        tags: ['Round materials'],
        summary: 'Add a file or link material',
        params: zodSchema(roundParamsSchema),
        body: zodSchema(createMaterialSchema),
      },
    },
    async (request, reply) => {
      const identity = await requireAdmin(request);
      const params = parseRequest(roundParamsSchema, request.params);
      const body = parseRequest(createMaterialSchema, request.body);
      const material = await createMaterial(BigInt(params.id), BigInt(identity.sub), body);
      return reply.code(201).send({ material: publicMaterial(material) });
    },
  );

  app.patch(
    '/rounds/:id/materials/:materialId',
    {
      schema: {
        tags: ['Round materials'],
        summary: 'Update a round material',
        params: zodSchema(materialParamsSchema),
        body: zodSchema(updateMaterialSchema),
      },
    },
    async (request) => {
      const identity = await requireAdmin(request);
      const params = parseRequest(materialParamsSchema, request.params);
      const body = parseRequest(updateMaterialSchema, request.body);
      const result = await updateMaterial(
        BigInt(params.id),
        BigInt(params.materialId),
        BigInt(identity.sub),
        body,
      );
      const orphan = await deleteFileIfOrphaned(result.replacedFileId);
      if (orphan) await objectStorage().delete(orphan.storageKey);
      return { material: publicMaterial(result.material) };
    },
  );

  app.delete(
    '/rounds/:id/materials/:materialId',
    {
      schema: {
        tags: ['Round materials'],
        summary: 'Delete a round material',
        params: zodSchema(materialParamsSchema),
      },
    },
    async (request, reply) => {
      await requireAdmin(request);
      const params = parseRequest(materialParamsSchema, request.params);
      const material = await deleteMaterial(BigInt(params.id), BigInt(params.materialId));
      const orphan = await deleteFileIfOrphaned(material.fileId);
      if (orphan) await objectStorage().delete(orphan.storageKey);
      return reply.code(204).send();
    },
  );
}
