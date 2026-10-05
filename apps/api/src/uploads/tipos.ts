/** Resposta de `POST /uploads` (§5.5). */
export interface UploadCriado {
  id: string;
  url: string;
  mimeType: string;
}

/** O que `GET /uploads/:id/arquivo` precisa para responder. */
export interface ArquivoDoAnexo {
  conteudo: Buffer;
  mimeType: string;
  nomeArquivo: string;
}

/** O que o `UploadsService` usa do arquivo que o multer entrega. */
export interface ArquivoRecebido {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
}
