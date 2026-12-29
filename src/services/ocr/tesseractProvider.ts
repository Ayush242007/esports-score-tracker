import { parseMatchOcrText, parsePlacementBadge } from './parser';
import { computeImageHash, preprocessScreenshot } from './preprocess';
import type { ExtractedPlayer, OcrProvider, OcrResult, OcrScanOptions, ScanProgress } from './types';
import type { Worker } from 'tesseract.js';

let cachedWorker: Worker | null = null;
let workerInitPromise: Promise<Worker> | null = null;

async function getTesseractWorker(onProgress?: (p: ScanProgress) => void): Promise<Worker> {
  if (cachedWorker) return cachedWorker;
  if (workerInitPromise) return workerInitPromise;

  workerInitPromise = (async () => {
    onProgress?.({ stage: 'preparing', percent: 12, message: 'Loading offline OCR engine…' });
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker('eng');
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

function sanitizeName(raw: string): string {
  return raw.replace(/[^A-Za-z0-9#._\-~\s]/g, '').trim();
}

export const tesseractOcrProvider: OcrProvider = {
  id: 'tesseract',
  label: 'Tesseract.js (Offline)',
  async scan(
    file: File | Blob,
    onProgress?: (progress: ScanProgress) => void,
    options?: OcrScanOptions
  ): Promise<OcrResult> {
    onProgress?.({ stage: 'preparing', percent: 6, message: 'Preprocessing Free Fire screenshot…' });
    const [imageHash, frames] = await Promise.all([
      computeImageHash(file),
      preprocessScreenshot(file),
    ]);

    const worker = await getTesseractWorker(onProgress);
    const warnings: string[] = [];

    // ------------------------------------------------------------------
    // Pass 1: Surgical Free Fire BR-Ranked / Custom Room ROI Pipeline
    // Reads centered "#1/15" badge + 4 K-column kill cells + 4 NAME cells
    // ------------------------------------------------------------------
    if (frames.isLandscape && frames.roiRows.length === 4) {
      onProgress?.({ stage: 'recognizing', percent: 24, message: 'Reading placement badge (#rank)…' });

      await worker.setParameters({
        tessedit_pageseg_mode: '7' as never,
        tessedit_char_whitelist: '#0123456789/',
      });
      const placeRes = await worker.recognize(frames.placementCanvas);
      const placeText = (placeRes.data.text || '').trim();
      const placeParsed = parsePlacementBadge(placeText);

      const players: ExtractedPlayer[] = [];
      let totalKills = 0;
      let killConfSum = 0;
      let killReadCount = 0;
      const memberHints = options?.memberNames ?? [];

      await worker.setParameters({
        tessedit_pageseg_mode: '7' as never,
        tessedit_char_whitelist: '0123456789',
      });

      for (let i = 0; i < frames.roiRows.length; i++) {
        const row = frames.roiRows[i];
        if (!row.hasGlyph) continue;
        onProgress?.({
          stage: 'recognizing',
          percent: 38 + i * 11,
          message: `Reading player ${i + 1} kills…`,
        });

        const kRes = await worker.recognize(row.killCanvas);
        const kRaw = (kRes.data.text || '').replace(/\D/g, '');
        const kConf = Number(kRes.data.confidence || 0);
        if (!kRaw) continue;
        const kVal = Math.max(0, Math.min(45, parseInt(kRaw, 10) || 0));

        // Only keep rows that look like real kill glyphs
        if (kConf >= 35 || (kVal >= 0 && kVal <= 35 && kRaw.length <= 2)) {
          totalKills += kVal;
          killConfSum += kConf;
          killReadCount += 1;
          players.push({
            name: memberHints[i]?.trim() || `Player ${i + 1}`,
            kills: kVal,
            confidence: Math.round(kConf),
          });
        }
      }

      // Optionally read player names from NAME column when confidence is good
      if (players.length > 0 && memberHints.every((m) => !m || /^Player \d+$/i.test(m.trim()))) {
        onProgress?.({ stage: 'recognizing', percent: 84, message: 'Reading squad names…' });
        await worker.setParameters({
          tessedit_pageseg_mode: '7' as never,
          tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789#._-~',
        });
        for (let i = 0; i < players.length; i++) {
          const row = frames.roiRows[i];
          if (!row) continue;
          const nRes = await worker.recognize(row.nameCanvas);
          const nClean = sanitizeName(nRes.data.text || '');
          if (nRes.data.confidence >= 60 && nClean.length >= 2) {
            players[i].name = nClean;
          }
        }
      }

      const avgKillConf = killReadCount > 0 ? killConfSum / killReadCount : 0;
      const roiSucceeded =
        (placeParsed.value > 0 && killReadCount >= 1 && avgKillConf >= 55) ||
        (killReadCount >= 2 && avgKillConf >= 75);

      if (roiSucceeded) {
        let confidence = 0;
        if (placeParsed.value > 0 && killReadCount > 0) {
          confidence = Math.round(Math.min(99, placeParsed.score * 0.48 + avgKillConf * 0.52));
        } else {
          confidence = Math.round(avgKillConf * 0.65);
          if (placeParsed.value === 0) {
            warnings.push('Could not confirm placement badge — please pick rank manually.');
          }
        }

        const confidenceLevel = confidence >= 80 ? 'high' : confidence >= 55 ? 'medium' : 'low';
        onProgress?.({ stage: 'done', percent: 100, message: 'Scan complete!' });

        return {
          placement: placeParsed.value,
          lobbySize: placeParsed.lobbySize,
          kills: totalKills,
          players,
          confidence,
          confidenceLevel,
          rawText: `ROI Badge: "${placeText}" | Rows: ${players.map((p) => `${p.name}=${p.kills}`).join(', ')}`,
          engine: 'tesseract',
          imageHash,
          thumbnailDataUrl: frames.thumbnailDataUrl,
          warnings,
        };
      }
    }

    // ------------------------------------------------------------------
    // Pass 2: Fallback full-image dual-pass scanner (other screen layouts)
    // ------------------------------------------------------------------
    onProgress?.({ stage: 'recognizing', percent: 58, message: 'Scanning full scoreboard…' });
    await worker.setParameters({
      tessedit_pageseg_mode: '3' as never,
      tessedit_char_whitelist: '',
    });

    const fullRes = await worker.recognize(frames.fullCanvas);
    let combinedText = fullRes.data.text || '';
    const initialParsed = parseMatchOcrText(combinedText);

    if (initialParsed.placement === 0) {
      onProgress?.({ stage: 'recognizing', percent: 82, message: 'Refining placement banner…' });
      const headerRes = await worker.recognize(frames.headerCanvas);
      combinedText = `${headerRes.data.text || ''}\n${combinedText}`;
    }

    onProgress?.({ stage: 'parsing', percent: 94, message: 'Extracting rank & eliminations…' });
    const parsed = parseMatchOcrText(combinedText);
    onProgress?.({ stage: 'done', percent: 100, message: 'Scan complete' });

    return {
      placement: parsed.placement,
      lobbySize: parsed.lobbySize,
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
