/** Tipos aceitos em `POST /uploads` (§5.5). */
export const TIPOS_ACEITOS = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
] as const;

export type TipoAceito = (typeof TIPOS_ACEITOS)[number];

/** Máx. 5 MB (§5.5). */
export const TAMANHO_MAXIMO_DO_ANEXO = 5 * 1024 * 1024;

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);
const PDF = Buffer.from('%PDF-', 'latin1');
const RIFF = Buffer.from('RIFF', 'latin1');
const WEBP = Buffer.from('WEBP', 'latin1');

function comecaCom(conteudo: Buffer, assinatura: Buffer, em = 0): boolean {
  return (
    conteudo.length >= em + assinatura.length &&
    conteudo.subarray(em, em + assinatura.length).equals(assinatura)
  );
}

/**
 * Descobre o tipo pelos primeiros bytes do arquivo.
 *
 * O `Content-Type` do multipart é o que o cliente diz que mandou; isto é o que
 * ele mandou de fato. Sem a conferência, um `.exe` renomeado para `.png`
 * entraria como imagem.
 */
export function detectarTipo(conteudo: Buffer): TipoAceito | null {
  if (comecaCom(conteudo, PNG)) return 'image/png';
  if (comecaCom(conteudo, JPEG)) return 'image/jpeg';
  if (comecaCom(conteudo, PDF)) return 'application/pdf';
  // WebP é um contêiner RIFF: "RIFF", quatro bytes de tamanho e "WEBP".
  if (comecaCom(conteudo, RIFF) && comecaCom(conteudo, WEBP, 8)) {
    return 'image/webp';
  }

  return null;
}
