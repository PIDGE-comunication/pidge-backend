import { CODIGOS_DE_ERRO } from './codigos-de-erro';
import { DetalhesDoErro, ErroDeDominio } from './erro-de-dominio';

/**
 * Uma classe por código da tabela 4.1 da especificação, na mesma ordem dela.
 * Nunca lance `HttpException` genérica: é daqui que sai o `codigo` que o
 * frontend lê.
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

/*
 * Daqui para baixo, os códigos incorporados à tabela 4.1 em 17/08/2026. Vieram
 * do CRUD das §5.2 e §5.3, que a tabela original não cobria.
 */

/** 404 — id de usuário que não existe ou já foi excluído. */
export class UsuarioNaoEncontrado extends ErroDeDominio {
  constructor(
    mensagem = 'Usuário não encontrado.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'USUARIO_NAO_ENCONTRADO',
      mensagem,
      CODIGOS_DE_ERRO.USUARIO_NAO_ENCONTRADO,
      detalhes,
    );
  }
}

/** 404 — id de curso que não existe. */
export class CursoNaoEncontrado extends ErroDeDominio {
  constructor(mensagem = 'Curso não encontrado.', detalhes?: DetalhesDoErro) {
    super(
      'CURSO_NAO_ENCONTRADO',
      mensagem,
      CODIGOS_DE_ERRO.CURSO_NAO_ENCONTRADO,
      detalhes,
    );
  }
}

/** 404 — comunicado inexistente ou já excluído. */
export class ComunicadoNaoEncontrado extends ErroDeDominio {
  constructor(
    mensagem = 'Comunicado não encontrado.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'COMUNICADO_NAO_ENCONTRADO',
      mensagem,
      CODIGOS_DE_ERRO.COMUNICADO_NAO_ENCONTRADO,
      detalhes,
    );
  }
}

/** 404 — ano letivo não cadastrado. */
export class AnoLetivoNaoEncontrado extends ErroDeDominio {
  constructor(
    mensagem = 'Ano letivo não encontrado.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'ANO_LETIVO_NAO_ENCONTRADO',
      mensagem,
      CODIGOS_DE_ERRO.ANO_LETIVO_NAO_ENCONTRADO,
      detalhes,
    );
  }
}

/** 409 — outro usuário já usa este e-mail. */
export class EmailEmUso extends ErroDeDominio {
  constructor(
    mensagem = 'Já existe uma conta com este e-mail.',
    detalhes?: DetalhesDoErro,
  ) {
    super('EMAIL_EM_USO', mensagem, CODIGOS_DE_ERRO.EMAIL_EM_USO, detalhes);
  }
}

/** 409 — matrícula já usada neste ano letivo. */
export class MatriculaEmUso extends ErroDeDominio {
  constructor(
    mensagem = 'Esta matrícula já está em uso neste ano letivo.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'MATRICULA_EM_USO',
      mensagem,
      CODIGOS_DE_ERRO.MATRICULA_EM_USO,
      detalhes,
    );
  }
}

/** 409 — nome ou sigla de curso repetidos. `detalhes.campo` diz qual. */
export class CursoDuplicado extends ErroDeDominio {
  constructor(
    mensagem = 'Já existe um curso com este nome ou sigla.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'CURSO_DUPLICADO',
      mensagem,
      CODIGOS_DE_ERRO.CURSO_DUPLICADO,
      detalhes,
    );
  }
}

/** 409 — `DELETE /cursos/:id` com alunos vinculados (§5.3). */
export class CursoComAlunos extends ErroDeDominio {
  constructor(
    mensagem = 'Este curso não pode ser excluído porque tem alunos vinculados.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'CURSO_COM_ALUNOS',
      mensagem,
      CODIGOS_DE_ERRO.CURSO_COM_ALUNOS,
      detalhes,
    );
  }
}

/** 409 — ano letivo já cadastrado. */
export class AnoLetivoDuplicado extends ErroDeDominio {
  constructor(
    mensagem = 'Este ano letivo já está cadastrado.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'ANO_LETIVO_DUPLICADO',
      mensagem,
      CODIGOS_DE_ERRO.ANO_LETIVO_DUPLICADO,
      detalhes,
    );
  }
}

/**
 * 409 — nenhum ano letivo marcado como corrente.
 * Bloqueia tudo que dependa de saber em que ano a escola está.
 */
export class AnoLetivoNaoConfigurado extends ErroDeDominio {
  constructor(
    mensagem = 'Nenhum ano letivo está definido como corrente. Configure em Anos letivos.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'ANO_LETIVO_NAO_CONFIGURADO',
      mensagem,
      CODIGOS_DE_ERRO.ANO_LETIVO_NAO_CONFIGURADO,
      detalhes,
    );
  }
}

/** 422 — arquivo de importação ilegível ou em formato não suportado (§5.2). */
export class PlanilhaInvalida extends ErroDeDominio {
  constructor(
    mensagem = 'Não foi possível ler a planilha enviada.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'PLANILHA_INVALIDA',
      mensagem,
      CODIGOS_DE_ERRO.PLANILHA_INVALIDA,
      detalhes,
    );
  }
}

