import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  FileSpreadsheet,
  FileText,
  History as HistoryIcon,
  ImagePlus,
  Images,
  Loader2,
  RotateCcw,
  Save,
  Share2,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  MatchEntry,
  SavedRecord,
  SessionDraft,
  SessionTotals,
  TeamProfile,
} from '../types';
import type { OcrResult, ScanProgress } from '../services/ocr/types';
import { getOcrProvider } from '../services/ocr/visionProvider';
import {
  calculateMatchScore,
  formatOrdinal,
  formatTime12h,
} from '../utils/scoring';
import { generateSampleScreenshotFile } from '../utils/sampleScreenshots';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { BatchScanModal, type BatchRow } from '../components/BatchScanModal';
import { ShareCard } from '../components/ShareCard';
import {
  exportSessionCsv,
  exportSessionPdf,
  shareElementAsImage,
} from '../services/export';

interface PendingConfirmation {
  matchNumber: number;
  result: OcrResult;
  placement: number;
  kills: number;
  players: Array<{ name: string; kills: number }>;
  duplicateOfMatch?: number;
  overwriteWarning: boolean;
}

interface TrackPageProps {
  draft: SessionDraft;
  activeTeam: TeamProfile;
  settings: AppSettings;
  totals: SessionTotals;
  history: SavedRecord[];
  saving: boolean;
  onUpdateDraft: (patch: Partial<SessionDraft>) => void;
  onUpdateMatch: (matchNumber: number, patch: Partial<MatchEntry>) => void;
  onUpdateTeamName: (name: string) => void;
  onApplyBatch: (rows: BatchRow[]) => void;
  onSaveSession: () => Promise<void>;
  onResetSession: () => void;
  onLoadRecord: (record: SavedRecord) => void;
  onDeleteRecord: (record: SavedRecord) => void;
  onOpenProof: (url: string, title: string) => void;
  onGoToHistory: () => void;
  onTapSound: (tone?: 'tap' | 'success' | 'warn') => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', title: string, description?: string) => void;
  onRequestConfirm: (opts: {
    title: string;
    message: string;
    confirmLabel?: string;
    danger?: boolean;
    onConfirm: () => void;
  }) => void;
}

