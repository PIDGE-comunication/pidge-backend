-- CreateEnum
CREATE TYPE "papel" AS ENUM ('SUPER_ADMIN', 'ADMIN', 'GREMIO', 'ALUNO');

-- CreateEnum
CREATE TYPE "turno" AS ENUM ('MANHA', 'TARDE', 'NOITE', 'INTEGRAL');

-- CreateEnum
CREATE TYPE "serie" AS ENUM ('PRIMEIRO', 'SEGUNDO', 'TERCEIRO');

-- CreateEnum
CREATE TYPE "nivel_obrig" AS ENUM ('INFORMATIVO', 'OPCIONAL', 'OBRIGATORIO');

-- CreateEnum
CREATE TYPE "status_comunicado" AS ENUM ('RASCUNHO', 'AGUARDANDO_AUTORIZACAO', 'AUTORIZADO', 'REJEITADO', 'PUBLICADO', 'ARQUIVADO');

-- CreateEnum
CREATE TYPE "status_item_agenda" AS ENUM ('CONFIRMADO', 'DISPENSADO');

-- CreateEnum
CREATE TYPE "status_conflito" AS ENUM ('PENDENTE', 'RESOLVIDO', 'CONVIVENCIA_AUTORIZADA');

-- CreateEnum
CREATE TYPE "status_solicitacao" AS ENUM ('PENDENTE', 'APROVADA', 'RECUSADA', 'CANCELADA');

