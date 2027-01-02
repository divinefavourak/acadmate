export interface Picture { type: string; base64: string }

const WIDEST = 1100;
const BIGGEST = 650_000;

/** Phone photos are huge, and the whole room downloads them at once. */
export async function shrink(file: File): Promise<Picture> {
  // Decoded straight from the file, as the page's security rules allow no blob: pictures.
  const image = await createImageBitmap(file);
  try {
    for (let scale = Math.min(1, WIDEST / Math.max(image.width, image.height)); ; scale *= 0.7) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const pen = canvas.getContext('2d')!;
      pen.fillStyle = '#fff';
      pen.fillRect(0, 0, canvas.width, canvas.height);
      pen.drawImage(image, 0, 0, canvas.width, canvas.height);
      // PNG keeps diagrams sharp. Photos are smaller as JPEG.
      const best = ['image/png', 'image/jpeg'].map((type) => canvas.toDataURL(type, 0.85)).sort((a, b) => a.length - b.length)[0];
      const [, type, base64] = best.match(/^data:([^;]+);base64,(.+)$/) ?? [];
      if (base64 && base64.length <= BIGGEST) return { type, base64 };
      if (canvas.width < 50) throw new Error('too big');
    }
  } finally {
    image.close();
  }
}
