/**
 * Como uma credencial chega até a pessoa.
 *
 * Existe para o resto do sistema não saber se o caminho é e-mail, SMS ou um
 * papel entregue pelo Super Admin. Hoje só há a fila do SA (§10, item 3): não
 * existe provedor de envio, e o aluno em geral não tem e-mail nenhum.
 */
export interface DestinatarioDeCredencial {
  usuarioId: string;
  nome: string;
  /** Nulo no aluno, que entra pela matrícula e não tem caixa postal. */
  email: string | null;
}

export interface EntregadorDeCredenciais {
  /** Link de `POST /auth/senha/esqueci`. */
  entregarTokenDeRedefinicao(
    destinatario: DestinatarioDeCredencial,
    token: string,
  ): Promise<void>;

  /** Senha gerada por `POST /usuarios`, `/resetar-senha` e a importação. */
  entregarSenhaProvisoria(
    destinatario: DestinatarioDeCredencial,
    senha: string,
  ): Promise<void>;
}

/** Token de injeção: a interface some em runtime. */
export const ENTREGADOR_DE_CREDENCIAIS = Symbol('EntregadorDeCredenciais');
