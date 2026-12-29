import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Calculator,
  History as HistoryIcon,
  Radio,
  Settings,
  Trophy,
  Users,
  WifiOff,
} from 'lucide-react';
import type {
  AppSettings,
  MatchEntry,
  NavTab,
  PointsConfig,
  SavedRecord,
  SessionDraft,
  SquadRoomData,
  TeamProfile,
  ToastMessage,
} from './types';
import {
  calculateSessionTotals,
  createDefaultTeam,
  createEmptyMatchesMap,
  DEFAULT_POINTS_CONFIG,
  formatSaveDate,
  WATERMARK_TEXT,
} from './utils/scoring';
import { playTapSound } from './utils/sound';
import {
  clearAllLocalData,
  clearDraft,
  loadDraft,
  loadLocalRecords,
  loadSettings,
  loadTeams,
  saveDraft,
  saveLocalRecords,
  saveSettings,
  saveTeams,
} from './services/storage';
import {
  getRoomCodeFromUrl,
  loadActiveRoomSession,
  pushSquadRoomUpdate,
  subscribeSquadRoom,
  type ActiveRoomSession,
  type RoomSyncStatus,
} from './services/squadRoom';
import { TeamAvatar } from './components/TeamAvatar';
import { ToastContainer } from './components/ToastContainer';
import { ConfirmModal } from './components/ConfirmModal';
import { ProofLightbox } from './components/ProofLightbox';
import { SquadRoomModal } from './components/SquadRoomModal';
import type { BatchRow } from './components/BatchScanModal';
import { TrackPage } from './pages/TrackPage';
import { HistoryPage } from './pages/HistoryPage';
import { StatsPage } from './pages/StatsPage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { SettingsPage } from './pages/SettingsPage';

interface ConfirmState {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Calculator }> = [
  { id: 'track', label: 'Track', icon: Calculator },
  { id: 'history', label: 'History', icon: HistoryIcon },
  { id: 'stats', label: 'Stats', icon: BarChart3 },
  { id: 'board', label: 'Board', icon: Trophy },
  { id: 'settings', label: 'Teams', icon: Settings },
];

