CREATE TYPE "course_type" AS ENUM ('COURSE', 'CORPORATE_TRAINING');
ALTER TABLE "courses" ADD COLUMN "type" "course_type" NOT NULL DEFAULT 'COURSE';
CREATE TABLE "instructors" (
  "id" BIGSERIAL NOT NULL,
  "name" VARCHAR(255) NOT NULL,
  "image_file_id" BIGINT,
  "description_md" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "instructors_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "instructors_image_file_id_idx" ON "instructors"("image_file_id");
ALTER TABLE "instructors" ADD CONSTRAINT "instructors_image_file_id_fkey" FOREIGN KEY ("image_file_id") REFERENCES "files"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE TABLE "course_instructors" (
  "course_id" BIGINT NOT NULL,
  "instructor_id" BIGINT NOT NULL,
  CONSTRAINT "course_instructors_pkey" PRIMARY KEY ("course_id", "instructor_id")
);
CREATE INDEX "course_instructors_instructor_id_idx" ON "course_instructors"("instructor_id");
ALTER TABLE "course_instructors" ADD CONSTRAINT "course_instructors_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "course_instructors" ADD CONSTRAINT "course_instructors_instructor_id_fkey" FOREIGN KEY ("instructor_id") REFERENCES "instructors"("id") ON DELETE CASCADE ON UPDATE CASCADE;
