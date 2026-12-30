-- Motor de metadados (0.2.8). Somente acréscimos: nada existente é apagado nem alterado.

CREATE TYPE "EpisodeSpecial" AS ENUM ('OVA', 'ONA', 'SPECIAL', 'RECAP', 'MOVIE');

ALTER TABLE "MediaItem"
  ADD COLUMN "studios" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "countries" TEXT[] DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "Episode"
  ADD COLUMN "originalTitle" TEXT,
  ADD COLUMN "filler" BOOLEAN,
  ADD COLUMN "recap" BOOLEAN,
  ADD COLUMN "special" "EpisodeSpecial",
  ADD COLUMN "rating" DOUBLE PRECISION,
  ADD COLUMN "ratingSource" TEXT;

CREATE TABLE "MetadataField" (
    "id" UUID NOT NULL,
    "mediaItemId" UUID NOT NULL,
    "field" TEXT NOT NULL,
    "value" JSONB,
    "originalValue" JSONB,
    "source" TEXT NOT NULL,
    "externalId" TEXT,
    "confidence" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MetadataField_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MetadataHistory" (
    "id" UUID NOT NULL,
    "mediaItemId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "provider" TEXT,
    "reason" TEXT,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MetadataHistory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MetadataCacheEntry" (
    "key" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MetadataCacheEntry_pkey" PRIMARY KEY ("key")
);

CREATE UNIQUE INDEX "MetadataField_mediaItemId_field_key" ON "MetadataField"("mediaItemId", "field");
CREATE INDEX "MetadataField_source_idx" ON "MetadataField"("source");
CREATE INDEX "MetadataHistory_mediaItemId_createdAt_idx" ON "MetadataHistory"("mediaItemId", "createdAt");
CREATE INDEX "MetadataCacheEntry_provider_idx" ON "MetadataCacheEntry"("provider");
CREATE INDEX "MetadataCacheEntry_expiresAt_idx" ON "MetadataCacheEntry"("expiresAt");

ALTER TABLE "MetadataField" ADD CONSTRAINT "MetadataField_mediaItemId_fkey"
  FOREIGN KEY ("mediaItemId") REFERENCES "MediaItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MetadataHistory" ADD CONSTRAINT "MetadataHistory_mediaItemId_fkey"
  FOREIGN KEY ("mediaItemId") REFERENCES "MediaItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
