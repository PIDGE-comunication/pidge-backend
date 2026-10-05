import { detectarTipo } from './tipo-de-arquivo';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const PDF = Buffer.from('%PDF-1.7\n%resto', 'latin1');
const WEBP = Buffer.concat([
  Buffer.from('RIFF', 'latin1'),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from('WEBPVP8 ', 'latin1'),
]);

describe('detectarTipo', () => {
  it.each([
    ['image/png', PNG],
    ['image/jpeg', JPEG],
    ['application/pdf', PDF],
    ['image/webp', WEBP],
  ])('reconhece %s pelos primeiros bytes', (tipo, conteudo) => {
    expect(detectarTipo(conteudo)).toBe(tipo);
  });

  it.each([
    ['vazio', Buffer.alloc(0)],
    ['texto', Buffer.from('apenas um texto qualquer')],
    ['executável do Windows', Buffer.from('MZ\x90\x00\x03', 'latin1')],
    ['GIF', Buffer.from('GIF89a', 'latin1')],
    ['RIFF que não é WebP (WAV)', Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'latin1')],
    ['assinatura de PNG cortada', PNG.subarray(0, 4)],
    ['PDF que não começa no primeiro byte', Buffer.from(' %PDF-1.7', 'latin1')],
  ])('devolve null para %s', (_caso, conteudo) => {
    expect(detectarTipo(conteudo)).toBeNull();
  });
});
