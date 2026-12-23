-- AlterTable
ALTER TABLE "OutboxEvent" ADD COLUMN     "aggregateSeq" INTEGER;

-- Backfill existing ball.created outbox events safely
UPDATE "OutboxEvent"
SET "aggregateType" = 'MATCH',
    "aggregateSeq" = ("payload"->>'seq')::integer
WHERE "eventType" = 'ball.created'
  AND "aggregateSeq" IS NULL
  AND ("payload"->>'seq') ~ '^\d+$';

-- CreateIndex
CREATE UNIQUE INDEX "OutboxEvent_aggregateType_aggregateId_aggregateSeq_key" ON "OutboxEvent"("aggregateType", "aggregateId", "aggregateSeq");
