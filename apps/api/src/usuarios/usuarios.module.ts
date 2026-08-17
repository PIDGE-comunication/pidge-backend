import { Module } from '@nestjs/common';

import { ImportacaoService } from './importacao.service';
import { PlanilhaService } from './planilha.service';
import { UsuariosController } from './usuarios.controller';
import { UsuariosService } from './usuarios.service';
import { AuthModule } from '../auth/auth.module';

/** CRUD de contas, importação em lote e perfil de aluno. */
@Module({
  // AuthModule traz SenhaService (hash e senha provisória) e AuthService
  // (revogação de sessões exigida pela §5.2).
  imports: [AuthModule],
  controllers: [UsuariosController],
  providers: [UsuariosService, ImportacaoService, PlanilhaService],
  exports: [UsuariosService],
})
export class UsuariosModule {}
