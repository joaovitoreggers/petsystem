/** Maior lado da foto enviada, em pixels — o bastante para ler o local numa tela de PET. */
export const SITE_PHOTO_MAX_SIDE = 1600;
const SITE_PHOTO_QUALITY = 0.82;

/**
 * Reduz a foto escolhida (a câmera de um celular entrega 3–10 MB) para um
 * JPEG de poucas centenas de KB antes de guardar/enviar. Também aplica a
 * orientação EXIF (`imageOrientation: 'from-image'`), senão fotos tiradas em
 * pé chegariam deitadas. Rejeita se o arquivo não for uma imagem legível.
 */
export async function resizeSitePhoto(file: Blob): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('O arquivo escolhido não é uma imagem.');
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Não foi possível ler essa imagem. Escolha outra foto (JPEG, PNG ou WebP).');
  }
  try {
    const scale = Math.min(1, SITE_PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Não foi possível processar a imagem neste aparelho.');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', SITE_PHOTO_QUALITY);
  } finally {
    bitmap.close();
  }
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body = ''] = dataUrl.split(',');
  const mime = /data:([^;]+)/.exec(head)?.[1] ?? 'application/octet-stream';
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: mime });
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