export function TrackPage({
  draft,
  activeTeam,
  settings,
  totals,
  history,
  saving,
  onUpdateDraft,
  onUpdateMatch,
  onUpdateTeamName,
  onApplyBatch,
  onSaveSession,
  onResetSession,
  onLoadRecord,
  onDeleteRecord,
  onOpenProof,
  onGoToHistory,
  onTapSound,
  onNotify,
  onRequestConfirm,
}: TrackPageProps) {
  const matchCount = settings.pointsConfig.matchCount;
  const [activeTab, setActiveTab] = useState<number | 'tot'>(1);
  const [showPlayers, setShowPlayers] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [showInlineHistory, setShowInlineHistory] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const shareCardRef = useRef<HTMLDivElement>(null);

  // Keep active tab valid when matchCount shrinks in settings
  useEffect(() => {
    if (typeof activeTab === 'number' && activeTab > matchCount) {
      setActiveTab('tot');
    }
  }, [matchCount, activeTab]);

  const currentMatchNumber = typeof activeTab === 'number' ? activeTab : 1;
  const currentMatch: MatchEntry = draft.matches[currentMatchNumber] || {
    matchNumber: currentMatchNumber,
    placement: 0,
    kills: 0,
  };
  const currentScore = calculateMatchScore(currentMatch, settings.pointsConfig);

  const runOcrOnFile = useCallback(
    async (file: File | Blob, targetMatchNumber: number) => {
      if (!file) return;
      setScanning(true);
      setPendingConfirm(null);
      setScanProgress({ stage: 'preparing', percent: 5, message: 'Reading screenshot…' });

      try {
        const provider = getOcrProvider(settings.ocrEngine);
        const result = await provider.scan(file, setScanProgress, {
          memberNames: activeTeam.players,
        });

        // Duplicate image hash check across current draft matches
        let duplicateOfMatch: number | undefined;
        for (const m of Object.values(draft.matches)) {
          if (m.proof?.hash && m.proof.hash === result.imageHash && m.matchNumber !== targetMatchNumber) {
            duplicateOfMatch = m.matchNumber;
            break;
          }
        }

        const existing = draft.matches[targetMatchNumber];
        const overwriteWarning = Boolean(
          existing && (existing.placement > 0 || existing.kills > 0)
        );

        setPendingConfirm({
          matchNumber: targetMatchNumber,
          result,
          placement: result.placement,
          kills: result.kills,
          players: result.players.map((p) => ({ ...p })),
          duplicateOfMatch,
          overwriteWarning,
        });

        onTapSound(result.confidenceLevel === 'low' ? 'warn' : 'success');
      } catch (err) {
        onTapSound('warn');
        onNotify(
          'error',
          'Could not read screenshot',
          (err as Error)?.message || 'Try a clearer image or enter scores manually.'
        );
      } finally {
        setScanning(false);
        setScanProgress(null);
      }
    },
    [draft.matches, onNotify, onTapSound, settings.ocrEngine]
  );

  // Desktop Ctrl+V paste-from-clipboard support on match screens
  useEffect(() => {
    if (typeof activeTab !== 'number' || batchOpen) return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            onNotify('info', 'Screenshot pasted', `Scanning for Match ${activeTab}…`);
            runOcrOnFile(blob, activeTab);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [activeTab, batchOpen, onNotify, runOcrOnFile]);

  async function handleConfirmOcr() {
    if (!pendingConfirm) return;
    const { matchNumber, result, placement, kills, players } = pendingConfirm;

    const stored = { url: result.thumbnailDataUrl, storedAs: 'inline' as const };

    const rosterNames = [...activeTeam.players, activeTeam.substitute].filter(Boolean);
    const mappedPlayers =
      players.length > 0
        ? players.map((p, idx) => ({
            playerId: `p-${idx}`,
            name: p.name || rosterNames[idx] || `Player ${idx + 1}`,
            kills: Math.max(0, Math.floor(Number(p.kills) || 0)),
          }))
        : undefined;

    onUpdateMatch(matchNumber, {
      matchNumber,
      placement: Math.max(0, Math.min(12, placement)),
      kills: Math.max(0, Math.floor(kills)),
      playerKills: mappedPlayers,
      proof: {
        url: stored.url,
        hash: result.imageHash,
        storedAs: stored.storedAs,
        uploadedAt: Date.now(),
      },
    });

    setPendingConfirm(null);
    onTapSound('success');
    onNotify(
      'success',
      `Match ${matchNumber} updated`,
      `${placement > 0 ? formatOrdinal(placement) : 'No rank'} • ${kills} kills saved`
    );

    if (settings.autoAdvanceAfterOcr) {
      setActiveTab(matchNumber < matchCount ? matchNumber + 1 : 'tot');
    }
  }

  async function handleTrySample() {
    if (typeof activeTab !== 'number') return;
    try {
      const file = await generateSampleScreenshotFile(
        activeTab - 1,
        activeTeam.name,
        activeTeam.players
      );
      await runOcrOnFile(file, activeTab);
    } catch {
      onNotify('error', 'Sample generation failed', 'Browser canvas unavailable.');
    }
  }

  function handlePlayerKillChange(idx: number, name: string, value: number) {
    const base = [...activeTeam.players, activeTeam.substitute];
    const current =
      currentMatch.playerKills && currentMatch.playerKills.length > 0
        ? [...currentMatch.playerKills]
        : base.map((n, i) => ({ playerId: `p-${i}`, name: n || `Player ${i + 1}`, kills: 0 }));

    while (current.length <= idx) {
      current.push({ playerId: `p-${idx}`, name: name || `Player ${idx + 1}`, kills: 0 });
    }
    current[idx] = { ...current[idx], name, kills: Math.max(0, Math.floor(value || 0)) };
    const totalFromPlayers = current.reduce((sum, p) => sum + p.kills, 0);
    onUpdateMatch(currentMatchNumber, {
      playerKills: current,
      kills: totalFromPlayers,
    });
  }

  async function handleShareImage() {
    if (!shareCardRef.current) return;
    setSharing(true);
    try {
      const result = await shareElementAsImage(
        shareCardRef.current,
        `${activeTeam.name}-${draft.sessionName}`,
        `${activeTeam.name} — ${draft.sessionName}`
      );
      onTapSound('success');
      onNotify(
        'success',
        result === 'shared' ? 'Result card shared' : 'Result image downloaded',
        'Ready to post to your squad chat!'
      );
    } catch {
      onNotify('error', 'Image export failed', 'Please try again.');
    } finally {
      setSharing(false);
    }
  }

  const inlineHistory = history.slice(0, 10);

  return (
    <div className="space-y-4">
      {/* Inline Squad Name Input (always editable right on the main screen) */}
      <div className="glass-card rounded-2xl px-4 py-3 neon-top-edge flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <label
            htmlFor="quick-squad-name"
            className="block text-[10px] font-bold uppercase tracking-[0.18em] text-[#00ffcc] mb-1"
          >
            Squad Name
          </label>
          <input
            id="quick-squad-name"
            type="text"
            maxLength={32}
            value={activeTeam.name}
            onChange={(e) => onUpdateTeamName(e.target.value)}
            placeholder="Enter your squad name…"
            className="w-full px-3 py-2 bg-[#1a1a1a] border border-white/15 focus:border-[#00ffcc] rounded-xl text-sm font-bold text-white placeholder:text-neutral-500 placeholder:font-normal transition"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            onTapSound();
            setBatchOpen(true);
          }}
          className="mt-4 inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#00ffcc]/12 hover:bg-[#00ffcc]/22 border border-[#00ffcc]/35 text-[#00ffcc] text-[11px] font-bold uppercase tracking-wider cursor-pointer transition shrink-0"
        >
          <Images className="w-3.5 h-3.5" />
          Batch Scan
        </button>
      </div>

      {/* Match tabs bar */}
      <div className="glass-card rounded-2xl overflow-hidden neon-top-edge">

        {/* Dynamic M1..MN + TOT Tabs */}
        <div
          className="flex overflow-x-auto bg-[#0f0f0f] border-b border-white/5"
          role="tablist"
          aria-label="Matches"
        >
          {Array.from({ length: matchCount }, (_, idx) => idx + 1).map((num) => {
            const m = draft.matches[num];
            const hasData = Boolean(m && (m.placement > 0 || m.kills > 0));
            const isBooyah = m?.placement === 1;
            const active = activeTab === num;
            return (
              <button
                key={num}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => {
                  onTapSound();
                  setActiveTab(num);
                  setPendingConfirm(null);
                }}
                className={`relative flex-1 min-w-[46px] py-3.5 text-xs font-extrabold uppercase tracking-wider transition cursor-pointer border-b-2 ${
                  active
                    ? 'text-[#00ffcc] border-[#00ffcc] bg-[#00ffcc]/[0.07]'
                    : 'text-neutral-500 border-transparent hover:text-white hover:bg-white/[0.02]'
                }`}
              >
                M{num}
                {hasData && (
                  <span
                    className={`absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full ${
                      isBooyah ? 'bg-amber-400' : 'bg-[#00ffcc]/75'
                    }`}
                  />
                )}
              </button>
            );
          })}
          <button
            role="tab"
            type="button"
            aria-selected={activeTab === 'tot'}
            onClick={() => {
              onTapSound();
              setActiveTab('tot');
              setPendingConfirm(null);
            }}
            className={`flex-1 min-w-[54px] py-3.5 text-xs font-extrabold uppercase tracking-wider transition cursor-pointer border-b-2 ${
              activeTab === 'tot'
                ? 'text-[#00ffcc] border-[#00ffcc] bg-[#00ffcc]/[0.07]'
                : 'text-neutral-500 border-transparent hover:text-white hover:bg-white/[0.02]'
            }`}
          >
            TOT
          </button>
        </div>

        {/* Content Area */}
        <div className="p-5 sm:p-6">
          {typeof activeTab === 'number' ? (
            <div key={`match-${currentMatchNumber}`} className="animate-slide-in space-y-5">
              {/* Round Header */}
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-extrabold uppercase tracking-wider text-white border-l-4 border-[#00ffcc] pl-3">
                  Round {currentMatchNumber}
                </h2>
                {currentScore.isBooyah && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-amber-400/15 text-amber-300 border border-amber-400/35">
                    <Trophy className="w-3.5 h-3.5" /> Booyah!
                  </span>
                )}
              </div>

              {/* Screenshot Upload / Drag-Drop / Paste Zone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file && file.type.startsWith('image/')) {
                    runOcrOnFile(file, currentMatchNumber);
                  }
                }}
                className={`rounded-xl border border-dashed p-3.5 transition ${
                  dragActive
                    ? 'border-[#00ffcc] bg-[#00ffcc]/12'
                    : 'border-[#00ffcc]/35 bg-[#00ffcc]/[0.04]'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2.5 rounded-xl bg-[#00ffcc]/12 text-[#00ffcc] shrink-0">
                      {scanning ? (
                        <Loader2 className="w-5 h-5 animate-spin" />
                      ) : (
                        <ImagePlus className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold uppercase tracking-wider text-white">
                        Upload Result Screenshot
                      </div>
                      <div className="text-[11px] text-neutral-400 mt-0.5">
                        Drag &amp; drop, paste (Ctrl+V), gallery, or camera
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={scanning}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#00ffcc] hover:bg-[#33ffd6] text-black text-xs font-bold uppercase tracking-wider cursor-pointer transition disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Scan
                    </button>
                    <button
                      type="button"
                      disabled={scanning}
                      onClick={() => cameraInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#222] hover:bg-[#2d2d2d] border border-white/10 text-white text-xs font-semibold cursor-pointer transition sm:hidden"
                      aria-label="Take photo"
                    >
                      <Camera className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={scanning}
                      onClick={handleTrySample}
                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-[#1d1d1d] hover:bg-[#282828] border border-white/10 text-amber-300 text-xs font-semibold cursor-pointer transition disabled:opacity-50"
                      title="Generate and scan a realistic sample Free Fire result screenshot"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Try Sample
                    </button>
                  </div>
                </div>

                {/* Progress bar */}
                {scanning && scanProgress && (
                  <div className="mt-3 space-y-1.5">
                    <div className="flex justify-between text-[11px] text-[#00ffcc]">
                      <span>{scanProgress.message}</span>
                      <span className="font-mono">{scanProgress.percent}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-black/50 overflow-hidden">
                      <div
                        className="h-full bg-[#00ffcc] transition-all duration-300"
                        style={{ width: `${scanProgress.percent}%` }}
                      />
                    </div>
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) runOcrOnFile(f, currentMatchNumber);
                  }}
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) runOcrOnFile(f, currentMatchNumber);
                  }}
                />
              </div>

              {/* Editable Confirmation Card (NEVER auto-saves!) */}
              {pendingConfirm && pendingConfirm.matchNumber === currentMatchNumber && (
                <div className="rounded-xl border border-[#00ffcc]/50 bg-[#0d1f1b]/90 p-4 space-y-3 animate-slide-in">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-black uppercase tracking-wider text-[#00ffcc] flex items-center gap-2">
                        Confirm Scanned Score
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            pendingConfirm.result.confidenceLevel === 'high'
                              ? 'bg-[#00ffcc]/20 text-[#00ffcc]'
                              : pendingConfirm.result.confidenceLevel === 'medium'
                              ? 'bg-amber-400/20 text-amber-300'
                              : 'bg-red-500/20 text-red-300'
                          }`}
                        >
                          {pendingConfirm.result.confidence}% confidence
                          {pendingConfirm.result.lobbySize && pendingConfirm.result.placement > 0
                            ? ` • #${pendingConfirm.result.placement}/${pendingConfirm.result.lobbySize}`
                            : ''}
                        </span>
                      </div>
                      <p className="text-[11px] text-neutral-300 mt-0.5">
                        Edit values if needed before applying to Match {currentMatchNumber}.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPendingConfirm(null)}
                      className="text-neutral-400 hover:text-white cursor-pointer"
                      aria-label="Discard scan"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Warnings */}
                  {(pendingConfirm.duplicateOfMatch ||
                    pendingConfirm.overwriteWarning ||
                    pendingConfirm.result.warnings.length > 0) && (
                    <div className="space-y-1 text-[11px] text-amber-200 bg-amber-500/10 border border-amber-400/30 rounded-lg px-3 py-2">
                      {pendingConfirm.duplicateOfMatch && (
                        <div className="flex items-center gap-1.5 font-semibold">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          This exact screenshot was already used for Match{' '}
                          {pendingConfirm.duplicateOfMatch}!
                        </div>
                      )}
                      {pendingConfirm.overwriteWarning && (
                        <div className="flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          Confirming will overwrite existing data in Match {currentMatchNumber}.
                        </div>
                      )}
                      {pendingConfirm.result.warnings.map((w, i) => (
                        <div key={i}>{w}</div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-3">
                    <img
                      src={pendingConfirm.result.thumbnailDataUrl}
                      alt="Scanned result preview"
                      onClick={() =>
                        onOpenProof(
                          pendingConfirm.result.thumbnailDataUrl,
                          `Scanned Screenshot — Match ${currentMatchNumber}`
                        )
                      }
                      className="w-20 h-14 object-cover rounded-lg border border-white/20 cursor-pointer shrink-0 hover:opacity-85 transition"
                    />
                    <div className="grid grid-cols-2 gap-2.5 flex-1">
                      <div>
                        <label className="text-[10px] uppercase tracking-wider text-neutral-300 block mb-1">
                          Placement
                        </label>
                        <select
                          value={pendingConfirm.placement}
                          onChange={(e) =>
                            setPendingConfirm({
                              ...pendingConfirm,
                              placement: Number(e.target.value),
                            })
                          }
                          className="w-full bg-[#111] border border-white/20 rounded-lg px-2.5 py-2 text-sm text-white"
                        >
                          <option value={0}>Select…</option>
                          {Array.from({ length: 12 }, (_, k) => k + 1).map((p) => (
                            <option key={p} value={p}>
                              {formatOrdinal(p)} {p === 1 ? '(Booyah!)' : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] uppercase tracking-wider text-neutral-300 block mb-1">
                          Kills
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={48}
                          value={pendingConfirm.kills}
                          onChange={(e) =>
                            setPendingConfirm({
                              ...pendingConfirm,
                              kills: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                            })
                          }
                          className="w-full bg-[#111] border border-white/20 rounded-lg px-2.5 py-2 text-sm text-white"
                        />
                      </div>
                    </div>
                  </div>

                  {pendingConfirm.players.length > 0 && (
                    <div className="text-[11px] text-neutral-300 flex flex-wrap gap-1.5">
                      <span className="text-neutral-400">Detected players:</span>
                      {pendingConfirm.players.map((p, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded-md bg-black/40 border border-white/10"
                        >
                          {p.name}: <strong className="text-[#00ffcc]">{p.kills}</strong>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingConfirm(null)}
                      className="flex-1 py-2.5 rounded-xl bg-black/40 hover:bg-black/60 border border-white/15 text-xs font-bold uppercase tracking-wider text-neutral-200 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmOcr}
                      className="flex-2 py-2.5 px-4 rounded-xl bg-[#00ffcc] hover:bg-[#33ffd6] text-black text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Check className="w-4 h-4" />
                      Confirm &amp; Apply
                    </button>
                  </div>
                </div>
              )}

              {/* Manual Inputs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor={`placement-${currentMatchNumber}`}
                    className="block mb-1.5 text-xs font-semibold uppercase tracking-wider text-[#a3a3a3]"
                  >
                    Placement (1–12)
                  </label>
                  <select
                    id={`placement-${currentMatchNumber}`}
                    value={currentMatch.placement}
                    onChange={(e) => {
                      onTapSound();
                      onUpdateMatch(currentMatchNumber, { placement: Number(e.target.value) });
                    }}
                    className="w-full p-3.5 bg-[#1a1a1a] border border-[#333] focus:border-[#00ffcc] rounded-xl text-white text-base transition"
                  >
                    <option value={0}>Select Position…</option>
                    {Array.from({ length: 12 }, (_, k) => k + 1).map((pos) => (
                      <option key={pos} value={pos}>
                        {formatOrdinal(pos)} Place {pos === 1 ? '(Booyah!)' : ''} —{' '}
                        {settings.pointsConfig.placementPoints[pos] ?? 0} pts
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor={`kills-${currentMatchNumber}`}
                    className="block mb-1.5 text-xs font-semibold uppercase tracking-wider text-[#a3a3a3]"
                  >
                    Total Eliminations (Kills)
                  </label>
                  <input
                    id={`kills-${currentMatchNumber}`}
                    type="number"
                    min={0}
                    max={48}
                    value={currentMatch.kills === 0 ? '' : currentMatch.kills}
                    placeholder="Enter total kills…"
                    onChange={(e) => {
                      onTapSound();
                      const val = Math.max(0, Math.floor(Number(e.target.value) || 0));
                      onUpdateMatch(currentMatchNumber, { kills: val });
                    }}
                    className="w-full p-3.5 bg-[#1a1a1a] border border-[#333] focus:border-[#00ffcc] rounded-xl text-white text-base transition"
                  />
                </div>
              </div>

              {/* Optional Per-Player Kills Accordion */}
              <div className="rounded-xl border border-white/10 bg-[#161616] overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    onTapSound();
                    setShowPlayers((v) => !v);
                  }}
                  className="w-full px-4 py-3 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-neutral-300 hover:bg-white/[0.03] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#00ffcc]" />
                    Per-Player Kills (Optional)
                  </span>
                  {showPlayers ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                {showPlayers && (
                  <div className="p-3.5 pt-1 grid grid-cols-2 sm:grid-cols-3 gap-2.5 border-t border-white/5">
                    {[...activeTeam.players, activeTeam.substitute].map((pName, idx) => {
                      const label = pName?.trim() || (idx === 4 ? 'Sub' : `Player ${idx + 1}`);
                      const val = currentMatch.playerKills?.[idx]?.kills ?? 0;
                      return (
                        <div key={idx} className="bg-[#111] border border-white/10 rounded-lg p-2">
                          <label className="block text-[10px] uppercase tracking-wider text-neutral-400 truncate mb-1">
                            {idx === 4 ? `Sub: ${label}` : label}
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={30}
                            value={val === 0 ? '' : val}
                            placeholder="0"
                            onChange={(e) =>
                              handlePlayerKillChange(idx, label, Number(e.target.value) || 0)
                            }
                            className="w-full bg-[#1a1a1a] border border-white/10 rounded-md px-2 py-1 text-sm text-white"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Match Points Display */}
              <div className="rounded-2xl bg-gradient-to-br from-[#161616] to-[#1b1b1b] border border-[#2a2a2a] p-5 text-center shadow-lg">
                <span className="text-xs uppercase tracking-widest text-[#a3a3a3]">
                  Points Earned
                </span>
                <div className="mt-1">
                  <AnimatedNumber
                    value={currentScore.totalPoints}
                    className="inline-block text-5xl font-black text-[#00ffcc] glow-text"
                  />
                </div>
                <div className="text-xs text-neutral-400 mt-1">
                  Placement <strong className="text-white">{currentScore.placementPoints}</strong> + Kills{' '}
                  <strong className="text-white">{currentScore.killPoints}</strong>
                </div>
              </div>

              {/* Attached Proof Thumbnail */}
              {currentMatch.proof && (
                <div className="flex items-center justify-between gap-3 rounded-xl bg-[#151515] border border-white/10 p-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenProof(
                        currentMatch.proof!.url,
                        `Match ${currentMatchNumber} Proof — ${activeTeam.name}`
                      )
                    }
                    className="flex items-center gap-3 min-w-0 cursor-pointer group"
                  >
                    <img
                      src={currentMatch.proof.url}
                      alt={`Match ${currentMatchNumber} proof`}
                      className="w-14 h-10 object-cover rounded-lg border border-white/15 group-hover:border-[#00ffcc]"
                    />
                    <div className="text-left min-w-0">
                      <div className="text-xs font-semibold text-white group-hover:text-[#00ffcc] transition">
                        Proof Screenshot Attached
                      </div>
                      <div className="text-[11px] text-neutral-500">
                        Tap to enlarge ({currentMatch.proof.storedAs === 'storage' ? 'Cloud' : 'Compressed'})
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateMatch(currentMatchNumber, { proof: undefined })}
                    className="p-2 text-neutral-500 hover:text-red-400 cursor-pointer"
                    aria-label="Remove proof screenshot"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Prev / Next Navigation */}
              <div className="flex gap-3 pt-1">
                {currentMatchNumber > 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      onTapSound();
                      setActiveTab(currentMatchNumber - 1);
                      setPendingConfirm(null);
                    }}
                    className="flex-1 py-3.5 px-4 rounded-xl bg-[#222] hover:bg-[#2c2c2c] border border-white/10 text-sm font-bold uppercase tracking-wider text-white inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                  >
                    <ChevronLeft className="w-4 h-4" /> Back
                  </button>
                ) : (
                  <div className="flex-1" />
                )}
                <button
                  type="button"
                  onClick={() => {
                    onTapSound();
                    setActiveTab(currentMatchNumber < matchCount ? currentMatchNumber + 1 : 'tot');
                    setPendingConfirm(null);
                  }}
                  className="flex-1 py-3.5 px-4 rounded-xl bg-[#00ffcc]/15 hover:bg-[#00ffcc] border border-[#00ffcc]/40 text-[#00ffcc] hover:text-black text-sm font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer transition glow-border"
                >
                  {currentMatchNumber < matchCount ? 'Next Match' : 'View Total'}
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : (
            /* TOT (Total) Screen */
            <div key="total-page" className="animate-slide-in space-y-5">
              {/* Session Name, Date, Lobby Time */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-1">
                  <label className="block mb-1 text-[11px] font-bold uppercase tracking-wider text-[#00ffcc]">
                    Session / Event
                  </label>
                  <input
                    type="text"
                    value={draft.sessionName}
                    onChange={(e) => onUpdateDraft({ sessionName: e.target.value })}
                    placeholder="Sunday Scrims"
                    className="w-full p-2.5 bg-[#1a1a1a] border border-[#333] focus:border-[#00ffcc] rounded-xl text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block mb-1 text-[11px] font-bold uppercase tracking-wider text-[#a3a3a3]">
                    Date
                  </label>
                  <input
                    type="date"
                    value={draft.sessionDate}
                    onChange={(e) => onUpdateDraft({ sessionDate: e.target.value })}
                    className="w-full p-2.5 bg-[#1a1a1a] border border-[#333] focus:border-[#00ffcc] rounded-xl text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block mb-1 text-[11px] font-bold uppercase tracking-wider text-[#00ffcc]">
                    Lobby / Match Time
                  </label>
                  <input
                    type="time"
                    value={draft.lobbyTime}
                    onChange={(e) => onUpdateDraft({ lobbyTime: e.target.value })}
                    className="w-full p-2.5 bg-[#1a1a1a] border border-[#333] focus:border-[#00ffcc] rounded-xl text-sm text-white"
                  />
                </div>
              </div>

              {/* Animated Grand Total */}
              <div className="rounded-2xl bg-gradient-to-b from-[#132420]/60 to-[#111] border border-[#00ffcc]/25 p-6 text-center">
                <div className="text-xs font-bold uppercase tracking-[0.2em] text-neutral-400">
                  {activeTeam.name.trim() || 'Your Squad'} • Grand Total
                </div>
                <div className="my-2">
                  <AnimatedNumber
                    value={totals.grandTotal}
                    duration={700}
                    className="inline-block text-6xl font-black text-[#00ffcc] glow-text-strong"
                  />
                </div>
                <div className="flex items-center justify-center flex-wrap gap-3 text-xs text-neutral-300 mt-2">
                  <span>
                    Placement: <strong className="text-white">{totals.placementTotal}</strong>
                  </span>
                  <span className="text-neutral-600">|</span>
                  <span>
                    Kill Pts: <strong className="text-white">{totals.killTotal}</strong>
                  </span>
                  <span className="text-neutral-600">|</span>
                  <span>
                    Booyahs: <strong className="text-amber-300">{totals.booyahs}</strong>
                  </span>
                </div>

                {/* Per-match breakdown grid */}
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 mt-5">
                  {totals.matches.map((m) => (
                    <button
                      key={m.matchNumber}
                      type="button"
                      onClick={() => {
                        onTapSound();
                        setActiveTab(m.matchNumber);
                      }}
                      className={`rounded-xl py-2 px-1 border text-center cursor-pointer transition ${
                        m.hasData
                          ? m.isBooyah
                            ? 'bg-amber-400/10 border-amber-400/40 hover:bg-amber-400/20'
                            : 'bg-[#191919] border-[#00ffcc]/30 hover:bg-[#00ffcc]/10'
                          : 'bg-[#121212] border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div className="text-[10px] font-bold uppercase text-neutral-400">
                        M{m.matchNumber}
                      </div>
                      <div className="text-base font-black text-white">{m.totalPoints}</div>
                      <div className="text-[10px] text-neutral-500">
                        {m.placement > 0 ? `#${m.placement}` : '-'} • {m.kills}k
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Save / History Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={saving}
                  onClick={onSaveSession}
                  className="py-3.5 px-4 rounded-xl bg-sky-500/15 hover:bg-sky-500 border border-sky-400/40 text-sky-300 hover:text-black text-sm font-bold uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  Save Session
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onTapSound();
                    setShowInlineHistory((v) => !v);
                  }}
                  className="py-3.5 px-4 rounded-xl bg-sky-500/10 hover:bg-sky-500/20 border border-sky-400/30 text-sky-200 text-sm font-bold uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer transition"
                >
                  <HistoryIcon className="w-4 h-4" />
                  {showInlineHistory ? 'Hide History' : 'View Saved History'}
                </button>
              </div>

              {/* Share / Export Row */}
              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    const safeTeam = activeTeam.name.trim() || 'Unnamed Squad';
                    exportSessionCsv({
                      teamName: safeTeam,
                      sessionName: draft.sessionName,
                      sessionDate: draft.sessionDate,
                      lobbyTime: draft.lobbyTime,
                      totals,
                      config: settings.pointsConfig,
                    });
                    onTapSound('success');
                    onNotify('success', 'CSV exported', `${safeTeam} match sheet downloaded.`);
                  }}
                  className="py-2.5 px-2 rounded-xl bg-[#1b1b1b] hover:bg-[#252525] border border-white/10 text-xs font-bold uppercase tracking-wider text-neutral-200 inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#00ffcc]" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const safeTeam = activeTeam.name.trim() || 'Unnamed Squad';
                    exportSessionPdf({
                      teamName: safeTeam,
                      sessionName: draft.sessionName,
                      sessionDate: draft.sessionDate,
                      lobbyTime: draft.lobbyTime,
                      totals,
                      config: settings.pointsConfig,
                    });
                    onTapSound('success');
                    onNotify('success', 'PDF exported', `${safeTeam} report downloaded.`);
                  }}
                  className="py-2.5 px-2 rounded-xl bg-[#1b1b1b] hover:bg-[#252525] border border-white/10 text-xs font-bold uppercase tracking-wider text-neutral-200 inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  <FileText className="w-3.5 h-3.5 text-[#00ffcc]" />
                  PDF
                </button>
                <button
                  type="button"
                  disabled={sharing}
                  onClick={handleShareImage}
                  className="py-2.5 px-2 rounded-xl bg-[#1b1b1b] hover:bg-[#252525] border border-white/10 text-xs font-bold uppercase tracking-wider text-neutral-200 inline-flex items-center justify-center gap-1.5 cursor-pointer transition disabled:opacity-50"
                >
                  {sharing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00ffcc]" />
                  ) : typeof navigator !== 'undefined' && 'share' in navigator ? (
                    <Share2 className="w-3.5 h-3.5 text-[#00ffcc]" />
                  ) : (
                    <Download className="w-3.5 h-3.5 text-[#00ffcc]" />
                  )}
                  Image
                </button>
              </div>

              {/* Inline Expandable Saved History Preview */}
              {showInlineHistory && (
                <div className="space-y-2.5 animate-slide-in pt-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-sky-300">
                      Saved History (Latest {Math.min(10, history.length)})
                    </span>
                    <button
                      type="button"
                      onClick={onGoToHistory}
                      className="text-xs font-semibold text-[#00ffcc] hover:underline cursor-pointer"
                    >
                      View All ({history.length}) →
                    </button>
                  </div>
                  {inlineHistory.length === 0 ? (
                    <div className="rounded-xl border border-red-500/25 bg-red-500/5 p-4 text-center text-xs text-red-300">
                      No saved records yet. Click Save Session to store this match set.
                    </div>
                  ) : (
                    inlineHistory.map((rec) => {
                      const open = expandedId === rec.firebaseId;
                      return (
                        <div
                          key={rec.firebaseId}
                          className="rounded-xl bg-[#181818] border border-white/10 overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onTapSound();
                              setExpandedId(open ? null : rec.firebaseId);
                            }}
                            className="w-full px-4 py-3 flex items-center justify-between text-left cursor-pointer hover:bg-white/[0.03]"
                          >
                            <div className="min-w-0">
                              <div className="text-[11px] text-neutral-400">
                                {rec.saveDate} • <span className="text-[#00ffcc]">{rec.teamName}</span>
                              </div>
                              <div className="text-sm font-bold text-white truncate">
                                {rec.sessionName} • Lobby:{' '}
                                <span className="text-[#00ffcc]">{formatTime12h(rec.lobbyTime)}</span>
                              </div>
                            </div>
                            <div className="text-right ml-3 shrink-0">
                              <div className="text-[10px] uppercase text-neutral-500">Total</div>
                              <div className="text-xl font-black text-[#00ffcc]">{rec.total}</div>
                            </div>
                          </button>
                          {open && (
                            <div className="px-4 pb-3 pt-1 bg-[#111] border-t border-white/5 space-y-2">
                              {Array.from({ length: rec.matchCount }, (_, i) => i + 1).map((mNum) => {
                                const m = rec.matches[mNum];
                                if (!m) return null;
                                const sc = calculateMatchScore(m, rec.pointsConfigSnapshot);
                                return (
                                  <div
                                    key={mNum}
                                    className="flex justify-between text-xs border-b border-white/5 pb-1.5"
                                  >
                                    <span className="text-neutral-400">
                                      Match {mNum}:{' '}
                                      <strong className="text-white">
                                        {m.placement > 0 ? formatOrdinal(m.placement) : '-'} | {m.kills} Kills
                                      </strong>
                                    </span>
                                    <span className="text-[#00ffcc] font-bold">{sc.totalPoints} pts</span>
                                  </div>
                                );
                              })}
                              <div className="flex gap-2 pt-1.5">
                                <button
                                  type="button"
                                  onClick={() => onLoadRecord(rec)}
                                  className="flex-2 py-2 rounded-lg bg-sky-500/15 hover:bg-sky-500 border border-sky-400/35 text-sky-300 hover:text-black text-xs font-bold uppercase cursor-pointer"
                                >
                                  Load Tracker
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onRequestConfirm({
                                      title: 'Delete record?',
                                      message: `Remove "${rec.sessionName}" (${rec.teamName}, ${rec.total} pts)? You can undo right after.`,
                                      confirmLabel: 'Delete',
                                      danger: true,
                                      onConfirm: () => onDeleteRecord(rec),
                                    })
                                  }
                                  className="flex-1 py-2 rounded-lg bg-red-500/10 hover:bg-red-500 border border-red-500/30 text-red-300 hover:text-white text-xs font-bold uppercase cursor-pointer"
                                >
                                  Delete
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* Footer nav */}
              <div className="flex gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onTapSound();
                    setActiveTab(matchCount);
                  }}
                  className="flex-1 py-3 px-4 rounded-xl bg-[#222] hover:bg-[#2c2c2c] border border-white/10 text-xs font-bold uppercase tracking-wider text-white cursor-pointer"
                >
                  Back to M{matchCount}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onRequestConfirm({
                      title: 'Reset current session?',
                      message: `Clear all ${matchCount} matches in the tracker? Your saved history will not be affected.`,
                      confirmLabel: 'Reset',
                      danger: true,
                      onConfirm: () => {
                        onResetSession();
                        setActiveTab(1);
                      },
                    })
                  }
                  className="py-3 px-4 rounded-xl bg-red-500/10 hover:bg-red-500 border border-red-500/30 text-red-300 hover:text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Hidden high-res share card for html-to-image capture */}
      <div className="fixed -left-[9999px] top-0 pointer-events-none" aria-hidden="true">
        <ShareCard
          ref={shareCardRef}
          team={activeTeam}
          sessionName={draft.sessionName}
          sessionDate={draft.sessionDate}
          lobbyTime={draft.lobbyTime}
          totals={totals}
          config={settings.pointsConfig}
        />
      </div>

      {/* Batch Scanner Modal */}
      <BatchScanModal
        open={batchOpen}
        matchCount={matchCount}
        pointsConfig={settings.pointsConfig}
        existingMatches={draft.matches}
        ocrEngine={settings.ocrEngine}
        activeTeam={activeTeam}
        onApplyAll={(rows) => {
          onApplyBatch(rows);
          setBatchOpen(false);
          setActiveTab('tot');
        }}
        onClose={() => setBatchOpen(false)}
      />
    </div>
  );
}
