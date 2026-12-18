import { deliveryAccess } from '../../common/authorization/round-access.js';
import type { Prisma, Weekday } from '@prisma/client';

import { calculateRoundState } from '../../common/business/bookings.js';
import { utcCalendarToday } from '../../common/dates/calendar.js';
import { AppError } from '../../common/errors/app-error.js';
import { prisma } from '../../infrastructure/database/prisma.js';
import { courseInstructorInclude } from '../instructors/service.js';
import type { StudentCoursesQuery } from './schemas.js';

const courseSummarySelect = {
  id: true,
  title: true,
  type: true,
  instructors: courseInstructorInclude,
} as const;
type CourseSummary = Prisma.CourseGetPayload<{ select: typeof courseSummarySelect }>;

const weekdays: Weekday[] = [
  'SUNDAY',
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
];

function upcomingInclude(now: Date) {
  return {
    schedules: { select: { id: true, weekday: true, startTime: true } },
    occurrences: {
      where: { startAt: { gt: now } },
      select: { id: true, startAt: true },
      orderBy: { startAt: 'asc' },
      take: 1,
    },
    // Retain upcoming sessions created before sessions became recording-only.
    sessions: {
      where: { sessionDate: { gt: now } },
      select: { id: true, title: true, sessionDate: true },
      orderBy: { sessionDate: 'asc' },
      take: 1,
    },
  } satisfies Prisma.CourseRoundInclude;
}

type ScheduledRound = Prisma.CourseRoundGetPayload<{
  include: ReturnType<typeof upcomingInclude>;
}> & {
  course: { title: string };
};
type NextSession = { id: string; title: string; sessionDate: Date };

function nextSession(round: ScheduledRound, now: Date): NextSession | null {
  const legacy = round.sessions[0];
  let next = legacy ? { ...legacy, id: String(legacy.id) } : null;
  const endExclusive = round.endDate.getTime() + 86_400_000;
  function consider(id: string, sessionDate: Date) {
    if (sessionDate < round.startDate || sessionDate.getTime() >= endExclusive) return;
    if (!next || sessionDate < next.sessionDate)
      next = { id, title: round.course.title, sessionDate };
  }

  if (round.scheduleMode === 'CUSTOM') {
    const occurrence = round.occurrences[0];
    if (occurrence) consider(`occurrence:${occurrence.id}`, occurrence.startAt);
  } else {
    for (const schedule of round.schedules) {
      const start = new Date(Math.max(now.getTime(), round.startDate.getTime()));
      const days = (weekdays.indexOf(schedule.weekday) - start.getUTCDay() + 7) % 7;
      start.setUTCDate(start.getUTCDate() + days);
      start.setUTCHours(schedule.startTime.getUTCHours(), schedule.startTime.getUTCMinutes(), 0, 0);
      if (start <= now) start.setUTCDate(start.getUTCDate() + 7);
      consider(`weekly:${schedule.id}:${start.toISOString().slice(0, 10)}`, start);
    }
  }
  return next;
}

function withNextSession<T extends { round: ScheduledRound }>(booking: T, now: Date) {
  return { ...booking, nextSession: nextSession(booking.round, now) };
}

function studentCourseInclude(now: Date) {
  return {
    round: {
      include: {
        course: {
          select: {
            ...courseSummarySelect,
            images: {
              include: { file: true },
              orderBy: { sortOrder: 'asc' as const },
              take: 1,
            },
          },
        },
        ...upcomingInclude(now),
        _count: { select: { sessions: { where: { recordingUrl: { not: null } } } } },
      },
    },
  } satisfies Prisma.BookingInclude;
}

