import { type File, Prisma } from '@prisma/client';

import { AppError } from '../../common/errors/app-error.js';
import { prisma } from '../../infrastructure/database/prisma.js';
import { courseInstructorInclude } from '../instructors/service.js';
import { courseMediaMimeTypes } from '../files/schemas.js';
import type { CreateCourseInput, ListCoursesQuery, UpdateCourseInput } from './schemas.js';

const courseMediaMimeTypeSet = new Set<string>(courseMediaMimeTypes);

export const courseInclude = {
  instructors: courseInstructorInclude,
  images: { include: { file: true }, orderBy: { sortOrder: 'asc' as const } },
  prerequisites: {
    select: { prerequisiteCourseId: true, prerequisiteCourse: { select: { type: true } } },
    orderBy: { prerequisiteCourseId: 'asc' as const },
  },
} satisfies Prisma.CourseInclude;

export type CourseWithImages = Prisma.CourseGetPayload<{ include: typeof courseInclude }>;
export type CourseRating = { averageRating: number | null; reviewCount: number };
type CourseQueryClient = Pick<Prisma.TransactionClient, 'course'>;

async function withSerializableTransaction<T>(
  operation: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      const serializationFailure =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034';
      if (!serializationFailure || attempt === 2) throw error;
    }
  }
}

function jsonList(
  value: string[] | null | undefined,
): Prisma.InputJsonValue | typeof Prisma.JsonNull | undefined {
  if (value === undefined) return undefined;
  return value === null ? Prisma.JsonNull : value;
}

async function courseRatings(courseIds: bigint[]): Promise<Map<bigint, CourseRating>> {
  if (courseIds.length === 0) return new Map();
  const ratings = await prisma.courseReview.groupBy({
    by: ['courseId'],
    where: { courseId: { in: [...new Set(courseIds)] }, status: 'APPROVED' },
    _count: { _all: true },
    _avg: { rating: true },
  });
  return new Map(
    ratings.map((rating) => [
      rating.courseId,
      { averageRating: rating._avg.rating ?? null, reviewCount: rating._count._all },
    ]),
  );
}

async function ensureValidPrerequisites(
  database: CourseQueryClient,
  courseId: bigint | undefined,
  prerequisiteIds: bigint[] | undefined,
): Promise<void> {
  if (prerequisiteIds === undefined) return;
  if (new Set(prerequisiteIds).size !== prerequisiteIds.length)
    throw new AppError(
      400,
      'Course prerequisites cannot contain duplicates.',
      'DUPLICATE_PREREQUISITE',
    );
  if (courseId !== undefined && prerequisiteIds.includes(courseId))
    throw new AppError(400, 'A course cannot be its own prerequisite.', 'INVALID_PREREQUISITE');

  const courses = await database.course.findMany({
    where: { deletedAt: null },
    select: { id: true, prerequisites: { select: { prerequisiteCourseId: true } } },
  });
  const courseIds = new Set(courses.map((course) => course.id));
  if (prerequisiteIds.some((id) => !courseIds.has(id)))
    throw new AppError(400, 'The prerequisite course does not exist.', 'INVALID_PREREQUISITE');
  if (courseId === undefined) return;

  const graph = new Map(
    courses.map((course) => [
      course.id,
      course.id === courseId
        ? prerequisiteIds
        : course.prerequisites.map((prerequisite) => prerequisite.prerequisiteCourseId),
    ]),
  );
  const reachesCourse = (id: bigint, seen = new Set<bigint>()): boolean => {
    if (id === courseId) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return (graph.get(id) ?? []).some((prerequisiteId) => reachesCourse(prerequisiteId, seen));
  };
  if (prerequisiteIds.some((id) => reachesCourse(id)))
    throw new AppError(400, 'Course prerequisites cannot contain a cycle.', 'INVALID_PREREQUISITE');
}

async function validateInstructors(tx: Prisma.TransactionClient, ids: bigint[] | undefined) {
  if (ids === undefined) return;
  if (new Set(ids).size !== ids.length)
    throw new AppError(
      400,
      'Instructor assignments cannot contain duplicates.',
      'DUPLICATE_INSTRUCTOR',
    );
  const count = await tx.instructor.count({ where: { id: { in: ids } } });
  if (count !== ids.length)
    throw new AppError(400, 'Each assigned instructor must exist.', 'INVALID_INSTRUCTOR');
}

