import type { Prisma } from '@prisma/client';

import { AppError } from '../../common/errors/app-error.js';
import { prisma } from '../../infrastructure/database/prisma.js';
import { imageMimeTypes } from '../files/schemas.js';
import type {
  CreateInstructorInput,
  UpdateInstructorInput,
  ListInstructorsQuery,
} from './schemas.js';

export const instructorInclude = { imageFile: true } satisfies Prisma.InstructorInclude;
export type InstructorWithImage = Prisma.InstructorGetPayload<{
  include: typeof instructorInclude;
}>;
export const courseInstructorInclude = {
  include: { instructor: { include: instructorInclude } },
  orderBy: { instructorId: 'asc' as const },
};

async function validateImage(
  tx: Prisma.TransactionClient,
  fileId: string | null | undefined,
  userId: bigint,
) {
  if (fileId == null) return;
  const file = await tx.file.findUnique({ where: { id: BigInt(fileId) } });
  if (
    !file ||
    file.uploadedById !== userId ||
    !file.storageKey.startsWith('instructor-images/') ||
    !file.mimeType ||
    !(imageMimeTypes as readonly string[]).includes(file.mimeType) ||
    file.sizeBytes === null ||
    file.sizeBytes <= 0n ||
    file.sizeBytes > 2n * 1024n * 1024n
  )
    throw new AppError(
      400,
      'Image must be a completed instructor image upload you own.',
      'INVALID_INSTRUCTOR_IMAGE',
    );
}

export async function findInstructor(id: bigint): Promise<InstructorWithImage> {
  const instructor = await prisma.instructor.findUnique({
    where: { id },
    include: instructorInclude,
  });
  if (!instructor) throw new AppError(404, 'Instructor was not found.', 'INSTRUCTOR_NOT_FOUND');
  return instructor;
}

export async function listInstructors(query: ListInstructorsQuery) {
  const where: Prisma.InstructorWhereInput = query.q
    ? { name: { contains: query.q, mode: 'insensitive' } }
    : {};
  const [instructors, total] = await prisma.$transaction([
    prisma.instructor.findMany({
      where,
      include: instructorInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.instructor.count({ where }),
  ]);
  return { instructors, pagination: { page: query.page, pageSize: query.pageSize, total } };
}

export async function createInstructor(input: CreateInstructorInput, userId: bigint) {
  return prisma.$transaction(async (tx) => {
    await validateImage(tx, input.imageFileId, userId);
    return tx.instructor.create({
      data: {
        name: input.name,
        descriptionMd: input.descriptionMd,
        imageFileId: input.imageFileId == null ? null : BigInt(input.imageFileId),
      },
      include: instructorInclude,
    });
  });
}

export async function updateInstructor(id: bigint, input: UpdateInstructorInput, userId: bigint) {
  return prisma.$transaction(async (tx) => {
    // Lock the profile so concurrent deletion cannot invalidate the existence check.
    const rows = await tx.$queryRaw<
      Array<{ id: bigint }>
    >`SELECT id FROM instructors WHERE id = ${id} FOR UPDATE`;
    if (rows.length === 0)
      throw new AppError(404, 'Instructor was not found.', 'INSTRUCTOR_NOT_FOUND');
    await validateImage(tx, input.imageFileId, userId);
    return tx.instructor.update({
      where: { id },
      data: {
        name: input.name,
        descriptionMd: input.descriptionMd,
        imageFileId:
          input.imageFileId === undefined
            ? undefined
            : input.imageFileId === null
              ? null
              : BigInt(input.imageFileId),
      },
      include: instructorInclude,
    });
  });
}

export async function deleteInstructor(id: bigint) {
  // The database cascades assignment deletion in the same statement; uploaded files are retained.
  const result = await prisma.instructor.deleteMany({ where: { id } });
  if (result.count === 0)
    throw new AppError(404, 'Instructor was not found.', 'INSTRUCTOR_NOT_FOUND');
}
