import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { AppError } from '../../common/errors/app-error.js';
import { prisma } from '../../infrastructure/database/prisma.js';
import { publicFile } from '../files/presenter.js';
import type { applicationInput, applicationQuery, applicationUpdate } from './schemas.js';

const include = { referenceFile: true };
function present(row: Prisma.CorporateApplicationGetPayload<{ include: typeof include }>) {
  return {
    ...row,
    id: String(row.id),
    userId: row.userId === null ? null : String(row.userId),
    referenceFileId: String(row.referenceFileId),
    referenceFile: publicFile(row.referenceFile),
  };
}

export async function submitApplication(
  userId: bigint | null,
  input: z.infer<typeof applicationInput>,
) {
  const referenceFileId = BigInt(input.referenceFileId);
  const file = await prisma.file.findFirst({
    where: {
      id: referenceFileId,
      uploadedById: userId,
      storageKey: { startsWith: 'corporate-references/' },
    },
  });
  if (!file)
    throw new AppError(
      400,
      'Upload your own corporate reference file first.',
      'INVALID_REFERENCE_FILE',
    );
  try {
    return present(
      await prisma.corporateApplication.create({
        data: { ...input, userId, referenceFileId },
        include,
      }),
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
      throw new AppError(409, 'Reference file already used.', 'REFERENCE_ALREADY_USED');
    throw error;
  }
}

export async function listApplications({
  status,
  page,
  pageSize,
}: z.infer<typeof applicationQuery>) {
  const where = { status };
  const [rows, total] = await prisma.$transaction([
    prisma.corporateApplication.findMany({
      where,
      include,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.corporateApplication.count({ where }),
  ]);
  return { applications: rows.map(present), pagination: { page, pageSize, total } };
}

export async function getApplication(id: bigint, update?: z.infer<typeof applicationUpdate>) {
  const row = await prisma.corporateApplication.findUnique({ where: { id }, include });
  if (!row) throw new AppError(404, 'Application was not found.', 'APPLICATION_NOT_FOUND');
  return present(
    update
      ? await prisma.corporateApplication.update({ where: { id }, data: update, include })
      : row,
  );
}
