-- AlterTable
ALTER TABLE "ChatMessage" ADD COLUMN     "seq" INTEGER NOT NULL;

-- AlterTable
ALTER TABLE "Match" ADD COLUMN     "lastChatSeq" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "ChatMessage_matchId_seq_idx" ON "ChatMessage"("matchId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "ChatMessage_matchId_seq_key" ON "ChatMessage"("matchId", "seq");


-- Explicit Domain Check Constraints
ALTER TABLE "Match"
  ADD CONSTRAINT "Match_lastChatSeq_non_negative" CHECK ("lastChatSeq" >= 0);

ALTER TABLE "ChatMessage"
  ADD CONSTRAINT "ChatMessage_seq_positive" CHECK ("seq" > 0);
