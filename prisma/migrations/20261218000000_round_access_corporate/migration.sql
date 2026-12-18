-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('PENDING', 'RESOLVED');

-- AlterEnum
ALTER TYPE "booking_status" ADD VALUE 'MANUAL_ACCESS';

-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "deleted_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "course_rounds" ADD COLUMN     "cancellation_reason" TEXT,
ADD COLUMN     "cancelled_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "access_changed_at" TIMESTAMP(3),
ADD COLUMN     "access_changed_by_id" BIGINT,
ADD COLUMN     "access_override" BOOLEAN;

-- CreateTable
CREATE TABLE "corporate_applications" (
    "id" BIGSERIAL NOT NULL,
    "user_id" BIGINT NOT NULL,
    "name" TEXT NOT NULL,
    "company_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "reference_file_id" BIGINT NOT NULL,
    "status" "ApplicationStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "corporate_applications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "corporate_applications_reference_file_id_key" ON "corporate_applications"("reference_file_id");

-- CreateIndex
CREATE INDEX "corporate_applications_status_created_at_idx" ON "corporate_applications"("status", "created_at");

-- AddForeignKey
ALTER TABLE "corporate_applications" ADD CONSTRAINT "corporate_applications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corporate_applications" ADD CONSTRAINT "corporate_applications_reference_file_id_fkey" FOREIGN KEY ("reference_file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

