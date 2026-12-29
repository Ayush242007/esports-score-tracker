import { computeImageHash, preprocessScreenshot } from './preprocess';
import { tesseractOcrProvider } from './tesseractProvider';
import type { OcrProvider, OcrResult, ScanProgress } from './types';

const VISION_API_URL = (import.meta.env.VITE_VISION_API_URL as string | undefined)?.trim() || '';

export function isVisionApiConfigured(): boolean {
  return VISION_API_URL.length > 0;
}

/**
 * Optional backend Vision API provider (e.g., Gemini Vision behind your own Cloud Function / proxy).
 * NEVER stores or exposes any API key in frontend code!
 * Falls back cleanly to offline Tesseract.js if no endpoint is configured or on network error.
 */
export const visionOcrProvider: OcrProvider = {
  id: 'vision',
  label: 'AI Vision Proxy',
  async scan(file: File | Blob, onProgress?: (progress: ScanProgress) => void, options?: import('./types').OcrScanOptions): Promise<OcrResult> {
    if (!isVisionApiConfigured()) {
      return tesseractOcrProvider.scan(file, onProgress, options);
    }

    onProgress?.({ stage: 'preparing', percent: 15, message: 'Preparing image for AI Vision…' });
    const [imageHash, frames] = await Promise.all([
      computeImageHash(file),
      preprocessScreenshot(file),
    ]);

    try {
      onProgress?.({ stage: 'recognizing', percent: 50, message: 'Analyzing with Vision API…' });
      const res = await fetch(VISION_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: frames.thumbnailDataUrl,
        }),
      });

      if (!res.ok) {
        throw new Error(`Vision API HTTP ${res.status}`);
      }

      const data = await res.json();
      const placement = Math.max(0, Math.min(12, Number(data.placement) || 0));
      const kills = Math.max(0, Math.floor(Number(data.kills) || 0));
      const players = Array.isArray(data.players)
        ? data.players
            .map((p: { name?: unknown; kills?: unknown }) => ({
              name: String(p.name || '').trim(),
              kills: Math.max(0, Math.floor(Number(p.kills) || 0)),
            }))
            .filter((p: { name: string }) => p.name.length > 0)
        : [];
      const confidence = Math.max(0, Math.min(100, Number(data.confidence) || 88));

      onProgress?.({ stage: 'done', percent: 100, message: 'Vision scan complete' });
      return {
        placement,
        kills,
        players,
        confidence,
        confidenceLevel: confidence >= 80 ? 'high' : confidence >= 55 ? 'medium' : 'low',
        rawText: JSON.stringify(data),
        engine: 'vision',
        imageHash,
        thumbnailDataUrl: frames.thumbnailDataUrl,
        warnings: [],
      };
    } catch {
      onProgress?.({
        stage: 'preparing',
        percent: 25,
        message: 'Vision proxy unavailable — falling back to offline OCR…',
      });
      const fallback = await tesseractOcrProvider.scan(file, onProgress);
      fallback.warnings = [
        'AI Vision endpoint was unavailable; scanned offline with Tesseract.js instead.',
        ...fallback.warnings,
      ];
      return fallback;
    }
  },
};

export function getOcrProvider(preferred: 'tesseract' | 'vision'): OcrProvider {
  if (preferred === 'vision' && isVisionApiConfigured()) {
    return visionOcrProvider;
  }
  return tesseractOcrProvider;
}