const studentRoundInclude = {
  course: { select: { ...courseSummarySelect, description: true } },
  schedules: { orderBy: { weekday: 'asc' as const } },
  occurrences: { orderBy: { startAt: 'asc' as const } },
  sessions: {
    select: { id: true, title: true, sessionDate: true, recordingUrl: true },
    orderBy: { sessionDate: 'asc' as const },
  },
  materials: { include: { file: true }, orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.CourseRoundInclude;

export type StudentCourseBooking = Prisma.BookingGetPayload<{
  include: ReturnType<typeof studentCourseInclude>;
}> & { nextSession: NextSession | null };
export type StudentRound = Prisma.CourseRoundGetPayload<{ include: typeof studentRoundInclude }>;

type DashboardBooking = {
  round: {
    id: bigint;
    startDate: Date;
    endDate: Date;
    course: CourseSummary;
  };
  nextSession: NextSession | null;
};

export type StudentDashboard = {
  user: { name: string };
  bookings: DashboardBooking[];
  courses: Prisma.CourseGetPayload<{
    include: { images: { include: { file: true } }; instructors: typeof courseInstructorInclude };
  }>[];
  recordings: Prisma.SessionGetPayload<{
    include: { round: { include: { course: { select: typeof courseSummarySelect } } } };
  }>[];
  today: Date;
};

function sortBookingsByNextSession(left: DashboardBooking, right: DashboardBooking): number {
  const leftDate = left.nextSession?.sessionDate;
  const rightDate = right.nextSession?.sessionDate;
  if (leftDate && rightDate && leftDate.getTime() !== rightDate.getTime())
    return leftDate.getTime() - rightDate.getTime();
  if (leftDate && !rightDate) return -1;
  if (rightDate && !leftDate) return 1;
  if (left.round.startDate.getTime() !== right.round.startDate.getTime())
    return left.round.startDate.getTime() - right.round.startDate.getTime();
  return left.round.id < right.round.id ? -1 : left.round.id > right.round.id ? 1 : 0;
}

export async function listStudentCourses(studentId: bigint, query: StudentCoursesQuery) {
  const now = new Date();
  const today = utcCalendarToday();
  const recordingsWhere =
    query.recordings === undefined
      ? undefined
      : query.recordings === 'AVAILABLE'
        ? { some: { recordingUrl: { not: null } } }
        : { none: { recordingUrl: { not: null } } };
  const bookings = await prisma.booking.findMany({
    where: {
      studentId,
      ...deliveryAccess,
      round: {
        course: query.q ? { title: { contains: query.q, mode: 'insensitive' } } : undefined,
        sessions: recordingsWhere,
      },
    },
    include: studentCourseInclude(now),
  });
  const matched = bookings
    .map((booking) => ({
      booking: withNextSession(booking, now),
      state: calculateRoundState(booking.round, today),
    }))
    .filter(({ state }) => query.roundState === undefined || state === query.roundState)
    .sort((left, right) => {
      const stateOrder = { IN_PROGRESS: 0, UPCOMING: 1, FINISHED: 2 } as const;
      const stateDifference = stateOrder[left.state] - stateOrder[right.state];
      if (stateDifference !== 0) return stateDifference;
      const leftRound = left.booking.round;
      const rightRound = right.booking.round;
      const dateDifference =
        left.state === 'FINISHED'
          ? rightRound.endDate.getTime() - leftRound.endDate.getTime()
          : leftRound.startDate.getTime() - rightRound.startDate.getTime();
      if (dateDifference !== 0) return dateDifference;
      return leftRound.id < rightRound.id ? -1 : leftRound.id > rightRound.id ? 1 : 0;
    });
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 20;
  const offset = (page - 1) * pageSize;
  return {
    courses: matched.slice(offset, offset + pageSize),
    page,
    pageSize,
    total: matched.length,
  };
}

export async function findStudentRound(roundId: bigint, studentId: bigint): Promise<StudentRound> {
  const round = await prisma.courseRound.findUnique({
    where: { id: roundId },
    include: {
      ...studentRoundInclude,
      bookings: {
        where: { studentId, ...deliveryAccess },
        select: { id: true },
        take: 1,
      },
    },
  });
  if (!round) throw new AppError(404, 'Round was not found.', 'ROUND_NOT_FOUND');
  if (round.bookings.length === 0)
    throw new AppError(
      403,
      'Only enrolled students can access this course round.',
      'COURSE_ACCESS_FORBIDDEN',
    );
  return round;
}

export async function getStudentDashboard(studentId: bigint): Promise<StudentDashboard> {
  const now = new Date();
  const today = utcCalendarToday();
  const [user, bookings, courses, recordings] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: studentId }, select: { name: true } }),
    prisma.booking.findMany({
      where: { studentId, ...deliveryAccess },
      include: {
        round: {
          include: {
            course: { select: courseSummarySelect },
            ...upcomingInclude(now),
          },
        },
      },
    }),
    prisma.course.findMany({
      where: {
        archived: false,
        type: 'COURSE',
        deletedAt: null,
        rounds: { none: { bookings: { some: { studentId, ...deliveryAccess } } } },
      },
      include: {
        instructors: courseInstructorInclude,
        images: { include: { file: true }, orderBy: { sortOrder: 'asc' } },
      },
      orderBy: { createdAt: 'desc' },
      take: 4,
    }),
    prisma.session.findMany({
      where: {
        recordingUrl: { not: null },
        sessionDate: { lt: now },
        round: { bookings: { some: { studentId, ...deliveryAccess } } },
      },
      include: { round: { include: { course: { select: courseSummarySelect } } } },
      orderBy: { sessionDate: 'desc' },
      take: 3,
    }),
  ]);
  return {
    user,
    bookings: bookings
      .map((booking) => withNextSession(booking, now))
      .sort(sortBookingsByNextSession),
    courses,
    recordings,
    today,
  };
}
