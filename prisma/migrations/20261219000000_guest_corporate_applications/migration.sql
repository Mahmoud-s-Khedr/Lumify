-- DropForeignKey
ALTER TABLE "corporate_applications" DROP CONSTRAINT "corporate_applications_user_id_fkey";

-- AlterTable
ALTER TABLE "corporate_applications" ALTER COLUMN "user_id" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "corporate_applications" ADD CONSTRAINT "corporate_applications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
