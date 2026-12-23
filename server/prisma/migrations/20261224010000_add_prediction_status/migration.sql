-- CreateEnum
CREATE TYPE "PredictionStatus" AS ENUM ('PENDING', 'SCORED', 'VOID');

-- Backfill any existing NULL points before NOT NULL
UPDATE "Prediction" SET "points" = 0 WHERE "points" IS NULL;

-- DropIndex
DROP INDEX "Prediction_overId_idx";

-- AlterTable
ALTER TABLE "Prediction" ADD COLUMN     "status" "PredictionStatus" NOT NULL DEFAULT 'PENDING',
ALTER COLUMN "points" SET NOT NULL,
ALTER COLUMN "points" SET DEFAULT 0;

-- Backfill status for already-scored predictions
UPDATE "Prediction" SET "status" = 'SCORED' WHERE "scoredAt" IS NOT NULL;

-- CreateIndex
CREATE INDEX "Prediction_overId_status_idx" ON "Prediction"("overId", "status");
