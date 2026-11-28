import { z } from 'zod';

const idSchema = z.string().regex(/^\d+$/);
export const instructorParamsSchema = z.object({ id: idSchema });
export const createInstructorSchema = z.object({
  name: z.string().trim().min(1).max(255),
  imageFileId: idSchema.nullable().optional(),
  descriptionMd: z.string().nullable().optional(),
});
export const updateInstructorSchema = createInstructorSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'At least one instructor field is required.');
export const listInstructorsSchema = z.object({
  q: z.string().trim().min(1).max(255).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type CreateInstructorInput = z.infer<typeof createInstructorSchema>;
export type UpdateInstructorInput = z.infer<typeof updateInstructorSchema>;
export type ListInstructorsQuery = z.infer<typeof listInstructorsSchema>;

export const instructorResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'name', 'descriptionMd', 'image', 'createdAt', 'updatedAt'],
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    descriptionMd: { type: 'string', nullable: true },
    image: {
      type: 'object',
      nullable: true,
      additionalProperties: false,
      required: ['id', 'originalName', 'mimeType', 'sizeBytes', 'downloadUrl'],
      properties: {
        id: { type: 'string' },
        originalName: { type: 'string' },
        mimeType: { type: 'string', nullable: true },
        sizeBytes: { type: 'string', nullable: true },
        downloadUrl: { type: 'string', format: 'uri' },
      },
    },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
} as const;
export const courseProfileProperties = {
  type: { type: 'string', enum: ['COURSE', 'CORPORATE_TRAINING'] },
  instructors: { type: 'array', items: instructorResponseSchema },
} as const;
