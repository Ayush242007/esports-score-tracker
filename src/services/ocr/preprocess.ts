/**
 * Client-side canvas preprocessing for Free Fire result screenshots:
 * - SHA-256 content hash for duplicate screenshot detection
 * - Grayscale + contrast boost + optional binarization for higher OCR accuracy
 * - Top/header crop for placement badge (#1 BOOYAH, #3/12, etc.)
 * - Compressed proof thumbnail data URL (size capped for fast storage)
 */

export async function computeImageHash(blob: Blob): Promise<string> {
  try {
    const buffer = await blob.arrayBuffer();
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    // Lightweight deterministic fallback hash
    const bytes = new Uint8Array(buffer);
    let h = 2166136261;
    const step = Math.max(1, Math.floor(bytes.length / 4096));
    for (let i = 0; i < bytes.length; i += step) {
      h ^= bytes[i];
      h = Math.imul(h, 16777619);
    }
    return `fnv-${(h >>> 0).toString(16)}-${bytes.length}`;
  } catch {
    return `rnd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

export function loadImageElement(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

export function canvasToDataUrl(canvas: HTMLCanvasElement, quality = 0.65): string {
  return canvas.toDataURL('image/jpeg', quality);
}

function applyContrastGrayscale(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  threshold?: number
): void {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;

  // Estimate average luminance to decide whether text is bright-on-dark (typical Free Fire UI)
  let lumSum = 0;
  const pixelCount = width * height;
  for (let i = 0; i < data.length; i += 4) {
    lumSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  const meanLum = lumSum / Math.max(1, pixelCount);
  const invert = meanLum < 125; // Tesseract performs best on dark text on white background

  for (let i = 0; i < data.length; i += 4) {
    let lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    if (invert) lum = 255 - lum;
    // Boost contrast around midpoint
    let enhanced = (lum - 128) * 1.45 + 128;
    if (typeof threshold === 'number') {
      enhanced = enhanced >= threshold ? 255 : 0;
    } else {
      enhanced = Math.max(0, Math.min(255, enhanced));
    }
    data[i] = enhanced;
    data[i + 1] = enhanced;
    data[i + 2] = enhanced;
    data[i + 3] = 255;
  }

  ctx.putImageData(imageData, 0, 0);
}

export interface PreprocessedFrames {
  fullCanvas: HTMLCanvasElement;
  headerCanvas: HTMLCanvasElement;
  thumbnailDataUrl: string;
}

export async function preprocessScreenshot(blob: Blob): Promise<PreprocessedFrames> {
  const img = await loadImageElement(blob);
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;

  // 1. Full enhanced canvas (upscale small screenshots up to 1400px wide)
  const scale = natW < 1000 ? Math.min(2, 1280 / Math.max(1, natW)) : Math.min(1, 1600 / natW);
  const fullW = Math.max(1, Math.round(natW * scale));
  const fullH = Math.max(1, Math.round(natH * scale));

  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = fullW;
  fullCanvas.height = fullH;
  const fCtx = fullCanvas.getContext('2d');
  if (fCtx) {
    fCtx.drawImage(img, 0, 0, fullW, fullH);
    applyContrastGrayscale(fCtx, fullW, fullH);
  }

  // 2. Top header crop (top 38% where Free Fire usually shows BOOYAH / #rank)
  const cropH = Math.max(1, Math.round(natH * 0.4));
  const hScale = Math.min(2.2, 1400 / Math.max(1, natW));
  const headerCanvas = document.createElement('canvas');
  headerCanvas.width = Math.max(1, Math.round(natW * hScale));
  headerCanvas.height = Math.max(1, Math.round(cropH * hScale));
  const hCtx = headerCanvas.getContext('2d');
  if (hCtx) {
    hCtx.drawImage(img, 0, 0, natW, cropH, 0, 0, headerCanvas.width, headerCanvas.height);
    applyContrastGrayscale(hCtx, headerCanvas.width, headerCanvas.height, 145);
  }

  // 3. Compressed thumbnail (target <= 58 KB inline JPEG)
  const thumbMaxW = 640;
  const tScale = Math.min(1, thumbMaxW / Math.max(1, natW));
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = Math.max(1, Math.round(natW * tScale));
  thumbCanvas.height = Math.max(1, Math.round(natH * tScale));
  const tCtx = thumbCanvas.getContext('2d');
  if (tCtx) {
    tCtx.drawImage(img, 0, 0, thumbCanvas.width, thumbCanvas.height);
  }
  let thumbnailDataUrl = canvasToDataUrl(thumbCanvas, 0.62);
  if (thumbnailDataUrl.length > 78000) {
    thumbnailDataUrl = canvasToDataUrl(thumbCanvas, 0.42);
  }

  return { fullCanvas, headerCanvas, thumbnailDataUrl };
}

export async function compressLogoImage(file: File): Promise<string> {
  const img = await loadImageElement(file);
  const size = 192;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Center crop to square
    const side = Math.min(img.width, img.height);
    const sx = (img.width - side) / 2;
    const sy = (img.height - side) / 2;
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
  }
  return canvas.toDataURL('image/webp', 0.8);
}
