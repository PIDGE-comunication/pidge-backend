import { join } from 'node:path';

import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';

import { AgendaModule } from './agenda/agenda.module';
import { AuditoriaModule } from './auditoria/auditoria.module';
import { AuthModule } from './auth/auth.module';
import { AutorizacoesModule } from './autorizacoes/autorizacoes.module';
import { ComumModule } from './comum/comum.module';
import { FiltroDeExcecaoGlobal } from './comum/erros/filtro-de-excecao-global';
import { ComunicadosModule } from './comunicados/comunicados.module';
import { ConflitosModule } from './conflitos/conflitos.module';
import { CursosModule } from './cursos/cursos.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { NotificacoesModule } from './notificacoes/notificacoes.module';
import { UploadsModule } from './uploads/uploads.module';
import { UsuariosModule } from './usuarios/usuarios.module';

/** O .env fica na raiz do repositório, junto do docker-compose.yml. */
const CAMINHO_DO_ENV = join(__dirname, '..', '..', '..', '.env');

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: CAMINHO_DO_ENV }),
    ComumModule,

    // Módulos de domínio (seção 9 da especificação). Ainda sem controllers.
    AuthModule,
    UsuariosModule,
    CursosModule,
    ComunicadosModule,
    ConflitosModule,
    AutorizacoesModule,
    AgendaModule,
    NotificacoesModule,
    UploadsModule,
    AuditoriaModule,
    DashboardModule,
  ],
  providers: [
    // Registrado por DI para que o filtro receba o RelogioService.
    { provide: APP_FILTER, useClass: FiltroDeExcecaoGlobal },
  ],
})
export class AppModule {}