async function validateImageFiles(
  imageFileIds: string[] | undefined,
  userId: bigint,
): Promise<void> {
  if (imageFileIds === undefined) return;
  if (new Set(imageFileIds).size !== imageFileIds.length)
    throw new AppError(400, 'Course images cannot contain duplicates.', 'DUPLICATE_COURSE_IMAGE');
  if (imageFileIds.length === 0) return;
  const ids = imageFileIds.map(BigInt);
  const files = await prisma.file.findMany({ where: { id: { in: ids }, uploadedById: userId } });
  if (files.length !== ids.length)
    throw new AppError(
      400,
      'Each image must be an uploaded file owned by the administrator.',
      'INVALID_COURSE_IMAGE',
    );
  if (files.some((file) => !file.mimeType || !courseMediaMimeTypeSet.has(file.mimeType)))
    throw new AppError(
      400,
      'Each course image must be a supported image or video file.',
      'INVALID_COURSE_IMAGE',
    );
}

function imageCreateData(imageFileIds: string[]) {
  return imageFileIds.map((fileId, index) => ({ fileId: BigInt(fileId), sortOrder: index }));
}

function matchesSearch(course: CourseWithImages, query: string): boolean {
  const needle = query.toLocaleLowerCase();
  const text = [
    course.title,
    course.description ?? '',
    ...((course.skills as string[] | null) ?? []),
  ].join(' ');
  return text.toLocaleLowerCase().includes(needle);
}

export async function listCourses(query: ListCoursesQuery) {
  const courses = await prisma.course.findMany({
    where: {
      deletedAt: null,
      ...(query.archived === 'null' ? {} : { archived: query.archived === 'true' }),
      type: query.type,
      instructors:
        query.instructorId === undefined
          ? undefined
          : { some: { instructorId: BigInt(query.instructorId) } },
    },
    include: courseInclude,
    orderBy: { createdAt: 'desc' },
  });
  let matched = query.q
    ? courses.filter((course) => matchesSearch(course, query.q ?? ''))
    : courses;
  const ratings = await courseRatings(matched.map((course) => course.id));
  if (query.minRating !== undefined)
    matched = matched.filter(
      (course) => (ratings.get(course.id)?.averageRating ?? 0) >= query.minRating!,
    );
  if (query.sort) {
    const direction = query.sort === 'rating_desc' ? -1 : 1;
    matched.sort((left, right) => {
      const leftRating = ratings.get(left.id)?.averageRating ?? null;
      const rightRating = ratings.get(right.id)?.averageRating ?? null;
      if (leftRating === null) return rightRating === null ? 0 : 1;
      if (rightRating === null) return -1;
      return (leftRating - rightRating) * direction;
    });
  }
  const page = query.page;
  const pageSize = query.pageSize;
  const offset = (page - 1) * pageSize;
  return {
    courses: matched.slice(offset, offset + pageSize),
    ratings,
    page,
    pageSize,
    total: matched.length,
  };
}

export async function findCourse(id: bigint): Promise<CourseWithImages | null> {
  return prisma.course.findUnique({ where: { id, deletedAt: null }, include: courseInclude });
}

export async function findCourseRatings(courseIds: bigint[]): Promise<Map<bigint, CourseRating>> {
  return courseRatings(courseIds);
}

export async function createCourse(
  input: CreateCourseInput,
  uploaderId: bigint,
): Promise<CourseWithImages> {
  const prerequisiteCourseIds = input.prerequisiteCourseIds?.map(BigInt);
  const instructorIds = input.instructorIds?.map(BigInt);
  await validateImageFiles(input.imageFileIds, uploaderId);
  return withSerializableTransaction(async (tx) => {
    await validateInstructors(tx, instructorIds);
    await ensureValidPrerequisites(tx, undefined, prerequisiteCourseIds);
    return tx.course.create({
      data: {
        type: input.type,
        instructors:
          instructorIds === undefined
            ? undefined
            : { create: instructorIds.map((instructorId) => ({ instructorId })) },
        title: input.title,
        description: input.description,
        price: input.price,
        outcomes: jsonList(input.outcomes),
        skills: jsonList(input.skills),
        prerequisiteSkills: jsonList(input.prerequisiteSkills),
        prerequisites: prerequisiteCourseIds
          ? {
              create: prerequisiteCourseIds.map((prerequisiteCourseId) => ({
                prerequisiteCourseId,
              })),
            }
          : undefined,
        demoVideoUrl: input.demoVideoUrl,
        images: input.imageFileIds ? { create: imageCreateData(input.imageFileIds) } : undefined,
      },
      include: courseInclude,
    });
  });
}

