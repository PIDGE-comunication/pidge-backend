import { Module } from '@nestjs/common';

import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { AgendaModule } from '../agenda/agenda.module';
import { AutorizacoesModule } from '../autorizacoes/autorizacoes.module';
import { ComunicadosModule } from '../comunicados/comunicados.module';
import { ConflitosModule } from '../conflitos/conflitos.module';

/**
 * Painel por papel (§5.11).
 *
 * Só lê, e lê pelos services donos de cada assunto — por isso importa quase
 * todos os módulos de domínio e nenhum deles o importa de volta.
 */
@Module({
  imports: [AgendaModule, ComunicadosModule, ConflitosModule, AutorizacoesModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
