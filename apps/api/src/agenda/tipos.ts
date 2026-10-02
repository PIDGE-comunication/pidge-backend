import { NivelObrig, Prisma, StatusItemAgenda } from '@prisma/client';

/**
 * Os campos de `ItemAgenda` que saem na resposta, com o comunicado embutido.
 *
 * É uma seleção só para a agenda do aluno (§5.8) e para a visão de auditoria do
 * Super Admin (`GET /usuarios/:id/agenda`, §5.2): as duas mostram o mesmo item
 * e não podem divergir de formato.
 */
export const SELECAO_DO_ITEM = {
  id: true,
  status: true,
  automatico: true,
  justificativa: true,
  marcadoEm: true,
  dispensadoEm: true,
  lidoEm: true,
  criadoEm: true,
  comunicado: {
    select: {
      id: true,
      titulo: true,
      nivel: true,
      inicioEvento: true,
      fimEvento: true,
      local: true,
    },
  },
} satisfies Prisma.ItemAgendaSelect;

/** Item da agenda como a API o devolve. */
export interface ItemDeAgenda {
  id: string;
  status: StatusItemAgenda;
  /** `true` = veio do fan-out de um `OBRIGATORIO` (§2.4). */
  automatico: boolean;
  justificativa: string | null;
  /** Preenchido quando o aluno marcou um `OPCIONAL` por conta própria (§5.8.1). */
  marcadoEm: Date | null;
  dispensadoEm: Date | null;
  lidoEm: Date | null;
  criadoEm: Date;
  comunicado: {
    id: string;
    titulo: string;
    nivel: NivelObrig;
    inicioEvento: Date | null;
    fimEvento: Date | null;
    local: string | null;
  };
}

/**
 * A regra da §5.8.1: o item está na agenda se, e somente se,
 * `automatico = true` ou `marcadoEm != null`. O resto é registro de leitura.
 *
 * Vai sempre dentro de um `AND`, para não disputar a chave `OR` com outro
 * filtro da mesma consulta.
 */
export const ESTA_NA_AGENDA = {
  OR: [{ automatico: true }, { marcadoEm: { not: null } }],
} satisfies Prisma.ItemAgendaWhereInput;
