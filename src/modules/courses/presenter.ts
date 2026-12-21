import { createFileDownloadUrl } from '../files/service.js';
import { publicInstructor } from '../instructors/presenter.js';
import { publicFile } from '../files/presenter.js';
import type { CourseRating, CourseWithImages } from './service.js';

export async function publicCourse(
  course: CourseWithImages,
  rating: CourseRating = { averageRating: null, reviewCount: 0 },
  includeCorporate = false,
) {
  return {
    id: course.id.toString(),
    title: course.title,
    type: course.type,
    instructors: course.instructors.map(({ instructor }) => publicInstructor(instructor)),
    description: course.description,
    price: course.price.toString(),
    outcomes: course.outcomes,
    skills: course.skills,
    prerequisiteSkills: course.prerequisiteSkills,
    prerequisiteCourseIds: course.prerequisites
      .filter((item) => includeCorporate || item.prerequisiteCourse.type === 'COURSE')
      .map((prerequisite) => prerequisite.prerequisiteCourseId.toString()),
    demoVideoUrl: course.demoVideoUrl,
    archived: course.archived,
    createdAt: course.createdAt.toISOString(),
    updatedAt: course.updatedAt.toISOString(),
    averageRating: rating.averageRating,
    reviewCount: rating.reviewCount,
    images: await Promise.all(
      [...course.images]
        .sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0))
        .map(async ({ file }) => {
          const result = publicFile(file);
          if (includeCorporate && course.type === 'CORPORATE_TRAINING')
            result.downloadUrl = await createFileDownloadUrl(file.storageKey);
          return result;
        }),
    ),
  };
}
