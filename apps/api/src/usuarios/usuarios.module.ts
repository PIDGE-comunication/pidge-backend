import { Module } from '@nestjs/common';

import { ImportacaoService } from './importacao.service';
import { PlanilhaService } from './planilha.service';
import { UsuariosController } from './usuarios.controller';
import { UsuariosService } from './usuarios.service';
import { AgendaModule } from '../agenda/agenda.module';
import { AuthModule } from '../auth/auth.module';

/** CRUD de contas, importação em lote e perfil de aluno. */
@Module({
  // AuthModule traz SenhaService (hash e senha provisória) e AuthService
  // (revogação de sessões exigida pela §5.2). AgendaModule traz o fan-out do
  // aluno novo (§2.4).
  imports: [AuthModule, AgendaModule],
  controllers: [UsuariosController],
  providers: [UsuariosService, ImportacaoService, PlanilhaService],
  exports: [UsuariosService],
})
export class UsuariosModule {}
