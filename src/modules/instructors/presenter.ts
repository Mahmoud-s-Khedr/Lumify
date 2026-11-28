import type { InstructorWithImage } from './service.js';
import { publicFile } from '../files/presenter.js';

export function publicInstructor(instructor: InstructorWithImage) {
  return {
    id: instructor.id.toString(),
    name: instructor.name,
    descriptionMd: instructor.descriptionMd,
    image: instructor.imageFile ? publicFile(instructor.imageFile) : null,
    createdAt: instructor.createdAt.toISOString(),
    updatedAt: instructor.updatedAt.toISOString(),
  };
}
