import { Papel } from '@prisma/client';

/** Linhas da matriz da seção 7 que têm escopo, e não só sim/não. */
export type EscopoDeLeitura = 'todos' | 'proprios' | 'nenhum';

/**
 * Matriz de permissões da seção 7 da especificação, transcrita.
 * É o que `GET /auth/eu` devolve como "permissões efetivas", para o front
 * decidir o que renderizar sem precisar reimplementar a tabela.
 */
export class PermissoesEfetivas {
  gerenciarContas!: boolean;
  importarAlunos!: boolean;
  gerenciarCursos!: boolean;
  criarComunicado!: boolean;
  publicarDireto!: boolean;
  solicitarAutorizacao!: boolean;
  aprovarAutorizacao!: boolean;
  verComunicados!: EscopoDeLeitura;
  editarComunicadoDeTerceiro!: boolean;
  verParticipantes!: EscopoDeLeitura;
  autorizarConvivencia!: boolean;
  marcarAgenda!: boolean;
  dispensarObrigatorio!: boolean;
  verAuditoria!: boolean;
}

const PERMISSOES: Record<Papel, PermissoesEfetivas> = {
  [Papel.SUPER_ADMIN]: {
    gerenciarContas: true,
    importarAlunos: true,
    gerenciarCursos: true,
    criarComunicado: true,
    publicarDireto: true,
    solicitarAutorizacao: false,
    aprovarAutorizacao: true,
    verComunicados: 'todos',
    editarComunicadoDeTerceiro: true,
    verParticipantes: 'todos',
    autorizarConvivencia: true,
    marcarAgenda: false,
    dispensarObrigatorio: false,
    verAuditoria: true,
  },
  [Papel.ADMIN]: {
    gerenciarContas: false,
    importarAlunos: false,
    gerenciarCursos: false,
    criarComunicado: true,
    publicarDireto: true,
    solicitarAutorizacao: false,
    aprovarAutorizacao: false,
    verComunicados: 'todos',
    editarComunicadoDeTerceiro: false,
    verParticipantes: 'proprios',
    autorizarConvivencia: false,
    marcarAgenda: false,
    dispensarObrigatorio: false,
    verAuditoria: false,
  },
  [Papel.GREMIO]: {
    gerenciarContas: false,
    importarAlunos: false,
    gerenciarCursos: false,
    criarComunicado: true,
    publicarDireto: false,
    solicitarAutorizacao: true,
    aprovarAutorizacao: false,
    verComunicados: 'todos',
    editarComunicadoDeTerceiro: false,
    verParticipantes: 'proprios',
    autorizarConvivencia: false,
    marcarAgenda: false,
    dispensarObrigatorio: false,
    verAuditoria: false,
  },
  [Papel.ALUNO]: {
    gerenciarContas: false,
    importarAlunos: false,
    gerenciarCursos: false,
    criarComunicado: false,
    publicarDireto: false,
    solicitarAutorizacao: false,
    aprovarAutorizacao: false,
    // "só os seus" na matriz: para o aluno, os comunicados do seu segmento.
    verComunicados: 'proprios',
    editarComunicadoDeTerceiro: false,
    verParticipantes: 'nenhum',
    autorizarConvivencia: false,
    marcarAgenda: true,
    dispensarObrigatorio: true,
    verAuditoria: false,
  },
};

export function permissoesDe(papel: Papel): PermissoesEfetivas {
  return PERMISSOES[papel];
}
