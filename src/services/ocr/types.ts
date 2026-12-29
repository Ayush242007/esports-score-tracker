export interface ExtractedPlayer {
  name: string;
  kills: number;
  confidence?: number;
}

export type OcrConfidence = 'high' | 'medium' | 'low';

export interface OcrResult {
  placement: number; // 0 if unknown, 1..12
  kills: number; // >= 0
  players: ExtractedPlayer[];
  confidence: number; // 0..100
  confidenceLevel: OcrConfidence;
  rawText: string;
  engine: 'tesseract' | 'vision';
  imageHash: string;
  thumbnailDataUrl: string;
  warnings: string[];
  lobbySize?: number; // e.g. 15 from "#1/15"
}

export interface ScanProgress {
  stage: 'preparing' | 'recognizing' | 'parsing' | 'done';
  percent: number; // 0..100
  message: string;
}

export interface OcrScanOptions {
  memberNames?: string[];
}

export interface OcrProvider {
  id: 'tesseract' | 'vision';
  label: string;
  scan(
    file: File | Blob,
    onProgress?: (progress: ScanProgress) => void,
    options?: OcrScanOptions
  ): Promise<OcrResult>;
}