export function App() {
  const [tab, setTab] = useState<NavTab>('track');
  const [online, setOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const [teams, setTeams] = useState<TeamProfile[]>(() => loadTeams());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [draft, setDraft] = useState<SessionDraft>(() =>
    loadDraft(settings.pointsConfig.matchCount, settings.activeTeamId)
  );
  const [records, setRecords] = useState<SavedRecord[]>(() => loadLocalRecords());
  const [saving, setSaving] = useState<boolean>(false);

  // Live Squad Room state (4–5 members watch & edit together via room code)
  const [roomSession, setRoomSession] = useState<ActiveRoomSession | null>(() =>
    loadActiveRoomSession()
  );
  const [roomData, setRoomData] = useState<SquadRoomData | null>(null);
  const [roomStatus, setRoomStatus] = useState<RoomSyncStatus>('local-only');
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [urlJoinCode, setUrlJoinCode] = useState('');

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [proofView, setProofView] = useState<{ url?: string; title?: string }>({});
  const [confirmState, setConfirmState] = useState<ConfirmState>({
    open: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  const soundRef = useRef(settings.soundEnabled);
  soundRef.current = settings.soundEnabled;

  // Guard to avoid pushing remote updates straight back out
  const applyingRemoteRef = useRef(false);
  const pushTimerRef = useRef<number | null>(null);

  const notify = useCallback(
    (
      type: ToastMessage['type'],
      title: string,
      description?: string,
      extra?: Pick<ToastMessage, 'actionLabel' | 'onAction' | 'duration'>
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const msg: ToastMessage = { id, type, title, description, ...extra };
      setToasts((prev) => [msg, ...prev].slice(0, 4));
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, extra?.duration ?? (extra?.actionLabel ? 6500 : 3800));
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const tapSound = useCallback((tone: 'tap' | 'success' | 'warn' = 'tap') => {
    playTapSound(soundRef.current, tone);
  }, []);

  const requestConfirm = useCallback((opts: Omit<ConfirmState, 'open'>) => {
    setConfirmState({ ...opts, open: true });
  }, []);

  // Auto-open Join dialog if opened via ?room=CODE invite link
  useEffect(() => {
    const code = getRoomCodeFromUrl();
    if (code && code.length === 6) {
      setUrlJoinCode(code);
      setRoomModalOpen(true);
    }
  }, []);

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  // Autosave everything directly on this device
  useEffect(() => {
    saveDraft(draft);
  }, [draft]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    saveTeams(teams);
  }, [teams]);

  useEffect(() => {
    saveLocalRecords(records);
  }, [records]);

  const sortedRecords = useMemo(
    () => [...records].sort((a, b) => (b.id || 0) - (a.id || 0)),
    [records]
  );

  const activeTeam = useMemo<TeamProfile>(() => {
    return teams.find((t) => t.id === settings.activeTeamId) || teams[0] || createDefaultTeam();
  }, [teams, settings.activeTeamId]);

  const displayTeamName = activeTeam.name.trim() || 'Your Squad';

  const totals = useMemo(
    () => calculateSessionTotals(draft.matches, settings.pointsConfig),
    [draft.matches, settings.pointsConfig]
  );

  // Subscribe to active live Squad Room
  useEffect(() => {
    if (!roomSession) {
      setRoomData(null);
      return;
    }

    const unsub = subscribeSquadRoom(
      roomSession,
      (remote) => {
        setRoomData(remote);
        applyingRemoteRef.current = true;

        if (remote.draft) {
          setDraft((prev) => {
            if ((remote.draft.updatedAt || 0) >= (prev.updatedAt || 0) - 50) {
              return remote.draft;
            }
            return prev;
          });
        }
        if (remote.pointsConfig) {
          setSettings((prev) => ({
            ...prev,
            pointsConfig: remote.pointsConfig,
          }));
        }
        if (remote.squadName) {
          setTeams((prev) =>
            prev.map((t) =>
              t.id === settings.activeTeamId ? { ...t, name: remote.squadName } : t
            )
          );
        }
        // Sync member names into local roster slots
        const memList = Object.values(remote.members || {});
        if (memList.length > 0) {
          setTeams((prev) =>
            prev.map((t) => {
              if (t.id !== settings.activeTeamId) return t;
              const players: [string, string, string, string] = [
                memList[0]?.name || t.players[0],
                memList[1]?.name || t.players[1],
                memList[2]?.name || t.players[2],
                memList[3]?.name || t.players[3],
              ];
              const substitute = memList[4]?.name || t.substitute;
              return { ...t, players, substitute };
            })
          );
        }

        setTimeout(() => {
          applyingRemoteRef.current = false;
        }, 120);
      },
      setRoomStatus
    );

    return unsub;
  }, [roomSession, settings.activeTeamId]);

  // Debounced broadcast helper when connected to a Squad Room
  const scheduleRoomPush = useCallback(
    (patch: Parameters<typeof pushSquadRoomUpdate>[1]) => {
      if (!roomSession || applyingRemoteRef.current) return;
      if (pushTimerRef.current) window.clearTimeout(pushTimerRef.current);
      pushTimerRef.current = window.setTimeout(() => {
        pushSquadRoomUpdate(roomSession, patch).catch(() => {});
      }, 220);
    },
    [roomSession]
  );

  function handleUpdateDraft(patch: Partial<SessionDraft>) {
    setDraft((prev) => {
      const next = { ...prev, ...patch, updatedAt: Date.now() };
      scheduleRoomPush({ draft: next });
      return next;
    });
  }

  function handleUpdateMatch(matchNumber: number, patch: Partial<MatchEntry>) {
    setDraft((prev) => {
      const existing = prev.matches[matchNumber] || {
        matchNumber,
        placement: 0,
        kills: 0,
      };
      const next: SessionDraft = {
        ...prev,
        updatedAt: Date.now(),
        matches: {
          ...prev.matches,
          [matchNumber]: { ...existing, ...patch, matchNumber },
        },
      };
      scheduleRoomPush({ draft: next });
      return next;
    });
  }

  function handleApplyBatch(rows: BatchRow[]) {
    setDraft((prev) => {
      const nextMatches = { ...prev.matches };
      for (const row of rows) {
        let proof = nextMatches[row.matchNumber]?.proof;
        if (row.thumbnailDataUrl) {
          proof = {
            url: row.thumbnailDataUrl,
            hash: row.imageHash,
            fileName: row.fileName,
            storedAs: 'inline',
            uploadedAt: Date.now(),
          };
        }

        nextMatches[row.matchNumber] = {
          matchNumber: row.matchNumber,
          placement: row.placement,
          kills: row.kills,
          playerKills:
            row.players.length > 0
              ? row.players.map((p, idx) => ({ playerId: `p-${idx}`, name: p.name, kills: p.kills }))
              : nextMatches[row.matchNumber]?.playerKills,
          proof,
        };
      }
      const next = { ...prev, matches: nextMatches, updatedAt: Date.now() };
      scheduleRoomPush({ draft: next });
      return next;
    });
    tapSound('success');
    notify('success', `Applied ${rows.length} matches`, 'Review your grand total below.');
  }

  async function handleSaveSession() {
    tapSound();
    setSaving(true);
    const now = new Date();
    const savedTeamName = activeTeam.name.trim() || 'Unnamed Squad';
    const record: SavedRecord = {
      firebaseId: `local-${Date.now()}`,
      id: now.getTime(),
      saveDate: formatSaveDate(now),
      sessionName: draft.sessionName.trim() || 'Scrims Session',
      sessionDate: draft.sessionDate,
      lobbyTime: draft.lobbyTime,
      teamId: activeTeam.id,
      teamName: savedTeamName,
      teamTag: activeTeam.tag,
      teamLogo: activeTeam.logoUrl,
      total: totals.grandTotal,
      placementTotal: totals.placementTotal,
      killTotal: totals.killTotal,
      booyahs: totals.booyahs,
      matchCount: settings.pointsConfig.matchCount,
      pointsConfigSnapshot: {
        ...settings.pointsConfig,
        placementPoints: { ...settings.pointsConfig.placementPoints },
      },
      matches: JSON.parse(JSON.stringify(draft.matches)),
      source: 'local',
      synced: Boolean(roomSession && roomStatus === 'live'),
      updatedAt: now.getTime(),
    };

    setRecords((prev) => [record, ...prev]);
    setSaving(false);
    tapSound('success');
    notify('success', 'Session saved!', `${savedTeamName} — ${record.total} pts saved.`);
  }

  function handleResetSession() {
    const fresh = clearDraft(settings.pointsConfig.matchCount, activeTeam.id);
    setDraft(fresh);
    scheduleRoomPush({ draft: fresh });
    tapSound('tap');
    notify('info', 'Session reset', 'Ready for a fresh set of matches.');
  }

  function handleLoadRecord(record: SavedRecord) {
    tapSound('success');
    const cfg = record.pointsConfigSnapshot || DEFAULT_POINTS_CONFIG;
    setSettings((prev) => ({
      ...prev,
      pointsConfig: {
        ...cfg,
        placementPoints: { ...cfg.placementPoints },
      },
    }));

    const loadedMatches = createEmptyMatchesMap(cfg.matchCount);
    for (let i = 1; i <= cfg.matchCount; i++) {
      if (record.matches?.[i]) {
        loadedMatches[i] = { ...record.matches[i], matchNumber: i };
      }
    }

    const nextDraft: SessionDraft = {
      sessionName: record.sessionName || 'Loaded Session',
      sessionDate: record.sessionDate || draft.sessionDate,
      lobbyTime: record.lobbyTime || '',
      teamId: activeTeam.id,
      matches: loadedMatches,
      updatedAt: Date.now(),
    };
    setDraft(nextDraft);
    scheduleRoomPush({ draft: nextDraft, pointsConfig: cfg });
    setTab('track');
    notify('success', 'Loaded into tracker', `${record.teamName} — ${record.total} pts`);
  }

  function handleDeleteRecord(record: SavedRecord) {
    tapSound('warn');
    setRecords((prev) => prev.filter((r) => r.firebaseId !== record.firebaseId));
    notify('info', 'Record deleted', `${record.teamName} — ${record.sessionName}`, {
      actionLabel: 'Undo',
      duration: 7000,
      onAction: () => {
        setRecords((prev) => [record, ...prev]);
        notify('success', 'Record restored');
      },
    });
  }

  function handleUpdateTeam(updated: TeamProfile) {
    setTeams((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    if (updated.id === settings.activeTeamId) {
      scheduleRoomPush({ squadName: updated.name, squadTag: updated.tag });
    }
  }

  function handleCreateTeam(name: string) {
    const now = Date.now();
    const tag = name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase() || 'SQ';
    const created: TeamProfile = {
      id: `team-${now}`,
      name,
      tag,
      players: ['Player 1', 'Player 2', 'Player 3', 'Player 4'],
      substitute: 'Sub',
      createdAt: now,
      updatedAt: now,
    };
    setTeams((prev) => [...prev, created]);
    setSettings((prev) => ({ ...prev, activeTeamId: created.id }));
    tapSound('success');
    notify('success', `Switched to ${name}`);
  }

  function handleSwitchTeam(teamId: string) {
    setSettings((prev) => ({ ...prev, activeTeamId: teamId }));
    setDraft((prev) => ({ ...prev, teamId }));
    const found = teams.find((t) => t.id === teamId);
    if (found) notify('info', `Active squad: ${found.name || 'Unnamed Squad'}`);
  }

  function handleDeleteTeam(teamId: string) {
    const next = teams.filter((t) => t.id !== teamId);
    if (next.length === 0) return;
    setTeams(next);
    const nextActive = settings.activeTeamId === teamId ? next[0].id : settings.activeTeamId;
    setSettings((prev) => ({ ...prev, activeTeamId: nextActive }));
    notify('info', 'Squad removed');
  }

  function handleUpdateSettings(patch: Partial<AppSettings>) {
    setSettings((prev) => ({ ...prev, ...patch }));
  }

  function handleUpdatePointsConfig(cfg: PointsConfig) {
    setSettings((prev) => ({ ...prev, pointsConfig: cfg }));
    setDraft((prev) => {
      const nextMatches = { ...prev.matches };
      for (let i = 1; i <= cfg.matchCount; i++) {
        if (!nextMatches[i]) {
          nextMatches[i] = { matchNumber: i, placement: 0, kills: 0 };
        }
      }
      const next = { ...prev, matches: nextMatches, updatedAt: Date.now() };
      scheduleRoomPush({ draft: next, pointsConfig: cfg });
      return next;
    });
  }

  function handleClearLocalCache() {
    clearAllLocalData();
    const defTeam = createDefaultTeam();
    setTeams([defTeam]);
    const defSettings = loadSettings();
    setSettings(defSettings);
    setRecords([]);
    setDraft(clearDraft(defSettings.pointsConfig.matchCount, defTeam.id));
    notify('info', 'Local data cleared');
  }

  const roomMembersCount = roomData ? Object.keys(roomData.members || {}).length : 0;

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top App Header */}
      <header className="sticky top-0 z-30 bg-[#0d0d0d]/90 backdrop-blur-md border-b border-white/10">
        <div className="max-w-5xl mx-auto px-3.5 py-3 flex items-center justify-between gap-2.5">
          {/* Active Squad Name + Avatar */}
          <button
            type="button"
            onClick={() => {
              tapSound();
              setTab('settings');
            }}
            className="flex items-center gap-2.5 sm:gap-3 min-w-0 text-left group cursor-pointer"
            title="Edit squad name & roster"
          >
            <TeamAvatar
              name={activeTeam.name}
              tag={activeTeam.tag}
              logoUrl={activeTeam.logoUrl}
              size="md"
            />
            <div className="min-w-0">
              <div
                className={`text-base sm:text-xl font-black uppercase tracking-widest truncate transition ${
                  activeTeam.name.trim()
                    ? 'text-[#00ffcc] glow-text group-hover:text-white'
                    : 'text-neutral-400 group-hover:text-[#00ffcc]'
                }`}
              >
                {displayTeamName}
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2 text-[9px] sm:text-[11px] uppercase tracking-[0.12em] sm:tracking-[0.18em] text-[#a3a3a3] whitespace-nowrap">
                <span>Score Tracker</span>
                <span className="hidden sm:inline">•</span>
                <span className="inline-flex items-center gap-1 font-bold">
                  {online ? (
                    <>
                      <span className="w-1.5 h-1.5 rounded-full bg-[#00ffcc] live-dot" />
                      <span className="text-[#00ffcc]">LIVE</span>
                    </>
                  ) : (
                    <>
                      <WifiOff className="w-3 h-3 text-amber-400" />
                      <span className="text-amber-400">OFFLINE</span>
                    </>
                  )}
                </span>
              </div>
            </div>
          </button>

          {/* Desktop Navigation Rail */}
          <nav
            className="hidden md:flex items-center gap-1 bg-[#141414] border border-white/10 rounded-xl p-1"
            aria-label="Primary navigation"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    tapSound();
                    setTab(item.id);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold uppercase tracking-wider cursor-pointer transition ${
                    active
                      ? 'bg-[#00ffcc]/15 text-[#00ffcc] border border-[#00ffcc]/35'
                      : 'text-neutral-400 hover:text-white border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Squad Room Connect Button */}
          <button
            type="button"
            onClick={() => {
              tapSound();
              setRoomModalOpen(true);
            }}
            className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl border text-xs font-bold uppercase tracking-wider cursor-pointer transition ${
              roomSession
                ? 'bg-[#00ffcc]/15 border-[#00ffcc]/50 text-[#00ffcc] glow-border'
                : 'bg-[#181818] hover:bg-[#222] border-white/15 text-neutral-100'
            }`}
            title="Connect 4–5 squad members to watch & edit live"
          >
            {roomSession ? (
              <>
                <Radio className="w-3.5 h-3.5 live-dot" />
                <span>{roomMembersCount || 1}/5</span>
              </>
            ) : (
              <>
                <Users className="w-3.5 h-3.5 text-[#00ffcc]" />
                <span className="hidden sm:inline">Squad Room</span>
                <span className="sm:hidden">Room</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Live Squad Banner when connected */}
      {roomSession && (
        <div className="bg-[#0e201b] border-b border-[#00ffcc]/25 px-4 py-1.5 text-center text-[11px] text-[#b4fff0]">
          <button
            type="button"
            onClick={() => setRoomModalOpen(true)}
            className="inline-flex items-center flex-wrap justify-center gap-2 cursor-pointer hover:underline"
          >
            <span className="font-bold uppercase tracking-wider text-[#00ffcc]">
              Room {roomSession.roomCode}
            </span>
            <span>• {roomMembersCount}/5 members</span>
            {roomData?.lastUpdatedBy && <span>• Last edit: {roomData.lastUpdatedBy}</span>}
          </button>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-3 sm:px-4 pt-4 pb-24 md:pb-8">
        {tab === 'track' && (
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_290px] gap-4 items-start">
            <div className="max-w-[540px] lg:max-w-none mx-auto w-full">
              <TrackPage
                draft={draft}
                activeTeam={activeTeam}
                settings={settings}
                totals={totals}
                history={sortedRecords}
                saving={saving}
                onUpdateDraft={handleUpdateDraft}
                onUpdateMatch={handleUpdateMatch}
                onUpdateTeamName={(name) =>
                  handleUpdateTeam({ ...activeTeam, name, updatedAt: Date.now() })
                }
                onApplyBatch={handleApplyBatch}
                onSaveSession={handleSaveSession}
                onResetSession={handleResetSession}
                onLoadRecord={handleLoadRecord}
                onDeleteRecord={handleDeleteRecord}
                onOpenProof={(url, title) => setProofView({ url, title })}
                onGoToHistory={() => setTab('history')}
                onTapSound={tapSound}
                onNotify={notify}
                onRequestConfirm={requestConfirm}
              />
            </div>

            {/* Desktop Live Command Sidebar */}
            <aside className="hidden lg:block space-y-4 sticky top-20">
              <div className="glass-card neon-top-edge rounded-2xl p-4 space-y-3">
                <div className="flex items-center gap-3">
                  <TeamAvatar
                    name={activeTeam.name}
                    tag={activeTeam.tag}
                    logoUrl={activeTeam.logoUrl}
                    size="md"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-black uppercase text-white truncate">
                      {displayTeamName}
                    </div>
                    <div className="text-[11px] text-neutral-400 truncate">
                      {settings.pointsConfig.name}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-[#0e1b18] border border-[#00ffcc]/25 p-3.5 text-center">
                  <div className="text-[10px] uppercase tracking-widest text-neutral-400">
                    Live Total
                  </div>
                  <div className="text-4xl font-black text-[#00ffcc] glow-text mt-0.5">
                    {totals.grandTotal}
                  </div>
                  <div className="text-[11px] text-neutral-400 mt-1">
                    {totals.playedCount}/{settings.pointsConfig.matchCount} played •{' '}
                    {totals.totalKills} kills • {totals.booyahs} Booyah
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setRoomModalOpen(true)}
                  className="w-full py-2.5 px-3 rounded-xl bg-[#00ffcc]/12 hover:bg-[#00ffcc] border border-[#00ffcc]/35 text-[#00ffcc] hover:text-black text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  <Users className="w-3.5 h-3.5" />
                  {roomSession ? `Manage Room (${roomSession.roomCode})` : 'Connect 4–5 Members'}
                </button>
              </div>

              <div className="glass-card rounded-2xl p-4 text-[11px] text-neutral-400 leading-relaxed">
                <div className="font-bold uppercase tracking-wider text-neutral-200 mb-1">
                  Quick Tips
                </div>
                <ul className="list-disc pl-4 space-y-1">
                  <li>Tuned for Free Fire BR-Ranked <strong>#rank/15</strong> screenshots &amp; K-column sum.</li>
                  <li>Use <strong>Squad Room</strong> to share one code so all 4–5 teammates edit live.</li>
                  <li>Press <kbd className="px-1 bg-white/10 rounded">Ctrl+V</kbd> to paste a screenshot directly.</li>
                </ul>
              </div>
            </aside>
          </div>
        )}

        {tab === 'history' && (
          <HistoryPage
            records={sortedRecords}
            loading={false}
            onLoadRecord={handleLoadRecord}
            onDeleteRecord={handleDeleteRecord}
            onOpenProof={(url, title) => setProofView({ url, title })}
            onRequestConfirm={requestConfirm}
            onTapSound={tapSound}
            onNotify={notify}
          />
        )}

        {tab === 'stats' && (
          <StatsPage records={sortedRecords} activeTeamName={displayTeamName} />
        )}

        {tab === 'board' && <LeaderboardPage records={sortedRecords} onNotify={notify} />}

        {tab === 'settings' && (
          <SettingsPage
            teams={teams}
            activeTeam={activeTeam}
            settings={settings}
            onUpdateTeam={handleUpdateTeam}
            onCreateTeam={handleCreateTeam}
            onSwitchTeam={handleSwitchTeam}
            onDeleteTeam={handleDeleteTeam}
            onUpdateSettings={handleUpdateSettings}
            onUpdatePointsConfig={handleUpdatePointsConfig}
            onClearLocalCache={handleClearLocalCache}
            onRequestConfirm={requestConfirm}
            onTapSound={tapSound}
            onNotify={notify}
          />
        )}
      </main>

      {/* Watermark Footer — ONLY "by ayushtarani" */}
      <footer className="pb-20 md:pb-5 pt-2 text-center">
        <span className="text-[11px] tracking-[0.2em] text-neutral-500 font-medium">
          {WATERMARK_TEXT}
        </span>
      </footer>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#0e0e0e]/95 backdrop-blur-md border-t border-white/10 safe-pb"
        aria-label="Mobile navigation"
      >
        <div className="grid grid-cols-5 px-1 pt-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  tapSound();
                  setTab(item.id);
                }}
                className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl cursor-pointer transition ${
                  active ? 'text-[#00ffcc]' : 'text-neutral-500'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-bold uppercase tracking-wider">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals & Toasts */}
      <SquadRoomModal
        open={roomModalOpen}
        initialJoinCode={urlJoinCode}
        activeSession={roomSession}
        roomData={roomData}
        syncStatus={roomStatus}
        activeTeam={activeTeam}
        draft={draft}
        pointsConfig={settings.pointsConfig}
        onSessionChange={(session, room, status) => {
          setRoomSession(session);
          setRoomData(room);
          setRoomStatus(status);
          if (room?.draft) setDraft(room.draft);
          if (room?.squadName) {
            setTeams((prev) =>
              prev.map((t) =>
                t.id === settings.activeTeamId ? { ...t, name: room.squadName } : t
              )
            );
          }
        }}
        onNotify={notify}
        onClose={() => setRoomModalOpen(false)}
      />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      <ConfirmModal
        open={confirmState.open}
        title={confirmState.title}
        message={confirmState.message}
        confirmLabel={confirmState.confirmLabel}
        danger={confirmState.danger}
        onCancel={() => setConfirmState((s) => ({ ...s, open: false }))}
        onConfirm={() => {
          const fn = confirmState.onConfirm;
          setConfirmState((s) => ({ ...s, open: false }));
          fn();
        }}
      />
      <ProofLightbox
        open={Boolean(proofView.url)}
        imageUrl={proofView.url}
        title={proofView.title}
        onClose={() => setProofView({})}
      />
    </div>
  );
}

export default App;
