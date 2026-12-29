import { useMemo, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  Cloud,
  Database,
  FileSpreadsheet,
  FileText,
  HardDrive,
  Search,
  Trash2,
  Trophy,
  Upload,
} from 'lucide-react';
import type { SavedRecord } from '../types';
import { calculateMatchScore, formatOrdinal, formatTime12h } from '../utils/scoring';
import { exportRecordCsv, exportRecordPdf } from '../services/export';

interface HistoryPageProps {
  records: SavedRecord[];
  loading: boolean;
  onLoadRecord: (record: SavedRecord) => void;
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
  onLoadRecord,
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

  return (
    <div className="space-y-4 animate-slide-in">
      {/* Search & Filters */}
      <div className="glass-card rounded-2xl p-4 space-y-3 neon-top-edge">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-black uppercase tracking-wider text-white border-l-4 border-[#00ffcc] pl-3">
            Saved History
          </h2>
          <span className="text-xs text-neutral-400 font-semibold">
            {filtered.length} {filtered.length === 1 ? 'record' : 'records'}
          </span>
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
            Save a session from the Track tab or adjust your search filters.
          </p>
        </div>
      )}

      {/* Records List */}
      {!loading &&
        shown.map((rec) => {
          const open = expandedId === rec.firebaseId;
          const SourceIcon =
            rec.source === 'cloud' ? Cloud : rec.source === 'legacy' ? Database : HardDrive;
          const sourceLabel =
            rec.source === 'cloud' ? 'Cloud' : rec.source === 'legacy' ? 'Legacy' : 'Saved';

          return (
            <div
              key={`${rec.source}-${rec.firebaseId}`}
              className="glass-card rounded-2xl overflow-hidden transition hover:border-white/20"
            >
              <button
                type="button"
                onClick={() => {
                  onTapSound();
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
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[10px] uppercase tracking-wider text-neutral-500">Total</div>
                  <div className="text-2xl font-black text-[#00ffcc] leading-none mt-0.5">
                    {rec.total}
                  </div>
                </div>
              </button>

              {open && (
                <div className="px-4 pb-4 pt-2 bg-[#101010] border-t border-white/5 space-y-3">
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
                              {m.placement > 0 ? formatOrdinal(m.placement) : '-'} • {m.kills} kills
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
                      onClick={() => onLoadRecord(rec)}
                      className="flex-1 min-w-[120px] py-2.5 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500 border border-sky-400/35 text-sky-300 hover:text-black text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Load Tracker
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
                      className="py-2.5 px-3 rounded-xl bg-red-500/10 hover:bg-red-500 border border-red-500/30 text-red-300 hover:text-white text-xs font-bold uppercase inline-flex items-center gap-1 cursor-pointer transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

      {/* Pagination Load More */}
      {filtered.length > visibleCount && (
        <button
          type="button"
          onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
          className="w-full py-3 rounded-xl bg-[#1a1a1a] hover:bg-[#242424] border border-white/10 text-xs font-bold uppercase tracking-wider text-[#00ffcc] cursor-pointer transition"
        >
          Load More ({filtered.length - visibleCount} remaining)
        </button>
      )}
    </div>
  );
}
