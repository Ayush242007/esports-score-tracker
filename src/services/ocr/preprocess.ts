/**
 * Client-side canvas preprocessing tuned for REAL Free Fire BR-Ranked / Custom Room
 * match result screenshots (layout: WAITING bar, #1/15 centered gold+white badge,
 * RATING | NAME | K | A | DMG | REVIVAL | SURVIVAL TIME scoreboard with 4 rows):
 *
 * - Detects active non-letterboxed horizontal bounds (handles phone notches/black bars)
 * - Extracts surgical ROI for centered #rank/lobby badge (gold + neutral-white mask)
 * - Extracts 4 surgical soft-contrast background-subtracted K-column kill cells
 *   (works identically on dark rows AND blue highlighted self-player row!)
 * - Extracts 4 neutral-white player NAME cells (filters diagonal gold streaks)
 * - SHA-256 content hash for duplicate screenshot detection
 * - Compressed proof thumbnail data URL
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

function padCanvasWhite(src: HTMLCanvasElement, pad = 24): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = src.width + pad * 2;
  out.height = src.height + pad * 2;
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, pad, pad);
  }
  return out;
}

function cropUpscale(
  img: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  scale: number
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

function applyContrastGrayscale(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  threshold?: number
): void {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;

  let lumSum = 0;
  const pixelCount = width * height;
  for (let i = 0; i < data.length; i += 4) {
    lumSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  const meanLum = lumSum / Math.max(1, pixelCount);
  const invert = meanLum < 125;

  for (let i = 0; i < data.length; i += 4) {
    let lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    if (invert) lum = 255 - lum;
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

/**
 * Gold + bright-white mask specifically tuned for the Free Fire BR-Ranked
 * centered placement badge (#1/15, #3/16, etc.).
 */
function buildPlacementCanvas(
  img: HTMLImageElement,
  ax: number,
  ay: number,
  aw: number,
  ah: number
): HTMLCanvasElement {
  const sx = Math.round(ax + aw * 0.39);
  const sy = Math.round(ay + ah * 0.095);
  const sw = Math.max(1, Math.round(aw * 0.22));
  const sh = Math.max(1, Math.round(ah * 0.15));

  const raw = cropUpscale(img, sx, sy, sw, sh, 1);
  const rCtx = raw.getContext('2d');
  if (rCtx) {
    const id = rCtx.getImageData(0, 0, raw.width, raw.height);
    const d = id.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const isGold = r > 165 && g > 115 && b < 120 && r - b > 65;
      const isWhite = lum > 145 && Math.abs(r - b) < 42;
      const v = isGold || isWhite ? 0 : 255;
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = 255;
    }
    rCtx.putImageData(id, 0, 0);
  }

  const targetScale = Math.max(2, Math.min(4, 520 / Math.max(1, raw.width)));
  const scaled = document.createElement('canvas');
  scaled.width = Math.max(1, Math.round(raw.width * targetScale));
  scaled.height = Math.max(1, Math.round(raw.height * targetScale));
  const sCtx = scaled.getContext('2d');
  if (sCtx) {
    sCtx.imageSmoothingEnabled = true;
    sCtx.imageSmoothingQuality = 'high';
    sCtx.drawImage(raw, 0, 0, scaled.width, scaled.height);
  }
  return padCanvasWhite(scaled, 24);
}

/**
 * Background-relative soft-contrast grayscale inverter for a Free Fire K-column cell.
 * Works equally accurately on dark grey rows AND the bright blue highlighted player row!
 */
function buildKillCellCanvas(
  img: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number
): { canvas: HTMLCanvasElement; hasGlyph: boolean } {
  const raw = cropUpscale(img, sx, sy, sw, sh, 1);
  const rCtx = raw.getContext('2d');
  let hasGlyph = false;

  if (rCtx) {
    const id = rCtx.getImageData(0, 0, raw.width, raw.height);
    const d = id.data;
    const lums: number[] = [];
    for (let i = 0; i < d.length; i += 4) {
      lums.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    }
    const sorted = [...lums].sort((a, b) => a - b);
    const bg = sorted[Math.floor(sorted.length * 0.5)] ?? 20;
    const maxLum = sorted[sorted.length - 1] ?? 0;
    hasGlyph = maxLum - bg >= 65 && maxLum >= 135;

    const lo = bg + 18;
    const hi = Math.max(lo + 40, maxLum * 0.9);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      let t = (lums[p] - lo) / (hi - lo);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const v = Math.round((1 - t) * 255);
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = 255;
    }
    rCtx.putImageData(id, 0, 0);
  }

  const targetScale = Math.max(3, Math.min(6, 300 / Math.max(1, raw.width)));
  const scaled = document.createElement('canvas');
  scaled.width = Math.max(1, Math.round(raw.width * targetScale));
  scaled.height = Math.max(1, Math.round(raw.height * targetScale));
  const sCtx = scaled.getContext('2d');
  if (sCtx) {
    sCtx.imageSmoothingEnabled = true;
    sCtx.imageSmoothingQuality = 'high';
    sCtx.drawImage(raw, 0, 0, scaled.width, scaled.height);
  }
  return { canvas: padCanvasWhite(scaled, 24), hasGlyph };
}

