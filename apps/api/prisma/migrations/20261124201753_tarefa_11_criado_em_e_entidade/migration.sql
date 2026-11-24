-- AlterTable
ALTER TABLE "anexo" ADD COLUMN     "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "notificacao" ADD COLUMN     "entidade" TEXT,
ADD COLUMN     "entidade_id" TEXT;

-- CreateIndex
CREATE INDEX "notificacao_usuario_id_entidade_entidade_id_idx" ON "notificacao"("usuario_id", "entidade", "entidade_id");

-- Backfill: até aqui, a única pista da entidade era o link (LINKS, em
-- src/notificacoes/tipos.ts). Os quatro formatos que existiram:
--   /comunicados/:id  e  /comunicados/:id/participantes  -> Comunicado
--   /conflitos?conflito=:id                               -> Conflito
--   /autorizacoes/:id                                     -> SolicitacaoAutorizacao
UPDATE "notificacao"
SET "entidade" = 'Comunicado',
    "entidade_id" = substring("link_relativo" from '^/comunicados/([0-9a-f-]{36})')
WHERE "link_relativo" ~ '^/comunicados/[0-9a-f-]{36}';

UPDATE "notificacao"
SET "entidade" = 'Conflito',
    "entidade_id" = substring("link_relativo" from '^/conflitos\?conflito=([0-9a-f-]{36})')
WHERE "link_relativo" ~ '^/conflitos\?conflito=[0-9a-f-]{36}';

UPDATE "notificacao"
SET "entidade" = 'SolicitacaoAutorizacao',
    "entidade_id" = substring("link_relativo" from '^/autorizacoes/([0-9a-f-]{36})')
WHERE "link_relativo" ~ '^/autorizacoes/[0-9a-f-]{36}';
