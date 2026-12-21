import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { AppError } from '../../common/errors/app-error.js';
import { prisma } from '../../infrastructure/database/prisma.js';
import { createFileDownloadUrl } from '../files/service.js';
import { publicFile } from '../files/presenter.js';
import type { applicationInput, applicationQuery, applicationUpdate } from './schemas.js';

const include = { referenceFile: true };
type Application = Prisma.CorporateApplicationGetPayload<{ include: typeof include }>;
async function presentForAdmin(row: Application) {
  const result = present(row);
  if (row.referenceFile && result.referenceFile) {
    result.referenceFile.downloadUrl = await createFileDownloadUrl(row.referenceFile.storageKey);
  }
  return result;
}

function present(row: Application) {
  return {
    ...row,
    id: String(row.id),
    userId: row.userId === null ? null : String(row.userId),
    referenceFileId: row.referenceFileId?.toString() ?? null,
    referenceFile: row.referenceFile ? publicFile(row.referenceFile) : null,
  };
}

export async function submitApplication(
  userId: bigint | null,
  input: z.infer<typeof applicationInput>,
) {
  const referenceFileId = input.referenceFileId ? BigInt(input.referenceFileId) : null;
  if (referenceFileId !== null) {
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
  }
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
  return {
    applications: await Promise.all(rows.map(presentForAdmin)),
    pagination: { page, pageSize, total },
  };
}

export async function getApplication(id: bigint, update?: z.infer<typeof applicationUpdate>) {
  const row = await prisma.corporateApplication.findUnique({ where: { id }, include });
  if (!row) throw new AppError(404, 'Application was not found.', 'APPLICATION_NOT_FOUND');
  return presentForAdmin(
    update
      ? await prisma.corporateApplication.update({ where: { id }, data: update, include })
      : row,
  );
}
