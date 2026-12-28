-- Aditiva: nenhum dado existente é alterado. A biblioteca de sistema é criada pela API, após o setup.
CREATE TYPE "DuplicatePolicy" AS ENUM ('REVIEW', 'SKIP');

ALTER TABLE "Library" ADD COLUMN     "isSystem" BOOLEAN NOT NULL DEFAULT false;

-- No máximo uma biblioteca de sistema (o Prisma não expressa índice parcial).
CREATE UNIQUE INDEX "Library_single_system_key" ON "Library"("isSystem") WHERE "isSystem";

ALTER TABLE "UserPreference" ADD COLUMN     "defaultLibraryId" UUID,
ADD COLUMN     "hideEmptySystemLibrary" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "duplicatePolicy" "DuplicatePolicy" NOT NULL DEFAULT 'REVIEW';

ALTER TABLE "UserPreference" ADD CONSTRAINT "UserPreference_defaultLibraryId_fkey" FOREIGN KEY ("defaultLibraryId") REFERENCES "Library"("id") ON DELETE SET NULL ON UPDATE CASCADE;