-- CreateTable
CREATE TABLE "usuario" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "senha_hash" TEXT NOT NULL,
    "papel" "papel" NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "precisa_trocar_senha" BOOLEAN NOT NULL DEFAULT true,
    "ultimo_login_em" TIMESTAMP(3),
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMP(3) NOT NULL,
    "deletado_em" TIMESTAMP(3),

    CONSTRAINT "usuario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "perfil_aluno" (
    "id" TEXT NOT NULL,
    "usuario_id" TEXT NOT NULL,
    "matricula" TEXT NOT NULL,
    "ano_letivo" INTEGER NOT NULL,
    "curso_id" TEXT NOT NULL,
    "serie" "serie" NOT NULL,
    "turno" "turno" NOT NULL,

    CONSTRAINT "perfil_aluno_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "curso" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "sigla" TEXT NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "curso_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comunicado" (
    "id" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "corpo" TEXT NOT NULL,
    "autor_id" TEXT NOT NULL,
    "nivel" "nivel_obrig" NOT NULL,
    "status" "status_comunicado" NOT NULL DEFAULT 'RASCUNHO',
    "ano_letivo" INTEGER NOT NULL,
    "inicio_exibicao" TIMESTAMP(3) NOT NULL,
    "fim_exibicao" TIMESTAMP(3) NOT NULL,
    "inicio_evento" TIMESTAMP(3),
    "fim_evento" TIMESTAMP(3),
    "local" TEXT,
    "publicado_em" TIMESTAMP(3),
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMP(3) NOT NULL,
    "deletado_em" TIMESTAMP(3),

    CONSTRAINT "comunicado_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "segmento_alvo" (
    "id" TEXT NOT NULL,
    "comunicado_id" TEXT NOT NULL,
    "curso_id" TEXT,
    "serie" "serie",
    "turno" "turno",

    CONSTRAINT "segmento_alvo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anexo" (
    "id" TEXT NOT NULL,
    "comunicado_id" TEXT,
    "url" TEXT NOT NULL,
    "nome_arquivo" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "tamanho_bytes" INTEGER NOT NULL,
    "ordem" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "anexo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_agenda" (
    "id" TEXT NOT NULL,
    "aluno_id" TEXT NOT NULL,
    "comunicado_id" TEXT NOT NULL,
    "status" "status_item_agenda" NOT NULL DEFAULT 'CONFIRMADO',
    "automatico" BOOLEAN NOT NULL DEFAULT false,
    "justificativa" TEXT,
    "dispensado_em" TIMESTAMP(3),
    "lido_em" TIMESTAMP(3),
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "item_agenda_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "solicitacao_autorizacao" (
    "id" TEXT NOT NULL,
    "comunicado_id" TEXT NOT NULL,
    "solicitante_id" TEXT NOT NULL,
    "status" "status_solicitacao" NOT NULL DEFAULT 'PENDENTE',
    "revisor_id" TEXT,
    "parecer" TEXT,
    "solicitado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revisado_em" TIMESTAMP(3),

    CONSTRAINT "solicitacao_autorizacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conflito" (
    "id" TEXT NOT NULL,
    "comunicado_a_id" TEXT NOT NULL,
    "comunicado_b_id" TEXT NOT NULL,
    "status" "status_conflito" NOT NULL DEFAULT 'PENDENTE',
    "alunos_afetados" INTEGER NOT NULL,
    "detectado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvido_em" TIMESTAMP(3),
    "resolvido_por" TEXT,
    "observacao" TEXT,

    CONSTRAINT "conflito_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notificacao" (
    "id" TEXT NOT NULL,
    "usuario_id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "mensagem" TEXT NOT NULL,
    "link_relativo" TEXT,
    "lida_em" TIMESTAMP(3),
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notificacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "log_auditoria" (
    "id" TEXT NOT NULL,
    "ator_id" TEXT,
    "acao" TEXT NOT NULL,
    "entidade" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "payload_antes" JSONB,
    "payload_depois" JSONB,
    "ip" TEXT,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "log_auditoria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessao" (
    "id" TEXT NOT NULL,
    "usuario_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expira_em" TIMESTAMP(3) NOT NULL,
    "revogada_em" TIMESTAMP(3),
    "ip" TEXT,
    "user_agent" TEXT,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "redefinicao_senha" (
    "id" TEXT NOT NULL,
    "usuario_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expira_em" TIMESTAMP(3) NOT NULL,
    "usado_em" TIMESTAMP(3),
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "redefinicao_senha_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "usuario_email_key" ON "usuario"("email");

-- CreateIndex
CREATE INDEX "usuario_papel_ativo_idx" ON "usuario"("papel", "ativo");

-- CreateIndex
CREATE INDEX "perfil_aluno_ano_letivo_curso_id_serie_turno_idx" ON "perfil_aluno"("ano_letivo", "curso_id", "serie", "turno");

-- CreateIndex
CREATE UNIQUE INDEX "perfil_aluno_usuario_id_ano_letivo_key" ON "perfil_aluno"("usuario_id", "ano_letivo");

-- CreateIndex
CREATE UNIQUE INDEX "perfil_aluno_matricula_ano_letivo_key" ON "perfil_aluno"("matricula", "ano_letivo");

-- CreateIndex
CREATE UNIQUE INDEX "curso_nome_key" ON "curso"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "curso_sigla_key" ON "curso"("sigla");

-- CreateIndex
CREATE INDEX "comunicado_status_inicio_exibicao_fim_exibicao_idx" ON "comunicado"("status", "inicio_exibicao", "fim_exibicao");

-- CreateIndex
CREATE INDEX "comunicado_inicio_evento_fim_evento_idx" ON "comunicado"("inicio_evento", "fim_evento");

-- CreateIndex
CREATE INDEX "comunicado_ano_letivo_status_idx" ON "comunicado"("ano_letivo", "status");

-- CreateIndex
CREATE INDEX "segmento_alvo_curso_id_serie_turno_idx" ON "segmento_alvo"("curso_id", "serie", "turno");

-- CreateIndex
CREATE INDEX "anexo_comunicado_id_idx" ON "anexo"("comunicado_id");

-- CreateIndex
CREATE INDEX "item_agenda_aluno_id_status_idx" ON "item_agenda"("aluno_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "item_agenda_aluno_id_comunicado_id_key" ON "item_agenda"("aluno_id", "comunicado_id");

-- CreateIndex
CREATE INDEX "solicitacao_autorizacao_status_solicitado_em_idx" ON "solicitacao_autorizacao"("status", "solicitado_em");

-- CreateIndex
CREATE INDEX "solicitacao_autorizacao_comunicado_id_solicitado_em_idx" ON "solicitacao_autorizacao"("comunicado_id", "solicitado_em");

-- CreateIndex
CREATE INDEX "conflito_status_idx" ON "conflito"("status");

-- CreateIndex
CREATE UNIQUE INDEX "conflito_comunicado_a_id_comunicado_b_id_key" ON "conflito"("comunicado_a_id", "comunicado_b_id");

-- CreateIndex
CREATE INDEX "notificacao_usuario_id_lida_em_idx" ON "notificacao"("usuario_id", "lida_em");

-- CreateIndex
CREATE INDEX "log_auditoria_entidade_entidade_id_idx" ON "log_auditoria"("entidade", "entidade_id");

-- CreateIndex
CREATE INDEX "log_auditoria_criado_em_idx" ON "log_auditoria"("criado_em");

-- CreateIndex
CREATE UNIQUE INDEX "sessao_token_hash_key" ON "sessao"("token_hash");

-- CreateIndex
CREATE INDEX "sessao_usuario_id_revogada_em_idx" ON "sessao"("usuario_id", "revogada_em");

-- CreateIndex
CREATE INDEX "sessao_expira_em_idx" ON "sessao"("expira_em");

-- CreateIndex
CREATE UNIQUE INDEX "redefinicao_senha_token_hash_key" ON "redefinicao_senha"("token_hash");

-- CreateIndex
CREATE INDEX "redefinicao_senha_usuario_id_idx" ON "redefinicao_senha"("usuario_id");

-- AddForeignKey
ALTER TABLE "perfil_aluno" ADD CONSTRAINT "perfil_aluno_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "perfil_aluno" ADD CONSTRAINT "perfil_aluno_curso_id_fkey" FOREIGN KEY ("curso_id") REFERENCES "curso"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comunicado" ADD CONSTRAINT "comunicado_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "segmento_alvo" ADD CONSTRAINT "segmento_alvo_comunicado_id_fkey" FOREIGN KEY ("comunicado_id") REFERENCES "comunicado"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "segmento_alvo" ADD CONSTRAINT "segmento_alvo_curso_id_fkey" FOREIGN KEY ("curso_id") REFERENCES "curso"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anexo" ADD CONSTRAINT "anexo_comunicado_id_fkey" FOREIGN KEY ("comunicado_id") REFERENCES "comunicado"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_agenda" ADD CONSTRAINT "item_agenda_aluno_id_fkey" FOREIGN KEY ("aluno_id") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_agenda" ADD CONSTRAINT "item_agenda_comunicado_id_fkey" FOREIGN KEY ("comunicado_id") REFERENCES "comunicado"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitacao_autorizacao" ADD CONSTRAINT "solicitacao_autorizacao_comunicado_id_fkey" FOREIGN KEY ("comunicado_id") REFERENCES "comunicado"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitacao_autorizacao" ADD CONSTRAINT "solicitacao_autorizacao_solicitante_id_fkey" FOREIGN KEY ("solicitante_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitacao_autorizacao" ADD CONSTRAINT "solicitacao_autorizacao_revisor_id_fkey" FOREIGN KEY ("revisor_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conflito" ADD CONSTRAINT "conflito_comunicado_a_id_fkey" FOREIGN KEY ("comunicado_a_id") REFERENCES "comunicado"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conflito" ADD CONSTRAINT "conflito_comunicado_b_id_fkey" FOREIGN KEY ("comunicado_b_id") REFERENCES "comunicado"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conflito" ADD CONSTRAINT "conflito_resolvido_por_fkey" FOREIGN KEY ("resolvido_por") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notificacao" ADD CONSTRAINT "notificacao_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "log_auditoria" ADD CONSTRAINT "log_auditoria_ator_id_fkey" FOREIGN KEY ("ator_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessao" ADD CONSTRAINT "sessao_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "redefinicao_senha" ADD CONSTRAINT "redefinicao_senha_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;
