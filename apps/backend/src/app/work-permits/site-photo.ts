import sharp from 'sharp';

/** Tamanho máximo da foto do local aceito pelo back-end. */
export const MAX_SITE_PHOTO_BYTES = 5 * 1024 * 1024;

/** Acima disso a imagem é recusada antes de ser decodificada por inteiro. */
export const MAX_SITE_PHOTO_INPUT_PIXELS = 40_000_000;

/** Maior lado da foto guardada, em pixels; imagens maiores são reduzidas. */
export const MAX_SITE_PHOTO_SIDE = 2048;

export const SITE_PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

/**
 * Descobre o tipo da imagem pelos primeiros bytes (assinatura do arquivo), não
 * pelo Content-Type enviado — o cabeçalho é do cliente e não prova nada.
 * Retorna null para qualquer coisa que não seja JPEG, PNG ou WebP.
 */
export function detectImageMime(data: Buffer): (typeof SITE_PHOTO_MIME_TYPES)[number] | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    data.length >= 8 &&
    data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (
    data.length >= 12 &&
    data.subarray(0, 4).toString('ascii') === 'RIFF' &&
    data.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

/**
 * Regrava a imagem no servidor, no mesmo formato: sai sem EXIF (inclusive
 * GPS), XMP e demais metadados, já na orientação certa e dentro do tamanho
 * máximo. Não dá para confiar que o navegador fez isso, porque a rota aceita
 * envio direto. Rejeita arquivo ilegível ou com pixels demais.
 */
export async function sanitizeSitePhoto(
  data: Buffer,
  mime: (typeof SITE_PHOTO_MIME_TYPES)[number],
): Promise<Buffer> {
  const image = sharp(data, { limitInputPixels: MAX_SITE_PHOTO_INPUT_PIXELS, failOn: 'error' })
    // A orientação vem do EXIF, que será descartado: aplica antes.
    .autoOrient()
    .resize({
      width: MAX_SITE_PHOTO_SIDE,
      height: MAX_SITE_PHOTO_SIDE,
      fit: 'inside',
      withoutEnlargement: true,
    });
  // `sharp` não copia metadados para a saída, a menos que se peça.
  switch (mime) {
    case 'image/jpeg':
      return image.jpeg({ quality: 85 }).toBuffer();
    case 'image/png':
      return image.png().toBuffer();
    case 'image/webp':
      return image.webp({ quality: 85 }).toBuffer();
  }
}

/**
 * Body parser `raw` que lê a foto enviada em `PUT /work-permits/:id/photo`.
 * Compartilhado por main.ts e pelos testes de integração, para os dois
 * subirem a aplicação do mesmo jeito.
 */
export const SITE_PHOTO_BODY_PARSER = {
  type: [...SITE_PHOTO_MIME_TYPES],
  limit: '6mb',
};
