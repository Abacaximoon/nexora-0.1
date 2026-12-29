-- Identifica a pessoa no provedor de informações (ex.: "tmdb:287") para não duplicá-la.
ALTER TABLE "Person" ADD COLUMN "externalId" TEXT;

CREATE UNIQUE INDEX "Person_externalId_key" ON "Person"("externalId");
