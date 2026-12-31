/**
 * Resizes and compresses a captured or uploaded Rubik's Cube face photo
 * into a crisp JPEG (max 1024px) so server uploads stay fast and compact.
 */
export async function compressImageToBase64(
  source: File | Blob | HTMLCanvasElement,
  maxEdge = 1024,
  quality = 0.86,
): Promise<{ dataUrl: string; base64: string; mimeType: 'image/jpeg' }> {
  let canvas: HTMLCanvasElement;

  if (source instanceof HTMLCanvasElement) {
    canvas = scaleCanvas(source, maxEdge);
  } else {
    const objectUrl = URL.createObjectURL(source);
    try {
      const img = await loadImage(objectUrl);
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      const scale = Math.min(1, maxEdge / Math.max(srcW, srcH, 1));
      const dstW = Math.max(1, Math.round(srcW * scale));
      const dstH = Math.max(1, Math.round(srcH * scale));
      canvas = document.createElement('canvas');
      canvas.width = dstW;
      canvas.height = dstH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('CANVAS_UNAVAILABLE');
      ctx.drawImage(img, 0, 0, dstW, dstH);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return { dataUrl, base64, mimeType: 'image/jpeg' };
}

function scaleCanvas(source: HTMLCanvasElement, maxEdge: number): HTMLCanvasElement {
  const scale = Math.min(1, maxEdge / Math.max(source.width, source.height, 1));
  if (scale >= 1) return source;
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(source.width * scale));
  out.height = Math.max(1, Math.round(source.height * scale));
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.drawImage(source, 0, 0, out.width, out.height);
  }
  return out;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('IMAGE_LOAD_FAILED'));
    img.src = url;
  });
}
