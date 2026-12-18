import type { Booking, UserRole } from '@prisma/client';
import { canAccess, reservedSeat } from '../../common/authorization/round-access.js';
import { hasCourseAccess } from '../../common/business/bookings.js';
import { AppError } from '../../common/errors/app-error.js';
import { prisma } from '../../infrastructure/database/prisma.js';
import { studentSearchWhere } from '../admin-students/service.js';
import { lockRound } from '../rounds/service.js';
import { publicUser } from '../users/presenter.js';

export async function listUsers(page: number, pageSize: number, q?: string, role?: UserRole) {
  const where = { ...studentSearchWhere(q), role };
  const [users, total] = await prisma.$transaction([
    prisma.user.findMany({
      where,
      include: { avatarFile: true },
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.user.count({ where }),
  ]);
  return { users: users.map(publicUser), pagination: { page, pageSize, total } };
}

export async function getUser(id: bigint) {
  const user = await prisma.user.findUnique({ where: { id }, include: { avatarFile: true } });
  if (!user) throw new AppError(404, 'User was not found.', 'USER_NOT_FOUND');
  return publicUser(user);
}

export async function userCourses(studentId: bigint) {
  await getUser(studentId);
  const rows = await prisma.booking.findMany({
    where: { studentId },
    include: { round: { select: { course: { select: { id: true, title: true } } } } },
    orderBy: { id: 'desc' },
  });
  const courses = new Map<
    string,
    { id: string; title: string; rounds: ReturnType<typeof accessDetails>[] }
  >();
  for (const row of rows) {
    const { id, title } = row.round.course;
    const course = courses.get(String(id)) ?? { id: String(id), title, rounds: [] };
    course.rounds.push(accessDetails(row));
    courses.set(course.id, course);
  }
  return [...courses.values()];
}

function accessDetails(row: Booking) {
  return {
    roundId: String(row.roundId),
    status: row.status,
    hasAccess: canAccess(row),
    accessOverride: row.accessOverride,
    accessChangedById: row.accessChangedById?.toString() ?? null,
    accessChangedAt: row.accessChangedAt,
  };
}

export async function setRoundAccess(
  studentId: bigint,
  roundId: bigint,
  adminId: bigint,
  grant: boolean,
) {
  return prisma.$transaction(async (tx) => {
    await lockRound(tx, roundId);
    const student = await tx.user.findUnique({ where: { id: studentId, role: 'STUDENT' } });
    if (!student) throw new AppError(404, 'Student was not found.', 'STUDENT_NOT_FOUND');
    const round = await tx.courseRound.findUniqueOrThrow({ where: { id: roundId } });
    await tx.$queryRaw`SELECT id FROM bookings WHERE student_id = ${studentId} AND round_id = ${roundId} FOR UPDATE`;
    const current = await tx.booking.findUnique({
      where: { studentId_roundId: { studentId, roundId } },
    });
    if (!grant && !current)
      throw new AppError(404, 'No enrollment exists.', 'ENROLLMENT_NOT_FOUND');
    if (current && canAccess(current) === grant)
      return { courseId: round.courseId, access: accessDetails(current) };
    if (grant && (!current || !hasCourseAccess(current.status))) {
      const seats = await tx.booking.count({ where: { roundId, ...reservedSeat } });
      if (seats >= round.capacity)
        throw new AppError(409, 'The round has no empty seats.', 'ROUND_FULL');
    }
    const data = { accessOverride: grant, accessChangedAt: new Date(), accessChangedById: adminId };
    const booking = current
      ? await tx.booking.update({ where: { id: current.id }, data })
      : await tx.booking.create({
          data: { studentId, roundId, status: 'MANUAL_ACCESS', price: 0, ...data },
        });
    return { courseId: round.courseId, access: accessDetails(booking) };
  });
}
