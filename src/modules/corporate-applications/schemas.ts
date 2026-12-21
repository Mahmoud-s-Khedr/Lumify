import { z } from 'zod';
const field = z.string().trim().min(1).max(255);
const id = z.string().regex(/^\d{1,18}$/);
export const applicationParams = z.object({ id });
export const applicationInput = z
  .object({
    name: field,
    companyName: field,
    email: field.email().optional(),
    country: field.optional(),
    track: field.optional(),
    phone: field.max(50),
    description: field.max(10000).optional(),
    referenceFileId: id.optional(),
  })
  .strict();
export const applicationUpdate = z.object({ status: z.enum(['PENDING', 'RESOLVED']) });
export const applicationQuery = applicationUpdate.partial().extend({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
