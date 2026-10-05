-- AlterTable
ALTER TABLE "anexo" ADD COLUMN     "enviado_por_id" TEXT;

-- AddForeignKey
ALTER TABLE "anexo" ADD CONSTRAINT "anexo_enviado_por_id_fkey" FOREIGN KEY ("enviado_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
