-- Nova cor padrão. Valores gravados não mudam: a API traduz a paleta antiga ao ler.
ALTER TABLE "UserPreference" ALTER COLUMN "accentColor" SET DEFAULT '#ECEAE4';

-- A descrição antiga sugeria um filtro de conteúdo que não existe. Textos editados são preservados.
UPDATE "Role"
SET "description" = 'Só vê as bibliotecas liberadas para este papel; não filtra por classificação indicativa'
WHERE "name" = 'Kids' AND "isSystem" AND "description" = 'Perfil infantil';
