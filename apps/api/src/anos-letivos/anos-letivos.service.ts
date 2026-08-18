import { Injectable } from '@nestjs/common';
import { AnoLetivo } from '@prisma/client';

import {
  AtualizarAnoLetivoDto,
  CriarAnoLetivoDto,
} from './dto/ano-letivo.dto';
import {
  AnoLetivoDuplicado,
  AnoLetivoNaoConfigurado,
  AnoLetivoNaoEncontrado,
} from '../comum/erros/erros-de-dominio';
import { JanelaInvalida } from '../comum/erros/erros-de-dominio';
import { PrismaService } from '../comum/prisma/prisma.service';

@Injectable()
export class AnosLetivosService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(): Promise<AnoLetivo[]> {
    return this.prisma.anoLetivo.findMany({ orderBy: { ano: 'desc' } });
  }

  /**
   * O ano letivo corrente. Lança se ninguém marcou nenhum — é melhor falhar
   * alto do que resolver público-alvo contra um ano adivinhado.
   */
  async corrente(): Promise<AnoLetivo> {
    const ano = await this.prisma.anoLetivo.findFirst({
      where: { corrente: true },
    });

    if (ano === null) {
      throw new AnoLetivoNaoConfigurado();
    }

    return ano;
  }

  /** Atalho para quem só precisa do número. */
  async anoCorrente(): Promise<number> {
    return (await this.corrente()).ano;
  }

  async buscar(ano: number): Promise<AnoLetivo> {
    const registro = await this.prisma.anoLetivo.findUnique({ where: { ano } });

    if (registro === null) {
      throw new AnoLetivoNaoEncontrado(
        `O ano letivo de ${String(ano)} não está cadastrado.`,
      );
    }

    return registro;
  }

  async criar(dto: CriarAnoLetivoDto): Promise<AnoLetivo> {
    this.validarJanela(dto.inicioEm, dto.fimEm);

    const existente = await this.prisma.anoLetivo.findUnique({
      where: { ano: dto.ano },
    });

    if (existente !== null) {
      throw new AnoLetivoDuplicado(
        `O ano letivo de ${String(dto.ano)} já está cadastrado.`,
      );
    }

    // O primeiro ano cadastrado já entra como corrente: sem isso o sistema
    // nasce inutilizável, com tudo travado em ANO_LETIVO_NAO_CONFIGURADO.
    const primeiro = (await this.prisma.anoLetivo.count()) === 0;

    return this.prisma.anoLetivo.create({
      data: { ...dto, corrente: primeiro },
    });
  }

  async atualizar(
    ano: number,
    dto: AtualizarAnoLetivoDto,
  ): Promise<AnoLetivo> {
    const atual = await this.buscar(ano);

    this.validarJanela(
      dto.inicioEm ?? atual.inicioEm,
      dto.fimEm ?? atual.fimEm,
    );

    return this.prisma.anoLetivo.update({ where: { ano }, data: dto });
  }

  /**
   * Vira o ano. Em transação, porque "exatamente um corrente" não é garantido
   * pelo banco: o Postgres não tem índice único parcial expressável no Prisma,
   * então este service é o único escritor autorizado da coluna.
   */
  async tornarCorrente(ano: number): Promise<AnoLetivo> {
    await this.buscar(ano);

    const [, atualizado] = await this.prisma.$transaction([
      this.prisma.anoLetivo.updateMany({
        where: { corrente: true },
        data: { corrente: false },
      }),
      this.prisma.anoLetivo.update({
        where: { ano },
        data: { corrente: true },
      }),
    ]);

    return atualizado;
  }

  private validarJanela(inicioEm: Date, fimEm: Date): void {
    if (fimEm <= inicioEm) {
      throw new JanelaInvalida(
        'O fim do ano letivo precisa ser depois do início.',
        { inicioEm, fimEm },
      );
    }
  }
}