/** 422 — anexo inexistente ou já preso a outro comunicado (§5.5). */
export class AnexoInvalido extends ErroDeDominio {
  constructor(mensagem = 'Anexo inválido.', detalhes?: DetalhesDoErro) {
    super('ANEXO_INVALIDO', mensagem, CODIGOS_DE_ERRO.ANEXO_INVALIDO, detalhes);
  }
}

/*
 * Incorporado à tabela 4.1 em 05/10/2026, com as rotas da agenda (§5.8).
 */

/**
 * 422 — o nível do comunicado não combina com a ação: marcar na agenda o que
 * não é `OPCIONAL`, ou dispensar o que não é `OBRIGATORIO`.
 */
export class NivelIncompativel extends ErroDeDominio {
  constructor(
    mensagem = 'O nível deste comunicado não permite esta ação.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'NIVEL_INCOMPATIVEL',
      mensagem,
      CODIGOS_DE_ERRO.NIVEL_INCOMPATIVEL,
      detalhes,
    );
  }
}

/** 404 — conflito inexistente (§5.7). Incorporado em 05/10/2026. */
export class ConflitoNaoEncontrado extends ErroDeDominio {
  constructor(
    mensagem = 'Conflito não encontrado.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'CONFLITO_NAO_ENCONTRADO',
      mensagem,
      CODIGOS_DE_ERRO.CONFLITO_NAO_ENCONTRADO,
      detalhes,
    );
  }
}

/** 404 — solicitação de autorização inexistente (§5.6). Incorporado em 05/10/2026. */
export class AutorizacaoNaoEncontrada extends ErroDeDominio {
  constructor(
    mensagem = 'Solicitação de autorização não encontrada.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'AUTORIZACAO_NAO_ENCONTRADA',
      mensagem,
      CODIGOS_DE_ERRO.AUTORIZACAO_NAO_ENCONTRADA,
      detalhes,
    );
  }
}

/**
 * 404 — notificação inexistente ou de outro usuário (§5.10). Incorporado em
 * 05/10/2026.
 */
export class NotificacaoNaoEncontrada extends ErroDeDominio {
  constructor(
    mensagem = 'Notificação não encontrada.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'NOTIFICACAO_NAO_ENCONTRADA',
      mensagem,
      CODIGOS_DE_ERRO.NOTIFICACAO_NAO_ENCONTRADA,
      detalhes,
    );
  }
}

/**
 * 409 — relatório de engajamento de comunicado que não está `PUBLICADO` nem
 * `ARQUIVADO` (§5.9.1). Incorporado em 24/11/2026.
 */
export class RelatorioIndisponivel extends ErroDeDominio {
  constructor(
    mensagem = 'O relatório só existe para comunicado publicado ou arquivado.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'RELATORIO_INDISPONIVEL',
      mensagem,
      CODIGOS_DE_ERRO.RELATORIO_INDISPONIVEL,
      detalhes,
    );
  }
}

/**
 * 422 — Super Admin tentando desativar ou excluir a própria conta. Protege o
 * último SA de trancar o sistema: só um SA ativo age sobre um SA, então o
 * último nunca consegue se derrubar. Incorporado em 24/11/2026.
 */
export class OperacaoNaPropriaConta extends ErroDeDominio {
  constructor(
    mensagem = 'Esta operação não pode ser feita na própria conta.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'OPERACAO_NA_PROPRIA_CONTA',
      mensagem,
      CODIGOS_DE_ERRO.OPERACAO_NA_PROPRIA_CONTA,
      detalhes,
    );
  }
}

/**
 * 422 — matrícula nova, transferência ou linha de importação para um curso
 * desativado. Quem já estava matriculado nele segue normalmente.
 * Incorporado em 24/11/2026.
 */
export class CursoInativo extends ErroDeDominio {
  constructor(
    mensagem = 'Este curso está desativado e não aceita matrícula nova.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'CURSO_INATIVO',
      mensagem,
      CODIGOS_DE_ERRO.CURSO_INATIVO,
      detalhes,
    );
  }
}

/**
 * 422 — credencial que não combina com o papel da conta: matrícula para quem
 * não é aluno, ou conta de gestão sem e-mail (o e-mail é o login dela).
 * Incorporado em 24/11/2026.
 */
export class CredencialIncompativel extends ErroDeDominio {
  constructor(
    mensagem = 'Esta credencial não se aplica a este tipo de conta.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'CREDENCIAL_INCOMPATIVEL',
      mensagem,
      CODIGOS_DE_ERRO.CREDENCIAL_INCOMPATIVEL,
      detalhes,
    );
  }
}

/**
 * 429 — tentativas demais de login ou de "esqueci a senha" para o mesmo
 * identificador, ou requisições demais do mesmo IP. A conta nunca é
 * bloqueada: o limite cai sozinho em um minuto. Incorporado em 24/11/2026.
 */
export class MuitasTentativas extends ErroDeDominio {
  constructor(
    mensagem = 'Muitas tentativas seguidas. Aguarde um minuto e tente de novo.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'MUITAS_TENTATIVAS',
      mensagem,
      CODIGOS_DE_ERRO.MUITAS_TENTATIVAS,
      detalhes,
    );
  }
}
