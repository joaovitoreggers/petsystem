import { blobToDataUrl, dataUrlToBlob } from './site-photo';

describe('site-photo', () => {
  it('converte data URL em Blob e de volta sem perder bytes nem o tipo', async () => {
    const original = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    const blob = dataUrlToBlob(original);

    expect(blob.type).toBe('image/jpeg');
    expect(blob.size).toBe(10);
    expect(await blobToDataUrl(blob)).toBe(original);
  });
});
