-- CreateEnum
CREATE TYPE "UiVariant" AS ENUM ('MINIMAL', 'BETA');

-- AlterTable: NULL = segue o padrão do servidor (usuários de instalações anteriores).
ALTER TABLE "UserPreference" ADD COLUMN     "uiVariant" "UiVariant";
