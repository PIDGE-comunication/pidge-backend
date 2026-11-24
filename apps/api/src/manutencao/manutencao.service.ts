import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { StatusComunicado } from '@prisma/client';

import { AuditoriaService } from '../auditoria/auditoria.service';
import { PrismaService } from '../comum/prisma/prisma.service';
import { RelogioService } from '../comum/relogio/relogio.service';
import { ConflitoService } from '../conflitos/conflito.service';
import { ARMAZENAMENTO_DE_ARQUIVOS } from '../uploads/armazenamento-de-arquivos';
import type { ArmazenamentoDeArquivos } from '../uploads/armazenamento-de-arquivos';

const UMA_HORA = 60 * 60 * 1000;
const UM_DIA = 24 * UMA_HORA;

/** A primeira rodada espera a API terminar de subir. */
const ATRASO_DA_PRIMEIRA_RODADA = 60 * 1000;

/** Prazos padrão (decididos em 24/11/2026). Cada um se ajusta pelo `.env`. */
const PADROES = {
  ANEXO_ORFAO_HORAS: 24,
  RETENCAO_NOTIFICACAO_LIDA_DIAS: 180,
  RETENCAO_NOTIFICACAO_NAO_LIDA_DIAS: 365,
  RETENCAO_AUDITORIA_DIAS: 5 * 365,
} as const;

type Prazo = keyof typeof PADROES;

export interface ResultadoDaManutencao {
  comunicadosArquivados: number;
  sessoesRemovidas: number;
  redefinicoesRemovidas: number;
  anexosOrfaosRemovidos: number;
  notificacoesRemovidas: number;
  logsRemovidos: number;
}

/**
 * A rotina de manutenção, de hora em hora (decidida em 24/11/2026).
 *
 * - **Arquiva o que venceu.** É a seta "fim da exibição" da §6.1: comunicado
 *   `PUBLICADO` com `fimExibicao` no passado vira `ARQUIVADO`, e os conflitos
 *   dele são resolvidos sem notificar ninguém — o evento já passou. O log de
 *   auditoria registra com ator nulo: quem arquivou foi o sistema.
 * - **Limpa o que expirou:** sessões e tokens de redefinição de senha.
 * - **Apaga anexo órfão** com mais de 24h — enviado e nunca vinculado, ou
 *   tirado do comunicado. Linha primeiro, arquivo depois (§5.5.1).
 * - **Expurga pela política de retenção:** notificação lida há 180 dias, não
 *   lida há 1 ano, log de auditoria há 5 anos.
 *
 * Cada passo é independente: a falha de um vai para o log e não impede os
 * outros. Roda numa instância só da API, que é como o sistema é implantado
 * (o disco dos anexos também é local). `ROTINAS_HABILITADAS=false` desliga —
 * os testes e2e fazem isso e chamam `executar()` quando querem.
 */
