import { trackingKey } from './parcels';
/** OCR supplies candidates, never an arrival or an automatic correction. */
export function trackingCandidates(
  text: string,
  expected: string[] = [],
): string[] {
  const found: string[] = [];
  for (const line of text.split(/[\r\n]+/)) {
    for (const number of expected) {
      const key = trackingKey(number);
      const escaped = key
        .split('')
        .map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('[\\s-]*');
      if (
        key.length >= 4 &&
        new RegExp('(?:^|[^A-Z0-9])' + escaped + '(?=$|[^A-Z0-9])', 'i').test(
          line,
        )
      )
        found.push(number);
    }
    for (const token of line.match(/[A-Za-z0-9][A-Za-z0-9-]{5,159}/g) || [])
      if (/\d/.test(token)) found.push(token);
  }
  return [...new Map(found.map((n) => [trackingKey(n), n])).values()].slice(
    0,
    15,
  );
}
export async function scanTrackingImage(
  file: File,
  expected: string[] = [],
): Promise<string[]> {
  if (
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    file.size > 15 * 1024 * 1024
  )
    throw Error('Choose a JPG, PNG or WebP label photo under 15 MB.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    throw Error(
      'Image scanning is unavailable. Enter the tracking number manually.',
    );
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const { BrowserMultiFormatReader } = await import('@zxing/browser');
  try {
    const result = new BrowserMultiFormatReader().decodeFromCanvas(canvas);
    const number = result.getText();
    if (/^[A-Za-z0-9][A-Za-z0-9 ._\/-]{3,159}$/.test(number)) return [number];
  } catch {
    /* Printed text below the barcode can still be read. */
  }
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    const result = await worker.recognize(canvas);
    return trackingCandidates(result.data.text, expected);
  } finally {
    await worker.terminate();
  }
}
