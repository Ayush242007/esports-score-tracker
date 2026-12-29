import { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  Cloud,
  Database,
  FileSpreadsheet,
  FileText,
  HardDrive,
  Pencil,
  Search,
  Share2,
  Trash2,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import type { MatchEntry, SavedRecord } from '../types';
import {
  calculateMatchScore,
  calculateSessionTotals,
  formatOrdinal,
  formatTime12h,
} from '../utils/scoring';
import { exportRecordCsv, exportRecordPdf } from '../services/export';

interface HistoryPageProps {
  records: SavedRecord[];
  loading: boolean;
  roomCode?: string;
  onOpenShareRoom: () => void;
  onLoadRecord: (record: SavedRecord) => void;
  onUpdateRecord: (record: SavedRecord) => void;
  onDeleteRecord: (record: SavedRecord) => void;
  onOpenProof: (url: string, title: string) => void;
  onRequestConfirm: (opts: {
    title: string;
    message: string;
    confirmLabel?: string;
    danger?: boolean;
    onConfirm: () => void;
  }) => void;
  onTapSound: (tone?: 'tap' | 'success' | 'warn') => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', title: string, description?: string) => void;
}

const PAGE_SIZE = 10;

export function HistoryPage({
  records,
  loading,
  roomCode,
  onOpenShareRoom,
  onLoadRecord,
  onUpdateRecord,
  onDeleteRecord,
  onOpenProof,
  onRequestConfirm,
  onTapSound,
  onNotify,
}: HistoryPageProps) {
  const [query, setQuery] = useState('');
  const [sessionFilter, setSessionFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<SavedRecord | null>(null);

  const sessions = useMemo(() => {
    const s = new Set<string>();
    records.forEach((r) => {
      if (r.sessionName) s.add(r.sessionName);
    });
    return Array.from(s).sort();
  }, [records]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return records.filter((r) => {
      if (sessionFilter !== 'all' && r.sessionName !== sessionFilter) return false;
      if (dateFilter && r.sessionDate !== dateFilter) return false;
      if (q) {
        const hay = `${r.teamName} ${r.sessionName} ${r.saveDate} ${r.lobbyTime}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [records, query, sessionFilter, dateFilter]);

  const shown = filtered.slice(0, visibleCount);

  function startEdit(rec: SavedRecord) {
    onTapSound();
    setEditing(JSON.parse(JSON.stringify(rec)) as SavedRecord);
    setExpandedId(rec.firebaseId);
  }

  function updateEditingMatch(mNum: number, patch: Partial<MatchEntry>) {
    if (!editing) return;
    const prev = editing.matches?.[mNum] || { matchNumber: mNum, placement: 0, kills: 0 };
    const matches = {
      ...(editing.matches || {}),
      [mNum]: { ...prev, ...patch, matchNumber: mNum },
    };
    const totals = calculateSessionTotals(matches, editing.pointsConfigSnapshot);
    setEditing({
      ...editing,
      matches,
      total: totals.grandTotal,
      placementTotal: totals.placementTotal,
      killTotal: totals.killTotal,
      booyahs: totals.booyahs,
    });
  }

  function commitEdit() {
    if (!editing) return;
    const totals = calculateSessionTotals(editing.matches || {}, editing.pointsConfigSnapshot);
    onUpdateRecord({
      ...editing,
      teamName: editing.teamName.trim() || 'Unnamed Squad',
      sessionName: editing.sessionName.trim() || 'Scrims Session',
      total: totals.grandTotal,
      placementTotal: totals.placementTotal,
      killTotal: totals.killTotal,
      booyahs: totals.booyahs,
      updatedAt: Date.now(),
    });
    setEditing(null);
    onTapSound('success');
  }

  return (
    <div className="space-y-4 animate-slide-in">
      {/* Search & Filters + Permanent Share Header */}
      <div className="glass-card rounded-2xl p-4 space-y-3 neon-top-edge">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-black uppercase tracking-wider text-white border-l-4 border-[#00ffcc] pl-3">
              Saved History
            </h2>
            <p className="text-[11px] text-neutral-400 pl-4 mt-0.5">
              {roomCode
                ? `Permanent Shared Room ${roomCode} • View & edit anytime`
                : `${filtered.length} ${filtered.length === 1 ? 'record' : 'records'} • Share to edit permanently with squad`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              onTapSound();
              onOpenShareRoom();
            }}
            className="squash-btn inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#00ffcc]/12 hover:bg-[#00ffcc] border border-[#00ffcc]/40 text-[#00ffcc] hover:text-black text-[11px] font-bold uppercase tracking-wider cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            {roomCode ? 'Share History' : 'Share Permanently'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              placeholder="Search team or session…"
              className="w-full pl-9 pr-3 py-2.5 bg-[#1a1a1a] border border-white/10 rounded-xl text-sm text-white"
            />
          </div>

          <select
            value={sessionFilter}
            onChange={(e) => {
              setSessionFilter(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            className="w-full px-3 py-2.5 bg-[#1a1a1a] border border-white/10 rounded-xl text-sm text-white"
            aria-label="Filter by session"
          >
            <option value="all">All Sessions</option>
            {sessions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <div className="relative">
            <Calendar className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => {
                setDateFilter(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              className="w-full pl-9 pr-3 py-2.5 bg-[#1a1a1a] border border-white/10 rounded-xl text-sm text-white"
              aria-label="Filter by date"
            />
          </div>
        </div>

        {(query || sessionFilter !== 'all' || dateFilter) && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSessionFilter('all');
              setDateFilter('');
            }}
            className="text-xs font-semibold text-[#00ffcc] hover:underline cursor-pointer"
          >
            Clear filters
          </button>
        )}
      </div>

      {/* Skeleton loaders */}
      {loading && (
        <div className="space-y-3">
          {[1, 2, 3].map((k) => (
            <div key={k} className="h-20 rounded-2xl skeleton border border-white/5" />
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && shown.length === 0 && (
        <div className="glass-card rounded-2xl p-10 text-center">
          <Database className="w-10 h-10 text-neutral-600 mx-auto mb-3" />
          <div className="text-sm font-bold text-white">No matching records found</div>
          <p className="text-xs text-neutral-400 mt-1">
            Save a session from the Track tab or join a shared History Room.
          </p>
        </div>
      )}

      {/* Records List with Smooth Accordion */}
      {!loading &&
        shown.map((rec) => {
          const open = expandedId === rec.firebaseId;
          const isEditingThis = editing?.firebaseId === rec.firebaseId;
          const SourceIcon =
            rec.source === 'cloud' ? Cloud : rec.source === 'legacy' ? Database : HardDrive;
          const sourceLabel =
            rec.source === 'cloud' ? 'Shared' : rec.source === 'legacy' ? 'Legacy' : 'Saved';

          return (
            <div
              key={`${rec.source}-${rec.firebaseId}`}
              className="glass-card rounded-2xl overflow-hidden transition hover:border-white/20"
            >
              <button
                type="button"
                onClick={() => {
                  onTapSound();
                  if (open && isEditingThis) return;
                  setExpandedId(open ? null : rec.firebaseId);
                }}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-white/[0.02]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <ChevronDown
                    className={`w-4 h-4 text-[#00ffcc] shrink-0 transition-transform duration-300 ${
                      open ? 'rotate-180' : ''
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center flex-wrap gap-2">
                      <span className="text-sm font-extrabold text-white truncate">
                        {rec.teamName}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-neutral-300">
                        <SourceIcon className="w-3 h-3 text-[#00ffcc]" />
                        {sourceLabel}
                      </span>
                      {rec.booyahs > 0 && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-400/15 text-amber-300">
                          <Trophy className="w-3 h-3" /> {rec.booyahs}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-neutral-400 mt-0.5 truncate">
                      {rec.sessionName} • {rec.sessionDate} • Lobby:{' '}
                      <span className="text-neutral-200">{formatTime12h(rec.lobbyTime)}</span>
                      {rec.lastEditedBy && (
                        <span className="text-[#00ffcc]/80"> • Edited by {rec.lastEditedBy}</span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[10px] uppercase tracking-wider text-neutral-500">Total</div>
                  <div className="text-2xl font-black text-[#00ffcc] leading-none mt-0.5">
                    {isEditingThis ? editing.total : rec.total}
                  </div>
                </div>
              </button>

              <div className="accordion-grid" data-open={open ? 'true' : 'false'}>
                <div className="accordion-inner">
                  <div className="px-4 pb-4 pt-2 bg-[#101010] border-t border-white/5 space-y-3">
                    {isEditingThis && editing ? (
                      <div className="space-y-3 animate-slide-in">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="text-[10px] uppercase tracking-wider text-[#00ffcc] block mb-1">
                              Squad Name
                            </label>
                            <input
                              type="text"
                              maxLength={32}
                              value={editing.teamName}
                              onChange={(e) => setEditing({ ...editing, teamName: e.target.value })}
                              className="w-full px-3 py-2 bg-[#1a1a1a] border border-white/15 rounded-lg text-xs font-bold text-white"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] uppercase tracking-wider text-[#00ffcc] block mb-1">
                              Session Name
                            </label>
                            <input
                              type="text"
                              maxLength={40}
                              value={editing.sessionName}
                              onChange={(e) =>
                                setEditing({ ...editing, sessionName: e.target.value })
                              }
                              className="w-full px-3 py-2 bg-[#1a1a1a] border border-white/15 rounded-lg text-xs text-white"
                            />
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          {Array.from({ length: editing.matchCount }, (_, i) => i + 1).map(
                            (mNum) => {
                              const m = editing.matches?.[mNum] || {
                                matchNumber: mNum,
                                placement: 0,
                                kills: 0,
                              };
                              const sc = calculateMatchScore(m, editing.pointsConfigSnapshot);
                              return (
                                <div
                                  key={mNum}
                                  className="grid grid-cols-[44px_1fr_76px_54px] items-center gap-2 bg-[#161616] border border-white/10 rounded-lg px-2.5 py-2"
                                >
                                  <span className="text-xs font-bold text-[#00ffcc]">M{mNum}</span>
                                  <select
                                    value={m.placement}
                                    onChange={(e) =>
                                      updateEditingMatch(mNum, {
                                        placement: Number(e.target.value),
                                      })
                                    }
                                    className="bg-[#111] border border-white/15 rounded-md px-2 py-1 text-xs text-white"
                                  >
                                    <option value={0}>—</option>
                                    {Array.from({ length: 12 }, (_, k) => k + 1).map((p) => (
                                      <option key={p} value={p}>
                                        #{p} {p === 1 ? '(Booyah)' : ''}
                                      </option>
                                    ))}
                                  </select>
                                  <input
                                    type="number"
                                    min={0}
                                    max={99}
                                    value={m.kills}
                                    onChange={(e) =>
                                      updateEditingMatch(mNum, {
                                        kills: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                                      })
                                    }
                                    className="bg-[#111] border border-white/15 rounded-md px-2 py-1 text-xs text-white text-center"
                                    aria-label={`Match ${mNum} kills`}
                                  />
                                  <span className="text-right text-xs font-black text-[#00ffcc]">
                                    {sc.totalPoints}pt
                                  </span>
                                </div>
                              );
                            }
                          )}
                        </div>

                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setEditing(null)}
                            className="flex-1 py-2.5 rounded-xl bg-[#222] hover:bg-[#2c2c2c] border border-white/10 text-xs font-bold uppercase text-neutral-200 inline-flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" /> Cancel
                          </button>
                          <button
                            type="button"
                            onClick={commitEdit}
                            className="flex-[2] py-2.5 rounded-xl bg-[#00ffcc] hover:bg-[#33ffd6] text-black text-xs font-black uppercase inline-flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" /> Save Permanent Changes
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap gap-2 text-[11px] text-neutral-400">
                          <span>
                            Scoring snapshot:{' '}
                            <strong className="text-neutral-200">
                              {rec.pointsConfigSnapshot?.name || 'Classic FF'}
                            </strong>
                          </span>
                          <span>•</span>
                          <span>Saved {rec.saveDate}</span>
                        </div>

                        <div className="space-y-1.5">
                          {Array.from({ length: rec.matchCount }, (_, i) => i + 1).map((mNum) => {
                            const m = rec.matches?.[mNum];
                            if (!m) return null;
                            const sc = calculateMatchScore(m, rec.pointsConfigSnapshot);
                            return (
                              <div
                                key={mNum}
                                className="flex items-center justify-between gap-2 py-2 px-3 rounded-lg bg-[#161616] border border-white/5 text-xs"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {m.proof?.url && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onOpenProof(
                                          m.proof!.url,
                                          `${rec.teamName} • ${rec.sessionName} • M${mNum}`
                                        )
                                      }
                                      className="shrink-0 cursor-pointer"
                                    >
                                      <img
                                        src={m.proof.url}
                                        alt={`M${mNum} proof`}
                                        className="w-10 h-7 rounded object-cover border border-white/20 hover:border-[#00ffcc]"
                                      />
                                    </button>
                                  )}
                                  <span className="text-neutral-300 truncate">
                                    <strong className="text-white">M{mNum}:</strong>{' '}
                                    {m.placement > 0 ? formatOrdinal(m.placement) : '-'} • {m.kills}{' '}
                                    kills
                                  </span>
                                </div>
                                <span className="font-bold text-[#00ffcc] shrink-0">
                                  {sc.totalPoints} pts
                                </span>
                              </div>
                            );
                          })}
                        </div>

                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => startEdit(rec)}
                            className="flex-1 min-w-[96px] py-2.5 px-3 rounded-xl bg-[#00ffcc]/12 hover:bg-[#00ffcc] border border-[#00ffcc]/40 text-[#00ffcc] hover:text-black text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => onLoadRecord(rec)}
                            className="flex-1 min-w-[110px] py-2.5 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500 border border-sky-400/35 text-sky-300 hover:text-black text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            Load
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              exportRecordCsv(rec);
                              onNotify('success', 'CSV exported');
                            }}
                            className="py-2.5 px-3 rounded-xl bg-[#1f1f1f] hover:bg-[#2a2a2a] border border-white/10 text-xs font-bold uppercase text-neutral-200 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5 text-[#00ffcc]" />
                            CSV
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              exportRecordPdf(rec);
                              onNotify('success', 'PDF exported');
                            }}
                            className="py-2.5 px-3 rounded-xl bg-[#1f1f1f] hover:bg-[#2a2a2a] border border-white/10 text-xs font-bold uppercase text-neutral-200 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5 text-[#00ffcc]" />
                            PDF
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onRequestConfirm({
                                title: 'Delete record?',
                                message: `Delete "${rec.sessionName}" (${rec.teamName}, ${rec.total} pts)?`,
                                confirmLabel: 'Delete',
                                danger: true,
                                onConfirm: () => onDeleteRecord(rec),
                              })
                            }
                            className="py-2.5 px-3 rounded-xl bg-red-500/10 hover:bg-red-500 border border-red-500/30 text-red-300 hover:text-white text-xs font-bold uppercase inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}

      {/* Pagination Load More */}
      {filtered.length > visibleCount && (
        <button
          type="button"
          onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
          className="squash-btn w-full py-3 rounded-xl bg-[#1a1a1a] hover:bg-[#242424] border border-white/10 text-xs font-bold uppercase tracking-wider text-[#00ffcc] cursor-pointer"
        >
          Load More ({filtered.length - visibleCount} remaining)
        </button>
      )}
    </div>
  );
}
