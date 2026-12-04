/**
 * Formato da matrícula (RM) do aluno: exatamente 8 dígitos, só números,
 * como 20240018. Decidido pelo dono do projeto em 04/12/2026.
 *
 * Vale para toda matrícula que entra pela API: cadastro, troca de credenciais
 * e importação. O login não valida o formato: quem digita errado recebe a
 * mesma resposta de credencial inválida, sem dica do que existe.
 */
export const FORMATO_DA_MATRICULA = /^\d{8}$/;

export const MENSAGEM_DA_MATRICULA =
  'A matrícula (RM) tem 8 dígitos, só números. Ex.: 20240018.';