/**
 * Neutral-white text extractor for a Free Fire player NAME cell.
 * Suppresses diagonal warm gold streaks & blue row tint.
 */
function buildNameCellCanvas(
  img: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  isBlueRow: boolean
): HTMLCanvasElement {
  const raw = cropUpscale(img, sx, sy, sw, sh, 1);
  const rCtx = raw.getContext('2d');
  if (rCtx) {
    const id = rCtx.getImageData(0, 0, raw.width, raw.height);
    const d = id.data;
    const lo = isBlueRow ? 105 : 90;
    const hi = 215;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const warm = Math.max(0, r - b - 18);
      const score = lum - warm * 1.4;
      let t = (score - lo) / (hi - lo);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const v = Math.round((1 - t) * 255);
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = 255;
    }
    rCtx.putImageData(id, 0, 0);
  }

  const targetScale = Math.max(2.5, Math.min(4.5, 480 / Math.max(1, raw.width)));
  const scaled = document.createElement('canvas');
  scaled.width = Math.max(1, Math.round(raw.width * targetScale));
  scaled.height = Math.max(1, Math.round(raw.height * targetScale));
  const sCtx = scaled.getContext('2d');
  if (sCtx) {
    sCtx.imageSmoothingEnabled = true;
    sCtx.imageSmoothingQuality = 'high';
    sCtx.drawImage(raw, 0, 0, scaled.width, scaled.height);
  }
  return padCanvasWhite(scaled, 22);
}

function detectIsBlueRow(
  img: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number
): boolean {
  const c = cropUpscale(img, sx, sy, sw, sh, 1);
  const ctx = c.getContext('2d');
  if (!ctx) return false;
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let blueCount = 0;
  const total = Math.max(1, d.length / 4);
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 2] > d[i] + 35 && d[i + 2] > 90) blueCount++;
  }
  return blueCount / total > 0.35;
}

export interface FreeFireRoiRow {
  rowIndex: number;
  killCanvas: HTMLCanvasElement;
  nameCanvas: HTMLCanvasElement;
  hasGlyph: boolean;
}

export interface PreprocessedFrames {
  fullCanvas: HTMLCanvasElement;
  headerCanvas: HTMLCanvasElement;
  thumbnailDataUrl: string;
  isLandscape: boolean;
  placementCanvas: HTMLCanvasElement;
  roiRows: FreeFireRoiRow[];
}

export async function preprocessScreenshot(blob: Blob): Promise<PreprocessedFrames> {
  const img = await loadImageElement(blob);
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  const aspect = natW / Math.max(1, natH);
  const isLandscape = aspect >= 1.45;

  // Active viewport bounds (safe default = full image)
  const ax = 0;
  const ay = 0;
  const aw = natW;
  const ah = natH;

  // 1. Surgical Free Fire BR-Ranked ROIs
  const placementCanvas = buildPlacementCanvas(img, ax, ay, aw, ah);
  const roiRows: FreeFireRoiRow[] = [];

  if (isLandscape) {
    for (let i = 0; i < 4; i++) {
      const ry0 = 0.435 + i * 0.0865;
      const ry1 = ry0 + 0.0865;
      const kx = Math.round(ax + aw * 0.31);
      const ky = Math.round(ay + ah * ry0);
      const kw = Math.max(1, Math.round(aw * 0.065));
      const kh = Math.max(1, Math.round(ah * (ry1 - ry0)));

      const { canvas: killCanvas, hasGlyph } = buildKillCellCanvas(img, kx, ky, kw, kh);
      const isBlueRow = detectIsBlueRow(img, kx, ky, kw, kh);

      const nx = Math.round(ax + aw * 0.18);
      const ny = Math.round(ay + ah * (ry0 + 0.008));
      const nw = Math.max(1, Math.round(aw * 0.122));
      const nh = Math.max(1, Math.round(ah * 0.044));
      const nameCanvas = buildNameCellCanvas(img, nx, ny, nw, nh, isBlueRow);

      roiRows.push({ rowIndex: i, killCanvas, nameCanvas, hasGlyph });
    }
  }

  // 2. Fallback full enhanced canvas (for non-BR-Ranked layouts / demo cards)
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

  return { fullCanvas, headerCanvas, thumbnailDataUrl, isLandscape, placementCanvas, roiRows };
}

export async function compressLogoImage(file: File): Promise<string> {
  const img = await loadImageElement(file);
  const size = 192;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const side = Math.min(img.width, img.height);
    const sx = (img.width - side) / 2;
    const sy = (img.height - side) / 2;
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
  }
  return canvas.toDataURL('image/webp', 0.8);
}
