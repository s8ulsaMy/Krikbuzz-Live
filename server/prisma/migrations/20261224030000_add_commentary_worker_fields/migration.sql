-- AlterTable
ALTER TABLE "Commentary" ADD COLUMN     "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "claimToken" TEXT,
ADD COLUMN     "claimedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Commentary_status_availableAt_idx" ON "Commentary"("status", "availableAt");

-- CreateIndex
CREATE INDEX "Commentary_status_claimedAt_idx" ON "Commentary"("status", "claimedAt");

