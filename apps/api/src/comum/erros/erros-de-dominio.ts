import { CODIGOS_DE_ERRO } from './codigos-de-erro';
import { DetalhesDoErro, ErroDeDominio } from './erro-de-dominio';

/**
 * Uma classe por código da tabela 4.1 da especificação.
 * Nenhuma delas é lançada ainda — os módulos de domínio só chegam nas tarefas
 * seguintes da ordem de implementação (seção 11).
 */

/** 401 — login incorreto. */
export class CredenciaisInvalidas extends ErroDeDominio {
  constructor(
    mensagem = 'E-mail ou senha inválidos.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'CREDENCIAIS_INVALIDAS',
      mensagem,
      CODIGOS_DE_ERRO.CREDENCIAIS_INVALIDAS,
      detalhes,
    );
  }
}

/** 403 — `ativo = false`. */
export class ContaDesativada extends ErroDeDominio {
  constructor(
    mensagem = 'Esta conta está desativada.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'CONTA_DESATIVADA',
      mensagem,
      CODIGOS_DE_ERRO.CONTA_DESATIVADA,
      detalhes,
    );
  }
}

/** 403 — `precisaTrocarSenha = true` em rota que não seja a de troca. */
export class TrocaDeSenhaObrigatoria extends ErroDeDominio {
  constructor(
    mensagem = 'É necessário trocar a senha antes de continuar.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'TROCA_DE_SENHA_OBRIGATORIA',
      mensagem,
      CODIGOS_DE_ERRO.TROCA_DE_SENHA_OBRIGATORIA,
      detalhes,
    );
  }
}

/** 403 — papel insuficiente. */
export class SemPermissao extends ErroDeDominio {
  constructor(
    mensagem = 'Você não tem permissão para executar esta ação.',
    detalhes?: DetalhesDoErro,
  ) {
    super('SEM_PERMISSAO', mensagem, CODIGOS_DE_ERRO.SEM_PERMISSAO, detalhes);
  }
}

/** 403 — grêmio/admin tentando editar comunicado de terceiro. */
export class NaoEAutor extends ErroDeDominio {
  constructor(
    mensagem = 'Apenas o autor do comunicado pode executar esta ação.',
    detalhes?: DetalhesDoErro,
  ) {
    super('NAO_E_AUTOR', mensagem, CODIGOS_DE_ERRO.NAO_E_AUTOR, detalhes);
  }
}

/** 403 — grêmio tentando publicar sem aprovação. */
export class AguardandoAutorizacao extends ErroDeDominio {
  constructor(
    mensagem = 'Este comunicado depende de autorização do Super Admin para ser publicado.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'AGUARDANDO_AUTORIZACAO',
      mensagem,
      CODIGOS_DE_ERRO.AGUARDANDO_AUTORIZACAO,
      detalhes,
    );
  }
}

/** 409 — transição de status não permitida. */
export class TransicaoInvalida extends ErroDeDominio {
  constructor(
    mensagem = 'Transição de status não permitida.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'TRANSICAO_INVALIDA',
      mensagem,
      CODIGOS_DE_ERRO.TRANSICAO_INVALIDA,
      detalhes,
    );
  }
}

/** 409 — conflito detectado e não confirmado. */
export class ConflitoDeAgenda extends ErroDeDominio {
  constructor(
    mensagem = 'Existem comunicados conflitantes para o mesmo público.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'CONFLITO_DE_AGENDA',
      mensagem,
      CODIGOS_DE_ERRO.CONFLITO_DE_AGENDA,
      detalhes,
    );
  }
}

/** 422 — dispensa sem texto ou com menos de 10 caracteres. */
export class JustificativaObrigatoria extends ErroDeDominio {
  constructor(
    mensagem = 'A justificativa é obrigatória e precisa ter ao menos 10 caracteres.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'JUSTIFICATIVA_OBRIGATORIA',
      mensagem,
      CODIGOS_DE_ERRO.JUSTIFICATIVA_OBRIGATORIA,
      detalhes,
    );
  }
}

/** 422 — tentativa de desmarcar obrigatório via `DELETE /agenda`. */
export class DispensaNaoPermitida extends ErroDeDominio {
  constructor(
    mensagem = 'Comunicados obrigatórios só saem da agenda por meio de dispensa justificada.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'DISPENSA_NAO_PERMITIDA',
      mensagem,
      CODIGOS_DE_ERRO.DISPENSA_NAO_PERMITIDA,
      detalhes,
    );
  }
}

/** 422 — segmentação não atinge nenhum aluno. */
export class SegmentoVazio extends ErroDeDominio {
  constructor(
    mensagem = 'A segmentação escolhida não atinge nenhum aluno.',
    detalhes?: DetalhesDoErro,
  ) {
    super('SEGMENTO_VAZIO', mensagem, CODIGOS_DE_ERRO.SEGMENTO_VAZIO, detalhes);
  }
}

/** 422 — `fim <= inicio` ou evento fora da janela de exibição. */
export class JanelaInvalida extends ErroDeDominio {
  constructor(
    mensagem = 'A janela de datas informada é inválida.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'JANELA_INVALIDA',
      mensagem,
      CODIGOS_DE_ERRO.JANELA_INVALIDA,
      detalhes,
    );
  }
}
