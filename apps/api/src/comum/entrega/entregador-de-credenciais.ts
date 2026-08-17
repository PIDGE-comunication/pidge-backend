/**
 * Como uma credencial chega até a pessoa.
 *
 * Existe para o resto do sistema não saber se o caminho é e-mail, SMS ou um
 * papel entregue pelo Super Admin. Hoje há uma única implementação, que escreve
 * no log — suficiente para desenvolvimento, inaceitável em produção.
 *
 * A decisão de §10 item 3 foi e-mail transacional; falta escolher o provedor.
 * Ver docs/pendencias-tecnicas.md, item 2.
 */
export interface DestinatarioDeCredencial {
  usuarioId: string;
  nome: string;
  email: string;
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
