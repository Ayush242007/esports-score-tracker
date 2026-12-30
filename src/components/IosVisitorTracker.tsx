import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Download,
  RefreshCw,
  Search,
  Smartphone,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  ACTIVE_WINDOW_MS,
  clearAllIosVisitors,
  deleteIosVisitor,
  exportVisitorsCsv,
  fetchAllIosVisitors,
  getOrCreateVisitorId,
  getOwnerTrackerLink,
  getSavedVisitorName,
  hasBeenPromptedForName,
  loadCachedSnapshot,
  markNamePrompted,
  readAppIdentity,
  reportIosVisit,
  setSavedVisitorName,
  shouldOpenTrackerFromUrl,
  subscribeIosVisitors,
  type IosVisitorRecord,
} from '../services/iosVisitorTracker';

type SortMode = 'recent' | 'visits' | 'name';

function formatRelative(ts: number, now: number): string {
  const diff = Math.max(0, now - ts);
  const sec = Math.floor(diff / 1000);
  if (sec < 45) return 'Just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function isSameLocalDay(ts: number, now: number): boolean {
  const a = new Date(ts);
  const b = new Date(now);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function getInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.toLowerCase() === 'guest') return 'G';
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return trimmed.slice(0, 2).toUpperCase();
}

export function IosVisitorTracker() {
  const [nameSheetOpen, setNameSheetOpen] = useState<boolean>(
    () => !hasBeenPromptedForName() && !getSavedVisitorName()
  );
  const [nameInput, setNameInput] = useState<string>(() => getSavedVisitorName());
  const [dashboardOpen, setDashboardOpen] = useState<boolean>(() => shouldOpenTrackerFromUrl());
  const [visitors, setVisitors] = useState<IosVisitorRecord[]>(() =>
    Object.values(loadCachedSnapshot().visitors).sort((a, b) => b.lastSeen - a.lastSeen)
  );
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [copiedLink, setCopiedLink] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [myId] = useState<string>(() => getOrCreateVisitorId());

  const footerTapRef = useRef<{ count: number; lastTs: number }>({ count: 0, lastTs: 0 });
  const lastIdentitySigRef = useRef<string>('');

  const refreshVisitors = useCallback(async () => {
    setLoading(true);
    try {
      const { visitors: list } = await fetchAllIosVisitors();
      setVisitors(list);
      setNowTick(Date.now());
    } finally {
      setLoading(false);
    }
  }, []);

  // Record initial visit + gentle heartbeat + identity sync (Squad Name / Room Name)
  useEffect(() => {
    const syncIdentity = () => {
      const idn = readAppIdentity();
      const explicit = getSavedVisitorName();
      return `${explicit}|${idn.roomMemberName}|${idn.squadName}|${idn.roomCode}`;
    };

    lastIdentitySigRef.current = syncIdentity();
    void reportIosVisit(true);

    // Watch for Squad Name or Squad Room changes so the tracker reflects typed names
    const identityInterval = window.setInterval(() => {
      const nextSig = syncIdentity();
      if (nextSig !== lastIdentitySigRef.current) {
        lastIdentitySigRef.current = nextSig;
        void reportIosVisit(false);
      }
    }, 5000);

    // Heartbeat every 3 minutes while visible so "Active Now" stays accurate
    const heartbeatInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void reportIosVisit(false);
      }
    }, 3 * 60 * 1000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void reportIosVisit(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(identityInterval);
      window.clearInterval(heartbeatInterval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Hidden owner trigger: tap the "by ayushtarani" footer 5 times quickly
  useEffect(() => {
    const onDocClick = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (!target?.closest('footer')) return;
      const now = Date.now();
      const state = footerTapRef.current;
      if (now - state.lastTs > 2800) {
        state.count = 1;
      } else {
        state.count += 1;
      }
      state.lastTs = now;
      if (state.count >= 5) {
        state.count = 0;
        setDashboardOpen(true);
      }
    };

    const onHashChange = () => {
      if (shouldOpenTrackerFromUrl()) setDashboardOpen(true);
    };

    document.addEventListener('click', onDocClick);
    window.addEventListener('hashchange', onHashChange);
    return () => {
      document.removeEventListener('click', onDocClick);
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  // Live SSE subscription & refresh while Owner Dashboard is open
  useEffect(() => {
    if (!dashboardOpen) return;
    void refreshVisitors();

    const tickTimer = window.setInterval(() => setNowTick(Date.now()), 30000);
    const unsub = subscribeIosVisitors((incoming) => {
      setVisitors((prev) => {
        const idx = prev.findIndex((v) => v.id === incoming.id);
        let next: IosVisitorRecord[];
        if (idx === -1) {
          next = [incoming, ...prev];
        } else {
          const existing = prev[idx];
          const merged: IosVisitorRecord = {
            ...existing,
            ...incoming,
            displayName:
              incoming.displayName && incoming.displayName !== 'Guest'
                ? incoming.displayName
                : existing.displayName || 'Guest',
            squadName: incoming.squadName || existing.squadName,
            roomCode: incoming.roomCode || existing.roomCode,
            visits: Math.max(existing.visits || 0, incoming.visits || 0),
            firstSeen: Math.min(existing.firstSeen, incoming.firstSeen),
            lastSeen: Math.max(existing.lastSeen, incoming.lastSeen),
          };
          next = [...prev];
          next[idx] = merged;
        }
        return next.sort((a, b) => b.lastSeen - a.lastSeen);
      });
      setNowTick(Date.now());
    });

    return () => {
      window.clearInterval(tickTimer);
      unsub();
    };
  }, [dashboardOpen, refreshVisitors]);

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    setSavedVisitorName(nameInput);
    setNameSheetOpen(false);
    void reportIosVisit(false).then(() => {
      if (dashboardOpen) void refreshVisitors();
    });
  };

  const handleSkipName = () => {
    markNamePrompted();
    setNameSheetOpen(false);
  };

  const handleCopyOwnerLink = async () => {
    const link = getOwnerTrackerLink();
    try {
      await navigator.clipboard.writeText(link);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // fallback ignore
    }
  };

  const handleDeleteOne = async (id: string) => {
    setVisitors((prev) => prev.filter((v) => v.id !== id));
    const updated = await deleteIosVisitor(id);
    setVisitors(updated);
  };

  const handleClearAll = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      window.setTimeout(() => setConfirmClear(false), 3500);
      return;
    }
    setConfirmClear(false);
    setVisitors([]);
    await clearAllIosVisitors();
  };

  const stats = useMemo(() => {
    const activeNow = visitors.filter((v) => nowTick - v.lastSeen <= ACTIVE_WINDOW_MS).length;
    const today = visitors.filter((v) => isSameLocalDay(v.lastSeen, nowTick)).length;
    const totalOpens = visitors.reduce((acc, v) => acc + (Number(v.visits) || 0), 0);
    return {
      total: visitors.length,
      activeNow,
      today,
      totalOpens,
    };
  }, [visitors, nowTick]);

  const filteredVisitors = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? visitors.filter(
          (v) =>
            v.displayName.toLowerCase().includes(q) ||
            v.squadName.toLowerCase().includes(q) ||
            v.roomCode.toLowerCase().includes(q) ||
            v.device.toLowerCase().includes(q)
        )
      : visitors;

    return [...list].sort((a, b) => {
      if (sortMode === 'visits') return (b.visits || 0) - (a.visits || 0) || b.lastSeen - a.lastSeen;
      if (sortMode === 'name') return a.displayName.localeCompare(b.displayName);
      return b.lastSeen - a.lastSeen;
    });
  }, [visitors, search, sortMode]);

  const glassSheetStyle: React.CSSProperties = {
    background: 'rgba(20, 20, 22, 0.90)',
    WebkitBackdropFilter: 'saturate(180%) blur(28px)',
    backdropFilter: 'saturate(180%) blur(28px)',
  };

  return (
    <>
      {/* One-time lightweight Liquid Glass Name Prompt (iOS version only) */}
      {nameSheetOpen && !dashboardOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-3"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-visitor-name-title"
        >
          <form
            onSubmit={handleSaveName}
            style={glassSheetStyle}
            className="w-full max-w-sm rounded-[28px] border border-white/15 p-5 shadow-2xl animate-pop-in"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/25" />
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-2xl bg-[#2ee5b5]/18 border border-[#2ee5b5]/40 flex items-center justify-center shrink-0">
                <UserCheck className="w-5 h-5 text-[#2ee5b5]" />
              </div>
              <div>
                <h2 id="ios-visitor-name-title" className="text-[16px] font-bold text-white leading-tight">
                  Who&apos;s tracking today?
                </h2>
                <p className="text-[12px] text-white/55">
                  Shown in the creator&apos;s live iOS usage tracker
                </p>
              </div>
            </div>

            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Your name or IGN"
              maxLength={32}
              autoFocus
              className="w-full px-3.5 py-3 rounded-2xl bg-white/8 border border-white/15 text-white placeholder-white/35 text-[14px] outline-none focus:border-[#2ee5b5]/60 mb-3"
            />

            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleSkipName}
                className="flex-1 py-2.5 rounded-2xl bg-white/8 hover:bg-white/14 text-white/75 text-[13px] font-semibold cursor-pointer transition-colors"
              >
                Skip as Guest
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-2xl bg-[#2ee5b5] hover:bg-[#52ecc5] text-black text-[13px] font-bold cursor-pointer transition-colors"
              >
                Continue
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Owner Live Visitor Dashboard (open via ?tracker=1 or 5 taps on footer) */}
      {dashboardOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-md p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-tracker-dashboard-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDashboardOpen(false);
          }}
        >
          <div
            style={glassSheetStyle}
            className="w-full sm:max-w-lg max-h-[88vh] flex flex-col rounded-t-[30px] sm:rounded-[30px] border border-white/15 shadow-2xl overflow-hidden"
          >
            {/* Sheet grab handle */}
            <div className="flex justify-center pt-2.5 pb-1 shrink-0">
              <div className="h-1 w-10 rounded-full bg-white/25" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-4 pt-2 pb-3 border-b border-white/10 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-2xl bg-[#2ee5b5]/15 border border-[#2ee5b5]/35 flex items-center justify-center shrink-0">
                  <Activity className="w-4.5 h-4.5 text-[#2ee5b5]" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 id="ios-tracker-dashboard-title" className="text-[16px] font-bold text-white truncate">
                      iOS Live Tracker
                    </h2>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#2ee5b5]/15 border border-[#2ee5b5]/35 text-[10px] font-bold text-[#2ee5b5] uppercase tracking-wider">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#2ee5b5] animate-pulse" />
                      Live
                    </span>
                  </div>
                  <p className="text-[11px] text-white/50 truncate">
                    Tracks iOS web &amp; Home Screen users only
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDashboardOpen(false)}
                aria-label="Close tracker"
                className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white/80 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable content */}
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
              {/* KPI strip */}
              <div className="grid grid-cols-4 gap-2">
                <div className="rounded-2xl bg-white/6 border border-white/10 p-2.5 text-center">
                  <div className="text-[18px] font-extrabold text-white leading-tight">{stats.total}</div>
                  <div className="text-[10px] uppercase tracking-wide text-white/50 font-semibold mt-0.5">
                    Users
                  </div>
                </div>
                <div className="rounded-2xl bg-[#2ee5b5]/10 border border-[#2ee5b5]/25 p-2.5 text-center">
                  <div className="text-[18px] font-extrabold text-[#2ee5b5] leading-tight">
                    {stats.activeNow}
                  </div>
                  <div className="text-[10px] uppercase tracking-wide text-[#2ee5b5]/80 font-semibold mt-0.5">
                    Active
                  </div>
                </div>
                <div className="rounded-2xl bg-white/6 border border-white/10 p-2.5 text-center">
                  <div className="text-[18px] font-extrabold text-white leading-tight">{stats.today}</div>
                  <div className="text-[10px] uppercase tracking-wide text-white/50 font-semibold mt-0.5">
                    Today
                  </div>
                </div>
                <div className="rounded-2xl bg-white/6 border border-white/10 p-2.5 text-center">
                  <div className="text-[18px] font-extrabold text-white leading-tight">
                    {stats.totalOpens}
                  </div>
                  <div className="text-[10px] uppercase tracking-wide text-white/50 font-semibold mt-0.5">
                    Opens
                  </div>
                </div>
              </div>

              {/* Quick actions */}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => void refreshVisitors()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/8 hover:bg-white/15 border border-white/12 text-[11px] font-semibold text-white cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyOwnerLink()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/8 hover:bg-white/15 border border-white/12 text-[11px] font-semibold text-white cursor-pointer"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-[#2ee5b5]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedLink ? 'Copied!' : 'Owner Link'}
                </button>
                <button
                  type="button"
                  onClick={() => exportVisitorsCsv(visitors)}
                  disabled={visitors.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/8 hover:bg-white/15 border border-white/12 text-[11px] font-semibold text-white disabled:opacity-40 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNameInput(getSavedVisitorName());
                    setDashboardOpen(false);
                    setNameSheetOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/8 hover:bg-white/15 border border-white/12 text-[11px] font-semibold text-white cursor-pointer"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  My Name
                </button>
                <button
                  type="button"
                  onClick={() => void handleClearAll()}
                  disabled={visitors.length === 0}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[11px] font-semibold ml-auto cursor-pointer disabled:opacity-40 ${
                    confirmClear
                      ? 'bg-red-500/25 border-red-400/50 text-red-200'
                      : 'bg-white/6 hover:bg-red-500/15 border-white/12 text-red-300'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {confirmClear ? 'Tap to Clear' : 'Clear'}
                </button>
              </div>

              {/* Search & Sort */}
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name, squad, device..."
                    className="w-full pl-8 pr-3 py-2 rounded-2xl bg-white/6 border border-white/12 text-[12px] text-white placeholder-white/35 outline-none focus:border-[#2ee5b5]/50"
                  />
                </div>
                <div className="flex p-0.5 rounded-2xl bg-white/8 border border-white/10 shrink-0">
                  {(['recent', 'visits', 'name'] as SortMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setSortMode(mode)}
                      className={`px-2.5 py-1.5 rounded-xl text-[10px] font-bold capitalize cursor-pointer transition-colors ${
                        sortMode === mode
                          ? 'bg-[#2ee5b5]/20 text-[#2ee5b5]'
                          : 'text-white/55 hover:text-white/85'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              {/* Visitor List */}
              {filteredVisitors.length === 0 ? (
                <div className="rounded-2xl bg-white/4 border border-white/10 py-10 text-center">
                  <Users className="w-8 h-8 text-white/25 mx-auto mb-2" />
                  <p className="text-[13px] font-semibold text-white/65">
                    {loading ? 'Loading live visitors...' : 'No iOS visitors recorded yet'}
                  </p>
                  <p className="text-[11px] text-white/40 mt-1">
                    Open the iOS site on any phone to see it appear live here
                  </p>
                </div>
              ) : (
                <div className="space-y-2 pb-3">
                  {filteredVisitors.map((v) => {
                    const active = nowTick - v.lastSeen <= ACTIVE_WINDOW_MS;
                    const isGuest = !v.displayName || v.displayName.toLowerCase() === 'guest';
                    const isYou = v.id === myId;
                    return (
                      <div
                        key={v.id}
                        className="flex items-center gap-3 rounded-2xl bg-white/6 border border-white/10 px-3 py-2.5"
                      >
                        <div className="relative shrink-0">
                          <div
                            className={`w-10 h-10 rounded-full flex items-center justify-center text-[13px] font-extrabold border ${
                              isGuest
                                ? 'bg-white/10 border-white/15 text-white/65'
                                : 'bg-[#2ee5b5]/18 border-[#2ee5b5]/40 text-[#2ee5b5]'
                            }`}
                          >
                            {getInitials(v.displayName)}
                          </div>
                          {active && (
                            <span
                              title="Active now"
                              className="w-2.5 h-2.5 rounded-full bg-[#2ee5b5] border-2 border-[#141416] absolute bottom-0 right-0"
                            />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[14px] font-bold text-white truncate">
                              {v.displayName || 'Guest'}
                            </span>
                            {isYou && (
                              <span className="px-1.5 py-0.5 rounded-md bg-white/12 text-[9px] font-bold text-white/80 uppercase">
                                You
                              </span>
                            )}
                            {v.squadName && v.squadName !== v.displayName && (
                              <span className="px-1.5 py-0.5 rounded-md bg-[#0a84ff]/20 border border-[#0a84ff]/35 text-[9px] font-bold text-[#64d2ff] truncate max-w-[120px]">
                                {v.squadName}
                              </span>
                            )}
                            {v.roomCode && (
                              <span className="px-1.5 py-0.5 rounded-md bg-amber-500/18 border border-amber-400/30 text-[9px] font-bold text-amber-300">
                                Room {v.roomCode}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2 text-[11px] text-white/50 mt-0.5 flex-wrap">
                            <span className="inline-flex items-center gap-1">
                              <Smartphone className="w-3 h-3" />
                              {v.device}
                            </span>
                            <span>•</span>
                            <span>
                              {v.visits} {v.visits === 1 ? 'visit' : 'visits'}
                            </span>
                            <span>•</span>
                            <span className={active ? 'text-[#2ee5b5] font-semibold' : ''}>
                              {formatRelative(v.lastSeen, nowTick)}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleDeleteOne(v.id)}
                          aria-label={`Remove ${v.displayName}`}
                          className="p-2 rounded-xl text-white/35 hover:text-red-300 hover:bg-red-500/15 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
