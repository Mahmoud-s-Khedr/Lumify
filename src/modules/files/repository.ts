import { deliveryAccess } from '../../common/authorization/round-access.js';
import type { Prisma } from '@prisma/client';

import { prisma } from '../../infrastructure/database/prisma.js';

export const fileDownloadInclude = {
  instructorImages: { select: { id: true } },
  courseImages: { include: { course: { select: { archived: true, type: true } } } },
  materials: { select: { roundId: true } },
  receipts: { select: { studentId: true } },
  profileAvatarFor: { select: { id: true } },
  communityMessageAttachments: {
    select: { message: { select: { courseId: true, deletedAt: true } } },
  },
  generatedCertificateFor: { select: { booking: { select: { studentId: true } } } },
} satisfies Prisma.FileInclude;

export function createFileRecord(input: {
  storageKey: string;
  originalName: string;
  mimeType: string;
  sizeBytes: bigint;
  uploadedById: bigint | null;
}) {
  return prisma.file.create({ data: input });
}

export function findFileWithDownloadAccess(fileId: bigint) {
  return prisma.file.findUnique({ where: { id: fileId }, include: fileDownloadInclude });
}

export function countMaterialAccess(studentId: bigint, roundIds: bigint[]) {
  return prisma.booking.count({
    where: { studentId, roundId: { in: roundIds }, ...deliveryAccess },
  });
}

export function countCourseAccess(studentId: bigint, courseIds: bigint[]) {
  return prisma.booking.count({
    where: { studentId, ...deliveryAccess, round: { courseId: { in: courseIds } } },
  });
}
