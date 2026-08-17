-- CreateEnum
CREATE TYPE "tipo_de_credencial" AS ENUM ('SENHA_PROVISORIA', 'REDEFINICAO_DE_SENHA');

-- CreateTable
CREATE TABLE "ano_letivo" (
    "ano" INTEGER NOT NULL,
    "inicio_em" TIMESTAMP(3) NOT NULL,
    "fim_em" TIMESTAMP(3) NOT NULL,
    "corrente" BOOLEAN NOT NULL DEFAULT false,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ano_letivo_pkey" PRIMARY KEY ("ano")
);

-- CreateTable
CREATE TABLE "entrega_pendente" (
    "id" TEXT NOT NULL,
    "usuario_id" TEXT NOT NULL,
    "tipo" "tipo_de_credencial" NOT NULL,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "entregue_em" TIMESTAMP(3),
    "entregue_por_id" TEXT,

    CONSTRAINT "entrega_pendente_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ano_letivo_corrente_idx" ON "ano_letivo"("corrente");

-- CreateIndex
CREATE INDEX "entrega_pendente_entregue_em_criado_em_idx" ON "entrega_pendente"("entregue_em", "criado_em");

-- CreateIndex
CREATE INDEX "entrega_pendente_usuario_id_idx" ON "entrega_pendente"("usuario_id");

-- AddForeignKey
ALTER TABLE "entrega_pendente" ADD CONSTRAINT "entrega_pendente_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entrega_pendente" ADD CONSTRAINT "entrega_pendente_entregue_por_id_fkey" FOREIGN KEY ("entregue_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
