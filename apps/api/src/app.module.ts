import { join } from 'node:path';

import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';

import { AgendaModule } from './agenda/agenda.module';
import { AnosLetivosModule } from './anos-letivos/anos-letivos.module';
import { AuditoriaModule } from './auditoria/auditoria.module';
import { ContextoDaRequisicaoMiddleware } from './auditoria/contexto-da-requisicao';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { PapeisGuard } from './auth/guards/papeis.guard';
import { TrocaDeSenhaGuard } from './auth/guards/troca-de-senha.guard';
import { AutorizacoesModule } from './autorizacoes/autorizacoes.module';
import { ComumModule } from './comum/comum.module';
import { FiltroDeExcecaoGlobal } from './comum/erros/filtro-de-excecao-global';
import { ManutencaoModule } from './manutencao/manutencao.module';
import { ComunicadosModule } from './comunicados/comunicados.module';
import { ConflitosModule } from './conflitos/conflitos.module';
import { CursosModule } from './cursos/cursos.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { NotificacoesModule } from './notificacoes/notificacoes.module';
import { RelatoriosModule } from './relatorios/relatorios.module';
import { SaudeModule } from './saude/saude.module';
import { UploadsModule } from './uploads/uploads.module';
import { UsuariosModule } from './usuarios/usuarios.module';

/** O .env fica na raiz do repositório, junto do docker-compose.yml. */
const CAMINHO_DO_ENV = join(__dirname, '..', '..', '..', '.env');

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: CAMINHO_DO_ENV }),
    ComumModule,

    // Módulos de domínio (seção 9 da especificação).
    AuthModule,
    UsuariosModule,
    CursosModule,
    // Fora da lista da seção 9: veio da decisão sobre o item 2 da seção 10.
    AnosLetivosModule,
    ComunicadosModule,
    ConflitosModule,
    AutorizacoesModule,
    AgendaModule,
    NotificacoesModule,
    UploadsModule,
    AuditoriaModule,
    DashboardModule,
    // Relatórios de engajamento (§5.9).
    RelatoriosModule,
    // Rotina de hora em hora: fim da exibição, limpeza e retenção.
    ManutencaoModule,
    // GET /saude, para o healthcheck e o monitoramento.
    SaudeModule,
  ],
  providers: [
    // Registrado por DI para que o filtro receba o RelogioService.
    { provide: APP_FILTER, useClass: FiltroDeExcecaoGlobal },

    // Cascata de guards da seção 4, nesta ordem: autentica, checa se a troca
    // de senha está pendente e só então confere o papel.
    //
    // O terceiro elo da cascata — o PolicyGuard, de posse e escopo por recurso
    // — existe desde a tarefa 4 como ComunicadoPolicyService, e não como guard:
    // toda regra dele depende do recurso já carregado. É divergência de forma,
    // não de efeito. Ver docs/pendencias-tecnicas.md, item 1.
    { provide: APP_GUARD, useExisting: JwtAuthGuard },
    { provide: APP_GUARD, useExisting: TrocaDeSenhaGuard },
    { provide: APP_GUARD, useExisting: PapeisGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumidor: MiddlewareConsumer): void {
    // Em toda rota: é de onde o `LogAuditoria` tira o IP de quem agiu.
    consumidor.apply(ContextoDaRequisicaoMiddleware).forRoutes('{*caminho}');
  }
}
