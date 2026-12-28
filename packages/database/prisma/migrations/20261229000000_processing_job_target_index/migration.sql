-- CreateIndex
CREATE INDEX "ProcessingJob_type_targetId_createdAt_idx" ON "ProcessingJob"("type", "targetId", "createdAt");