export async function updateCourse(
  courseId: bigint,
  input: UpdateCourseInput,
  uploaderId: bigint,
): Promise<CourseWithImages> {
  const prerequisiteCourseIds = input.prerequisiteCourseIds?.map(BigInt);
  const instructorIds = input.instructorIds?.map(BigInt);
  await validateImageFiles(input.imageFileIds, uploaderId);
  return withSerializableTransaction(async (tx) => {
    const exists = await tx.course.findUnique({
      where: { id: courseId, deletedAt: null },
      select: { id: true },
    });
    if (!exists) throw new AppError(404, 'Course was not found.', 'COURSE_NOT_FOUND');
    await validateInstructors(tx, instructorIds);
    await ensureValidPrerequisites(tx, courseId, prerequisiteCourseIds);
    if (input.imageFileIds !== undefined) await tx.courseImage.deleteMany({ where: { courseId } });
    return tx.course.update({
      where: { id: courseId },
      data: {
        type: input.type,
        instructors:
          instructorIds === undefined
            ? undefined
            : { deleteMany: {}, create: instructorIds.map((instructorId) => ({ instructorId })) },
        title: input.title,
        description: input.description,
        price: input.price,
        outcomes: jsonList(input.outcomes),
        skills: jsonList(input.skills),
        prerequisiteSkills: jsonList(input.prerequisiteSkills),
        prerequisites:
          prerequisiteCourseIds === undefined
            ? undefined
            : {
                deleteMany: {},
                create: prerequisiteCourseIds.map((prerequisiteCourseId) => ({
                  prerequisiteCourseId,
                })),
              },
        demoVideoUrl: input.demoVideoUrl,
        archived: input.archived,
        images: input.imageFileIds ? { create: imageCreateData(input.imageFileIds) } : undefined,
      },
      include: courseInclude,
    });
  });
}

export async function deleteCourse(courseId: bigint): Promise<File[]> {
  return withSerializableTransaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM courses WHERE id = ${courseId} FOR UPDATE`;
    const course = await tx.course.findUnique({
      where: { id: courseId, deletedAt: null },
      include: {
        images: { include: { file: true } },
        rounds: { select: { cancelledAt: true, _count: { select: { bookings: true } } } },
        _count: { select: { communityMessages: true } },
      },
    });
    if (!course) throw new AppError(404, 'Course was not found.', 'COURSE_NOT_FOUND');
    if (course.rounds.some((round) => !round.cancelledAt))
      throw new AppError(
        409,
        'Cancel all upcoming rounds first. Started rounds must be retained.',
        'COURSE_HAS_ROUNDS',
      );
    if (course._count.communityMessages > 0)
      throw new AppError(
        409,
        'Courses with community history must be archived instead.',
        'COURSE_HAS_COMMUNITY_HISTORY',
      );
    // Keep financial records linked to a permanently hidden course.
    if (course.rounds.some((round) => round._count.bookings > 0)) {
      await tx.coursePrerequisite.deleteMany({
        where: { OR: [{ courseId }, { prerequisiteCourseId: courseId }] },
      });
      await tx.course.update({
        where: { id: courseId },
        data: { deletedAt: new Date(), archived: true },
      });
      return [];
    }
    const scope = { round: { courseId } };
    const materials = await tx.file.findMany({ where: { materials: { some: scope } } });
    await tx.session.deleteMany({ where: scope });
    await tx.roundSchedule.deleteMany({ where: scope });
    await tx.roundMaterial.deleteMany({ where: scope });
    await tx.courseRound.deleteMany({ where: { courseId } });
    await tx.courseImage.deleteMany({ where: { courseId } });
    await tx.course.delete({ where: { id: courseId } });
    const deletable: File[] = [];
    for (const file of [...materials, ...course.images.map((image) => image.file)]) {
      const references = await tx.file.findUnique({
        where: { id: file.id },
        include: {
          _count: {
            select: { courseImages: true, materials: true, receipts: true, instructorImages: true },
          },
        },
      });
      if (
        references &&
        references._count.courseImages +
          references._count.materials +
          references._count.receipts +
          references._count.instructorImages ===
          0
      ) {
        deletable.push(file);
        await tx.file.delete({ where: { id: file.id } });
      }
    }
    return deletable;
  });
}
