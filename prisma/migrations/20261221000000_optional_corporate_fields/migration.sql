ALTER TABLE "corporate_applications"
  ADD COLUMN "track" TEXT,
  ALTER COLUMN "email" DROP NOT NULL,
  ALTER COLUMN "country" DROP NOT NULL,
  ALTER COLUMN "description" DROP NOT NULL,
  ALTER COLUMN "reference_file_id" DROP NOT NULL;
