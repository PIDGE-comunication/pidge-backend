-- Login por matrícula (decisão de 17/08/2026).
--
-- O aluno passa a entrar pela matrícula, que é única na escola e o acompanha
-- para sempre. Ela sai de `perfil_aluno`, onde havia uma linha por ano e um
-- índice único por (matrícula, ano), e sobe para `usuario`, onde identifica a
-- pessoa. O e-mail deixa de ser obrigatório: a escola não tem caixa postal para
-- dar ao aluno.

-- 1. Campos novos, ainda sem restrição.
ALTER TABLE "usuario" ADD COLUMN "matricula" TEXT;
ALTER TABLE "usuario" ALTER COLUMN "email" DROP NOT NULL;

-- 2. Traz a matrícula do histórico para a pessoa. As linhas de anos diferentes
--    do mesmo aluno repetem o número; na dúvida vale a do ano mais recente.
UPDATE "usuario" AS u
SET "matricula" = p."matricula"
FROM (
  SELECT DISTINCT ON ("usuario_id") "usuario_id", "matricula"
  FROM "perfil_aluno"
  ORDER BY "usuario_id", "ano_letivo" DESC
) AS p
WHERE p."usuario_id" = u."id";

-- 3. `perfil_aluno` passa a guardar só a enturmação do ano.
DROP INDEX "perfil_aluno_matricula_ano_letivo_key";
ALTER TABLE "perfil_aluno" DROP COLUMN "matricula";

-- 4. Só agora a unicidade, com os dados já no lugar.
CREATE UNIQUE INDEX "usuario_matricula_key" ON "usuario"("matricula");
