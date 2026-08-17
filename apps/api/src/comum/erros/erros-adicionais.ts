import { CODIGOS_ADICIONAIS } from './codigos-de-erro';
import { DetalhesDoErro, ErroDeDominio } from './erro-de-dominio';

/**
 * Exceções para os códigos que a tabela 4.1 não cobre.
 * Ver o comentário de `CODIGOS_ADICIONAIS`: são proposta, não especificação.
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
      CODIGOS_ADICIONAIS.USUARIO_NAO_ENCONTRADO,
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
      CODIGOS_ADICIONAIS.CURSO_NAO_ENCONTRADO,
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
    super('EMAIL_EM_USO', mensagem, CODIGOS_ADICIONAIS.EMAIL_EM_USO, detalhes);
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
      CODIGOS_ADICIONAIS.MATRICULA_EM_USO,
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
      CODIGOS_ADICIONAIS.CURSO_DUPLICADO,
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
      CODIGOS_ADICIONAIS.COMUNICADO_NAO_ENCONTRADO,
      detalhes,
    );
  }
}

/** 422 — anexo inexistente ou já preso a outro comunicado (§5.5). */
export class AnexoInvalido extends ErroDeDominio {
  constructor(
    mensagem = 'Anexo inválido.',
    detalhes?: DetalhesDoErro,
  ) {
    super(
      'ANEXO_INVALIDO',
      mensagem,
      CODIGOS_ADICIONAIS.ANEXO_INVALIDO,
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
      CODIGOS_ADICIONAIS.ANO_LETIVO_NAO_ENCONTRADO,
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
      CODIGOS_ADICIONAIS.ANO_LETIVO_DUPLICADO,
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
      CODIGOS_ADICIONAIS.ANO_LETIVO_NAO_CONFIGURADO,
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
      CODIGOS_ADICIONAIS.PLANILHA_INVALIDA,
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
      CODIGOS_ADICIONAIS.CURSO_COM_ALUNOS,
      detalhes,
    );
  }
}
