import { parseMatchOcrText } from './parser';
import { computeImageHash, preprocessScreenshot } from './preprocess';
import type { OcrProvider, OcrResult, ScanProgress } from './types';
import type { Worker } from 'tesseract.js';

let cachedWorker: Worker | null = null;
let workerInitPromise: Promise<Worker> | null = null;

async function getTesseractWorker(onProgress?: (p: ScanProgress) => void): Promise<Worker> {
  if (cachedWorker) return cachedWorker;
  if (workerInitPromise) return workerInitPromise;

  workerInitPromise = (async () => {
    onProgress?.({ stage: 'preparing', percent: 15, message: 'Loading offline OCR engine…' });
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker('eng', 1, {
      logger: (m) => {
        if (m.status === 'recognizing text') {
          onProgress?.({
            stage: 'recognizing',
            percent: Math.min(92, Math.round(30 + (m.progress || 0) * 60)),
            message: 'Reading screenshot text…',
          });
        }
      },
    });
    cachedWorker = worker;
    return worker;
  })();

  try {
    return await workerInitPromise;
  } catch (err) {
    workerInitPromise = null;
    throw err;
  }
}

export const tesseractOcrProvider: OcrProvider = {
  id: 'tesseract',
  label: 'Tesseract.js (Offline)',
  async scan(file: File | Blob, onProgress?: (progress: ScanProgress) => void): Promise<OcrResult> {
    onProgress?.({ stage: 'preparing', percent: 8, message: 'Preprocessing screenshot…' });
    const [imageHash, frames] = await Promise.all([
      computeImageHash(file),
      preprocessScreenshot(file),
    ]);

    const worker = await getTesseractWorker(onProgress);

    onProgress?.({ stage: 'recognizing', percent: 32, message: 'Scanning scoreboard…' });
    const fullRes = await worker.recognize(frames.fullCanvas);

    // Quick extra pass on top header crop if placement wasn't found with high confidence
    let combinedText = fullRes.data.text || '';
    const initialParsed = parseMatchOcrText(combinedText);

    if (initialParsed.placement === 0) {
      onProgress?.({ stage: 'recognizing', percent: 78, message: 'Refining placement badge…' });
      const headerRes = await worker.recognize(frames.headerCanvas);
      combinedText = `${headerRes.data.text || ''}\n${combinedText}`;
    }

    onProgress?.({ stage: 'parsing', percent: 94, message: 'Extracting rank & eliminations…' });
    const parsed = parseMatchOcrText(combinedText);

    onProgress?.({ stage: 'done', percent: 100, message: 'Scan complete' });

    return {
      placement: parsed.placement,
      kills: parsed.kills,
      players: parsed.players,
      confidence: parsed.confidence,
      confidenceLevel: parsed.confidenceLevel,
      rawText: combinedText.trim(),
      engine: 'tesseract',
      imageHash,
      thumbnailDataUrl: frames.thumbnailDataUrl,
      warnings: parsed.warnings,
    };
  },
};

export async function terminateOcrWorker(): Promise<void> {
  if (cachedWorker) {
    await cachedWorker.terminate().catch(() => {});
    cachedWorker = null;
    workerInitPromise = null;
  }
}
