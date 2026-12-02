import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';

import { AuthService } from './auth.service';
import { LimiteDeTentativasGuard } from './limite-de-tentativas';
import type { DadosDaSessao } from './auth.service';
import {
  NOME_DO_COOKIE_DE_REFRESH,
  opcoesDoCookieDeRefresh,
  opcoesParaLimparCookie,
} from './cookie-de-refresh';
import { PermiteSenhaPendente, Publico, UsuarioAtual } from './decorators';
import { EsqueciSenhaDto, RedefinirSenhaDto } from './dto/senha.dto';
import { LoginDto } from './dto/login.dto';
import type { RequisicaoAutenticada } from './requisicao-autenticada';
import { TrocarSenhaDto } from './dto/trocar-senha.dto';
import type {
  RespostaDeEu,
  RespostaDeLogin,
  RespostaDeRefresh,
  UsuarioAutenticado,
} from './tipos';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Publico()
  @UseGuards(LimiteDeTentativasGuard)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Req() requisicao: RequisicaoAutenticada,
    @Res({ passthrough: true }) resposta: Response,
  ): Promise<RespostaDeLogin> {
    const resultado = await this.auth.login(dto, this.dadosDaSessao(requisicao));

    this.gravarCookie(resposta, resultado.refresh.valor, resultado.refresh.expiraEm);

    return resultado.resposta;
  }

  /** Autentica pelo cookie, não pelo header — por isso é `@Publico()`. */
  @Publico()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() requisicao: RequisicaoAutenticada,
    @Res({ passthrough: true }) resposta: Response,
  ): Promise<RespostaDeRefresh> {
    const cookie = this.lerCookie(requisicao);
    const resultado = await this.auth.refresh(
      cookie,
      this.dadosDaSessao(requisicao),
    );

    this.gravarCookie(resposta, resultado.refresh.valor, resultado.refresh.expiraEm);

    return { accessToken: resultado.accessToken };
  }

  /**
   * Liberada para quem está com a senha provisória: sem isso o usuário fica
   * preso na tela de troca, sem conseguir nem sair da conta.
   */
  @PermiteSenhaPendente()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() requisicao: RequisicaoAutenticada,
    @Res({ passthrough: true }) resposta: Response,
  ): Promise<void> {
    await this.auth.logout(this.lerCookie(requisicao));
    resposta.clearCookie(
      NOME_DO_COOKIE_DE_REFRESH,
      opcoesParaLimparCookie(this.config),
    );
  }

  /**
   * Liberada para quem está com a senha provisória: é a rota que o layout do
   * Next usa para descobrir o papel e montar a própria tela de troca.
   */
  @PermiteSenhaPendente()
  @Get('eu')
  async eu(@UsuarioAtual() usuario: UsuarioAutenticado): Promise<RespostaDeEu> {
    return this.auth.eu(usuario.id);
  }

  /** Ao trocar a senha, todas as sessões abertas do usuário caem. */
  @PermiteSenhaPendente()
  @Post('trocar-senha')
  @HttpCode(HttpStatus.NO_CONTENT)
  async trocarSenha(
    @UsuarioAtual() usuario: UsuarioAutenticado,
    @Body() dto: TrocarSenhaDto,
    @Res({ passthrough: true }) resposta: Response,
  ): Promise<void> {
    await this.auth.trocarSenha(usuario.id, dto);
    resposta.clearCookie(
      NOME_DO_COOKIE_DE_REFRESH,
      opcoesParaLimparCookie(this.config),
    );
  }

  /** Sempre 202, exista a conta ou não (§5.1). */
  @Publico()
  @UseGuards(LimiteDeTentativasGuard)
  @Post('senha/esqueci')
  @HttpCode(HttpStatus.ACCEPTED)
  async esqueciSenha(@Body() dto: EsqueciSenhaDto): Promise<void> {
    await this.auth.esqueciSenha(dto);
  }

  @Publico()
  @Post('senha/redefinir')
  @HttpCode(HttpStatus.NO_CONTENT)
  async redefinirSenha(@Body() dto: RedefinirSenhaDto): Promise<void> {
    await this.auth.redefinirSenha(dto);
  }

  private gravarCookie(
    resposta: Response,
    valor: string,
    expiraEm: Date,
  ): void {
    resposta.cookie(
      NOME_DO_COOKIE_DE_REFRESH,
      valor,
      opcoesDoCookieDeRefresh(this.config, expiraEm),
    );
  }

  private lerCookie(requisicao: RequisicaoAutenticada): string | undefined {
    const cookies = requisicao.cookies as Record<string, string> | undefined;
    return cookies?.[NOME_DO_COOKIE_DE_REFRESH];
  }

  private dadosDaSessao(requisicao: RequisicaoAutenticada): DadosDaSessao {
    return {
      ip: requisicao.ip,
      userAgent: requisicao.headers['user-agent'],
    };
  }
}