@Injectable()
export class ManutencaoService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(ManutencaoService.name);
  private temporizadores: NodeJS.Timeout[] = [];
  private emAndamento = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly conflitos: ConflitoService,
    private readonly auditoria: AuditoriaService,
    private readonly config: ConfigService,
    private readonly relogio: RelogioService,
    @Inject(ARMAZENAMENTO_DE_ARQUIVOS)
    private readonly armazenamento: ArmazenamentoDeArquivos,
  ) {}

  onModuleInit(): void {
    if (this.config.get<string>('ROTINAS_HABILITADAS', 'true') === 'false') {
      this.log.log('Rotina de manutenção desligada (ROTINAS_HABILITADAS=false).');
      return;
    }

    this.temporizadores.push(
      setTimeout(() => void this.rodada(), ATRASO_DA_PRIMEIRA_RODADA),
      setInterval(() => void this.rodada(), UMA_HORA),
    );
  }

  onModuleDestroy(): void {
    for (const temporizador of this.temporizadores) {
      clearTimeout(temporizador);
    }
    this.temporizadores = [];
  }

  /** Uma rodada agendada. Nunca deixa duas correrem ao mesmo tempo. */
  private async rodada(): Promise<void> {
    if (this.emAndamento) {
      return;
    }

    this.emAndamento = true;
    try {
      const resultado = await this.executar();
      this.log.log(`Manutenção concluída: ${JSON.stringify(resultado)}`);
    } finally {
      this.emAndamento = false;
    }
  }

  /** Todos os passos, em sequência. Público para os testes e para uso manual. */
  async executar(): Promise<ResultadoDaManutencao> {
    return {
      comunicadosArquivados: await this.passo('arquivar vencidos', () =>
        this.arquivarVencidos(),
      ),
      sessoesRemovidas: await this.passo('limpar sessões', () =>
        this.limparSessoes(),
      ),
      redefinicoesRemovidas: await this.passo('limpar redefinições', () =>
        this.limparRedefinicoes(),
      ),
      anexosOrfaosRemovidos: await this.passo('apagar anexos órfãos', () =>
        this.apagarAnexosOrfaos(),
      ),
      notificacoesRemovidas: await this.passo('expurgar notificações', () =>
        this.expurgarNotificacoes(),
      ),
      logsRemovidos: await this.passo('expurgar auditoria', () =>
        this.expurgarAuditoria(),
      ),
    };
  }

  /** Comunicado publicado cuja janela de exibição acabou (§6.1). */
  async arquivarVencidos(): Promise<number> {
    const vencidos = await this.prisma.comunicado.findMany({
      where: {
        status: StatusComunicado.PUBLICADO,
        deletadoEm: null,
        fimExibicao: { lt: this.relogio.agora() },
      },
      select: { id: true },
    });

    let arquivados = 0;

    for (const { id } of vencidos) {
      await this.prisma.$transaction(async (tx) => {
        // Confere o status dentro da transação: um gestor pode ter mexido no
        // comunicado entre a busca e aqui.
        const { count } = await tx.comunicado.updateMany({
          where: { id, status: StatusComunicado.PUBLICADO },
          data: { status: StatusComunicado.ARQUIVADO },
        });

        if (count === 0) {
          return;
        }

        await this.conflitos.reavaliar(id, null, tx, { notificar: false });
        await this.auditoria.registrar(
          {
            acao: 'COMUNICADO_ARQUIVADO',
            entidade: 'Comunicado',
            entidadeId: id,
            atorId: null,
            antes: { status: StatusComunicado.PUBLICADO },
            depois: { status: StatusComunicado.ARQUIVADO, motivo: 'FIM_DA_EXIBICAO' },
          },
          tx,
        );

        arquivados += 1;
      });
    }

    return arquivados;
  }

  async limparSessoes(): Promise<number> {
    const { count } = await this.prisma.sessao.deleteMany({
      where: { expiraEm: { lt: this.relogio.agora() } },
    });
    return count;
  }

  async limparRedefinicoes(): Promise<number> {
    const { count } = await this.prisma.redefinicaoDeSenha.deleteMany({
      where: { expiraEm: { lt: this.relogio.agora() } },
    });
    return count;
  }

  /**
   * Anexo sem comunicado há mais de 24h. Linha antes do arquivo, como em
   * `DELETE /uploads/:id` (§5.5.1): se algo falhar no meio, sobra arquivo
   * sem linha — inofensivo —, nunca linha sem arquivo.
   */
  async apagarAnexosOrfaos(): Promise<number> {
    const limite = new Date(
      this.relogio.agora().getTime() - this.prazo('ANEXO_ORFAO_HORAS') * UMA_HORA,
    );

    const orfaos = await this.prisma.anexo.findMany({
      where: { comunicadoId: null, criadoEm: { lt: limite } },
      select: { id: true },
    });

    let apagados = 0;

    for (const { id } of orfaos) {
      // `deleteMany` com a mesma condição: se o anexo foi vinculado entre a
      // busca e aqui, ele não é apagado.
      const { count } = await this.prisma.anexo.deleteMany({
        where: { id, comunicadoId: null },
      });

      if (count === 0) {
        continue;
      }

      try {
        await this.armazenamento.remover(id);
      } catch (erro: unknown) {
        this.log.warn(`Arquivo do anexo órfão ${id} ficou no disco: ${String(erro)}`);
      }

      apagados += 1;
    }

    return apagados;
  }

  /** Lida há mais de 180 dias, ou não lida há mais de um ano. */
  async expurgarNotificacoes(): Promise<number> {
    const agora = this.relogio.agora().getTime();
    const lidaAntesDe = new Date(
      agora - this.prazo('RETENCAO_NOTIFICACAO_LIDA_DIAS') * UM_DIA,
    );
    const criadaAntesDe = new Date(
      agora - this.prazo('RETENCAO_NOTIFICACAO_NAO_LIDA_DIAS') * UM_DIA,
    );

    const { count } = await this.prisma.notificacao.deleteMany({
      where: {
        OR: [
          { lidaEm: { lt: lidaAntesDe } },
          { lidaEm: null, criadoEm: { lt: criadaAntesDe } },
        ],
      },
    });

    return count;
  }

  async expurgarAuditoria(): Promise<number> {
    const antesDe = new Date(
      this.relogio.agora().getTime() -
        this.prazo('RETENCAO_AUDITORIA_DIAS') * UM_DIA,
    );

    const { count } = await this.prisma.logAuditoria.deleteMany({
      where: { criadoEm: { lt: antesDe } },
    });

    return count;
  }

  /** Executa um passo isolado: a falha vai para o log e vale zero. */
  private async passo(nome: string, acao: () => Promise<number>): Promise<number> {
    try {
      return await acao();
    } catch (erro: unknown) {
      this.log.error(
        `Falha na manutenção (${nome})`,
        erro instanceof Error ? erro.stack : String(erro),
      );
      return 0;
    }
  }

  /** O prazo do `.env`, ou o padrão se faltar ou não for um inteiro positivo. */
  private prazo(nome: Prazo): number {
    const bruto = this.config.get<string>(nome);
    const valor = bruto === undefined ? NaN : Number(bruto);

    if (Number.isInteger(valor) && valor > 0) {
      return valor;
    }

    if (bruto !== undefined) {
      this.log.warn(`${nome}="${bruto}" é inválido; usando ${PADROES[nome]}.`);
    }

    return PADROES[nome];
  }
}
