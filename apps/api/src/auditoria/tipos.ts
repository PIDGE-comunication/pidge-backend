import { Papel } from '@prisma/client';

/** Item de `GET /auditoria` (§5.11). */
export class LogDeAuditoria {
  id!: string;
  acao!: string;
  entidade!: string;
  entidadeId!: string;
  payloadAntes!: unknown;
  payloadDepois!: unknown;
  ip!: string | null;
  criadoEm!: Date;
  /** Nulo quando a conta de quem agiu foi removida do banco. */
  ator!: { id: string; nome: string; papel: Papel } | null;
}
