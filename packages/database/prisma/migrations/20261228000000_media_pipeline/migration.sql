-- CreateEnum
CREATE TYPE "UploadMode" AS ENUM ('AUTO', 'INBOX');

-- AlterEnum
ALTER TYPE "UploadStatus" ADD VALUE 'PROCESSING';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ProcessingJobType" ADD VALUE 'IMPORT';
ALTER TYPE "ProcessingJobType" ADD VALUE 'CLEANUP';

-- AlterTable
ALTER TABLE "MediaItem" ADD COLUMN     "lockedFields" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "MediaVersion" ADD COLUMN     "isPreferred" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "MediaFile" ADD COLUMN     "bitrate" BIGINT,
ADD COLUMN     "fingerprint" TEXT,
ADD COLUMN     "hdrFormat" TEXT,
ADD COLUMN     "lastSeenAt" TIMESTAMP(3),
ADD COLUMN     "missingAt" TIMESTAMP(3),
ADD COLUMN     "originalFilename" TEXT,
ADD COLUMN     "probe" JSONB;

-- AlterTable
ALTER TABLE "PlaybackHistory" ADD COLUMN     "deviceName" TEXT,
ADD COLUMN     "ipAddress" TEXT,
ADD COLUMN     "positionSeconds" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "userAgent" TEXT;

-- AlterTable
ALTER TABLE "UploadSession" ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "error" TEXT,
ADD COLUMN     "finalPath" TEXT,
ADD COLUMN     "metadata" JSONB,
ADD COLUMN     "mimeType" TEXT,
ADD COLUMN     "mode" "UploadMode" NOT NULL DEFAULT 'INBOX',
ADD COLUMN     "relativePath" TEXT;

-- AlterTable
ALTER TABLE "InboxFile" ADD COLUMN     "error" TEXT,
ADD COLUMN     "mediaItemId" UUID,
ADD COLUMN     "originalFilename" TEXT,
ADD COLUMN     "probe" JSONB,
ADD COLUMN     "trashedAt" TIMESTAMP(3),
ADD COLUMN     "uploadSessionId" UUID,
ALTER COLUMN "storageLocationId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "ProcessingJob" ADD COLUMN     "dedupeKey" TEXT,
ADD COLUMN     "result" JSONB,
ADD COLUMN     "targetId" TEXT;

-- CreateIndex
CREATE INDEX "MediaFile_checksum_idx" ON "MediaFile"("checksum");

-- CreateIndex
CREATE UNIQUE INDEX "InboxFile_uploadSessionId_key" ON "InboxFile"("uploadSessionId");

-- CreateIndex
CREATE INDEX "InboxFile_mediaItemId_idx" ON "InboxFile"("mediaItemId");

-- CreateIndex
CREATE UNIQUE INDEX "ProcessingJob_dedupeKey_key" ON "ProcessingJob"("dedupeKey");

-- AddForeignKey
ALTER TABLE "InboxFile" ADD CONSTRAINT "InboxFile_uploadSessionId_fkey" FOREIGN KEY ("uploadSessionId") REFERENCES "UploadSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InboxFile" ADD CONSTRAINT "InboxFile_mediaItemId_fkey" FOREIGN KEY ("mediaItemId") REFERENCES "MediaItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Exatamente uma origem por item da caixa de entrada.
ALTER TABLE "InboxFile" ADD CONSTRAINT "InboxFile_single_origin_check"
  CHECK (num_nonnulls("storageLocationId", "uploadSessionId") = 1);
