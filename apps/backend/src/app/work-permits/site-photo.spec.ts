import sharp from 'sharp';
import { MAX_SITE_PHOTO_INPUT_PIXELS, MAX_SITE_PHOTO_SIDE, sanitizeSitePhoto } from './site-photo';

const blank = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#336699' } });

describe('sanitizeSitePhoto', () => {
  it('descarta EXIF e GPS e aplica a orientação antes', async () => {
    const original = await blank(40, 20)
      .withExif({ IFD0: { Make: 'Aparelho' }, IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '25/1 15/1 0/1' } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    expect((await sharp(original).metadata()).exif).toBeDefined();

    const metadata = await sharp(await sanitizeSitePhoto(original, 'image/jpeg')).metadata();

    expect(metadata.exif).toBeUndefined();
    expect(metadata.xmp).toBeUndefined();
    expect(metadata.orientation).toBeUndefined();
    // Orientação 6 = girar 90°.
    expect([metadata.width, metadata.height]).toEqual([20, 40]);
  });

  it.each([
    ['image/png', 'png'],
    ['image/webp', 'webp'],
  ] as const)('mantém o formato %s e remove os metadados', async (mime, format) => {
    const original = await blank(10, 10)
      .withExif({ IFD0: { Make: 'Aparelho' } })
      .toFormat(format)
      .toBuffer();

    const metadata = await sharp(await sanitizeSitePhoto(original, mime)).metadata();

    expect(metadata.format).toBe(format);
    expect(metadata.exif).toBeUndefined();
  });

  it('reduz imagens maiores que o lado máximo, sem ampliar as menores', async () => {
    const large = await blank(MAX_SITE_PHOTO_SIDE * 2, 1000).jpeg().toBuffer();
    const small = await blank(100, 50).jpeg().toBuffer();

    const reduced = await sharp(await sanitizeSitePhoto(large, 'image/jpeg')).metadata();
    const kept = await sharp(await sanitizeSitePhoto(small, 'image/jpeg')).metadata();

    expect([reduced.width, reduced.height]).toEqual([MAX_SITE_PHOTO_SIDE, 500]);
    expect([kept.width, kept.height]).toEqual([100, 50]);
  });

  it('recusa imagem com pixels demais', async () => {
    const side = Math.ceil(Math.sqrt(MAX_SITE_PHOTO_INPUT_PIXELS)) + 1;
    const huge = await blank(side, side).png().toBuffer();

    await expect(sanitizeSitePhoto(huge, 'image/png')).rejects.toThrow(/pixel limit/);
  });

  it('recusa arquivo que só tem a assinatura de uma imagem', async () => {
    const fake = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('nao e imagem')]);

    await expect(sanitizeSitePhoto(fake, 'image/jpeg')).rejects.toThrow();
  });
});
