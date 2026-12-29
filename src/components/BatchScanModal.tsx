import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Images,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ExtractedPlayer } from '../services/ocr/types';
import { getOcrProvider } from '../services/ocr/visionProvider';
import { calculateMatchScore } from '../utils/scoring';
import { generateSampleBatch } from '../utils/sampleScreenshots';
import type { MatchEntry, PointsConfig, TeamProfile } from '../types';

export interface BatchRow {
  id: string;
  matchNumber: number;
  fileName: string;
  status: 'pending' | 'scanning' | 'done' | 'error';
  progress: number;
  placement: number;
  kills: number;
  players: ExtractedPlayer[];
  confidence: number;
  thumbnailDataUrl: string;
  imageHash: string;
  duplicateWarning?: string;
  overwriteWarning?: boolean;
  errorMessage?: string;
}

interface BatchScanModalProps {
  open: boolean;
  matchCount: number;
  pointsConfig: PointsConfig;
  existingMatches: Record<number, MatchEntry>;
  ocrEngine: 'tesseract' | 'vision';
  activeTeam: TeamProfile;
  onApplyAll: (rows: BatchRow[]) => void;
  onClose: () => void;
}

export function BatchScanModal({
  open,
  matchCount,
  pointsConfig,
  existingMatches,
  ocrEngine,
  activeTeam,
  onApplyAll,
  onClose,
}: BatchScanModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<BatchRow[]>([]);
  const [scanning, setScanning] = useState(false);

  if (!open) return null;

  const existingHashes = new Map<string, number>();
  Object.values(existingMatches).forEach((m) => {
    if (m.proof?.hash) existingHashes.set(m.proof.hash, m.matchNumber);
  });

  async function processFiles(files: File[]) {
    if (!files.length) return;
    const limited = files.slice(0, matchCount);
    const provider = getOcrProvider(ocrEngine);

    const initial: BatchRow[] = limited.map((f, idx) => {
      const mNum = idx + 1;
      const prev = existingMatches[mNum];
      return {
        id: `${Date.now()}-${idx}`,
        matchNumber: mNum,
        fileName: f.name,
        status: 'pending',
        progress: 0,
        placement: 0,
        kills: 0,
        players: [],
        confidence: 0,
        thumbnailDataUrl: '',
        imageHash: '',
        overwriteWarning: Boolean(prev && (prev.placement > 0 || prev.kills > 0)),
      };
    });

    setRows(initial);
    setScanning(true);

    const seenHashes = new Map<string, number>(existingHashes);

    for (let i = 0; i < limited.length; i++) {
      const file = limited[i];
      setRows((prev) =>
        prev.map((r, idx) => (idx === i ? { ...r, status: 'scanning', progress: 5 } : r))
      );

      try {
        const res = await provider.scan(
          file,
          (p) => {
            setRows((prev) =>
              prev.map((r, idx) => (idx === i ? { ...r, progress: p.percent } : r))
            );
          },
          { memberNames: activeTeam.players }
        );

        let duplicateWarning: string | undefined;
        if (seenHashes.has(res.imageHash)) {
          duplicateWarning = `Duplicate of Match ${seenHashes.get(res.imageHash)}`;
        } else {
          seenHashes.set(res.imageHash, i + 1);
        }

        setRows((prev) =>
          prev.map((r, idx) =>
            idx === i
              ? {
                  ...r,
                  status: 'done',
                  progress: 100,
                  placement: res.placement,
                  kills: res.kills,
                  players: res.players,
                  confidence: res.confidence,
                  thumbnailDataUrl: res.thumbnailDataUrl,
                  imageHash: res.imageHash,
                  duplicateWarning,
                }
              : r
          )
        );
      } catch (err) {
        setRows((prev) =>
          prev.map((r, idx) =>
            idx === i
              ? {
                  ...r,
                  status: 'error',
                  progress: 100,
                  errorMessage: (err as Error)?.message || 'OCR failed',
                }
              : r
          )
        );
      }
    }

    setScanning(false);
  }

  async function handleDemoBatch() {
    const count = Math.min(6, matchCount);
    const files = await generateSampleBatch(count, activeTeam.name, activeTeam.players);
    await processFiles(files);
  }

  function updateRow(id: string, patch: Partial<BatchRow>) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  function removeRow(id: string) {
    setRows((prev) => prev.filter((r) => r.id !== id));
  }

  const grandPreview = rows.reduce((sum, r) => {
    return (
      sum +
      calculateMatchScore(
        { matchNumber: r.matchNumber, placement: r.placement, kills: r.kills },
        pointsConfig
      ).totalPoints
    );
  }, 0);

  const canApply = rows.length > 0 && !scanning;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Batch Screenshot Scanner"
    >
      <div className="w-full max-w-3xl max-h-[92vh] glass-card neon-top-edge rounded-2xl flex flex-col overflow-hidden animate-slide-in">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 bg-[#141414]">
          <div className="flex items-center gap-2.5">
            <Images className="w-5 h-5 text-[#00ffcc]" />
            <div>
              <h2 className="text-base font-bold text-white uppercase tracking-wider">
                Batch Screenshot Scan
              </h2>
              <p className="text-xs text-[#a3a3a3]">
                Upload up to {matchCount} result screenshots • Review &amp; edit before applying
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={scanning}
            className="p-2 rounded-lg hover:bg-white/10 text-neutral-400 hover:text-white cursor-pointer disabled:opacity-40"
            aria-label="Close batch scanner"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Upload Controls */}
          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              disabled={scanning}
              onClick={() => inputRef.current?.click()}
              className="flex-1 flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl border border-dashed border-[#00ffcc]/50 bg-[#00ffcc]/5 hover:bg-[#00ffcc]/12 text-[#00ffcc] font-semibold text-sm cursor-pointer transition disabled:opacity-40"
            >
              <Upload className="w-4 h-4" />
              Select Up to {matchCount} Screenshots
            </button>
            <button
              type="button"
              disabled={scanning}
              onClick={handleDemoBatch}
              className="flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-[#1f1f1f] hover:bg-[#2a2a2a] border border-white/15 text-white font-semibold text-sm cursor-pointer transition disabled:opacity-40"
            >
              <Sparkles className="w-4 h-4 text-amber-300" />
              Demo Batch ({Math.min(6, matchCount)})
            </button>
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                const list = Array.from(e.target.files || []);
                e.target.value = '';
                processFiles(list);
              }}
            />
          </div>

          {/* Empty state */}
          {rows.length === 0 && (
            <div className="rounded-xl border border-white/10 bg-black/30 p-8 text-center">
              <Images className="w-10 h-10 text-neutral-600 mx-auto mb-3" />
              <p className="text-sm text-neutral-300 font-medium">
                Select screenshots for M1–M{matchCount} or try Demo Batch to test OCR live.
              </p>
              <p className="text-xs text-neutral-500 mt-1">
                Powered by {ocrEngine === 'vision' ? 'AI Vision Proxy (with Tesseract fallback)' : 'offline Tesseract.js OCR'}
              </p>
            </div>
          )}

          {/* Review Table */}
          {rows.length > 0 && (
            <div className="space-y-2.5">
              {rows.map((row) => {
                const score = calculateMatchScore(
                  { matchNumber: row.matchNumber, placement: row.placement, kills: row.kills },
                  pointsConfig
                );
                return (
                  <div
                    key={row.id}
                    className="rounded-xl border border-white/10 bg-[#181818] p-3 flex flex-col sm:flex-row sm:items-center gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0 sm:w-44">
                      {row.thumbnailDataUrl ? (
                        <img
                          src={row.thumbnailDataUrl}
                          alt={`M${row.matchNumber} preview`}
                          className="w-16 h-10 rounded-lg object-cover border border-white/15 shrink-0"
                        />
                      ) : (
                        <div className="w-16 h-10 rounded-lg bg-[#101010] border border-white/10 flex items-center justify-center shrink-0">
                          {row.status === 'scanning' ? (
                            <Loader2 className="w-4 h-4 text-[#00ffcc] animate-spin" />
                          ) : (
                            <Images className="w-4 h-4 text-neutral-600" />
                          )}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <select
                            aria-label="Target match"
                            value={row.matchNumber}
                            onChange={(e) =>
                              updateRow(row.id, { matchNumber: Number(e.target.value) })
                            }
                            className="bg-[#111] border border-white/15 rounded-md px-1.5 py-0.5 text-xs font-bold text-[#00ffcc]"
                          >
                            {Array.from({ length: matchCount }, (_, k) => k + 1).map((n) => (
                              <option key={n} value={n}>
                                M{n}
                              </option>
                            ))}
                          </select>
                          {row.status === 'done' && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#00ffcc]" />
                          )}
                          {row.status === 'scanning' && (
                            <span className="text-[11px] text-[#00ffcc]">{row.progress}%</span>
                          )}
                        </div>
                        <div className="text-[11px] text-neutral-400 truncate mt-0.5">
                          {row.fileName}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 flex-1">
                      <div>
                        <label className="text-[10px] uppercase tracking-wider text-neutral-500 block mb-0.5">
                          Rank
                        </label>
                        <select
                          value={row.placement}
                          onChange={(e) =>
                            updateRow(row.id, { placement: Number(e.target.value) })
                          }
                          className="w-full bg-[#111] border border-white/15 rounded-lg px-2 py-1.5 text-xs text-white"
                        >
                          <option value={0}>—</option>
                          {Array.from({ length: 12 }, (_, k) => k + 1).map((p) => (
                            <option key={p} value={p}>
                              #{p} {p === 1 ? '(Booyah)' : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] uppercase tracking-wider text-neutral-500 block mb-0.5">
                          Kills
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={48}
                          value={row.kills}
                          onChange={(e) =>
                            updateRow(row.id, {
                              kills: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                            })
                          }
                          className="w-full bg-[#111] border border-white/15 rounded-lg px-2 py-1.5 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] uppercase tracking-wider text-neutral-500 block mb-0.5">
                          Points
                        </label>
                        <div className="h-[30px] rounded-lg bg-[#0e1f1b] border border-[#00ffcc]/30 flex items-center justify-center text-sm font-black text-[#00ffcc]">
                          {score.totalPoints}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:flex-col sm:items-end gap-1.5">
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                          row.confidence >= 80
                            ? 'bg-[#00ffcc]/15 text-[#00ffcc]'
                            : row.confidence >= 55
                            ? 'bg-amber-400/15 text-amber-300'
                            : 'bg-white/10 text-neutral-400'
                        }`}
                      >
                        {row.status === 'done' ? `${row.confidence}% conf` : row.status}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeRow(row.id)}
                        disabled={scanning}
                        className="p-1 text-neutral-500 hover:text-red-400 cursor-pointer disabled:opacity-40"
                        aria-label="Remove row"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {(row.duplicateWarning || row.overwriteWarning || row.errorMessage) && (
                      <div className="w-full sm:hidden flex flex-wrap gap-2 text-[11px] text-amber-300">
                        {row.duplicateWarning && (
                          <span className="inline-flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" /> {row.duplicateWarning}
                          </span>
                        )}
                        {row.overwriteWarning && (
                          <span className="inline-flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" /> Will overwrite existing M{row.matchNumber}
                          </span>
                        )}
                        {row.errorMessage && (
                          <span className="text-red-400">{row.errorMessage}</span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-white/10 bg-[#141414] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-sm text-neutral-300">
            Batch Grand Total Preview:{' '}
            <span className="text-xl font-black text-[#00ffcc] ml-1">{grandPreview}</span>
          </div>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={scanning}
              className="px-4 py-2.5 rounded-xl bg-[#222] hover:bg-[#2c2c2c] text-sm font-semibold text-white cursor-pointer disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canApply}
              onClick={() => onApplyAll(rows)}
              className="px-5 py-2.5 rounded-xl bg-[#00ffcc] hover:bg-[#33ffd6] text-black font-bold text-sm uppercase tracking-wider cursor-pointer transition disabled:opacity-40"
            >
              Apply All ({rows.length})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
