import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Calculator,
  Headphones,
  History as HistoryIcon,
  Mic,
  MicOff,
  Radio,
  Settings,
  Trophy,
  Users,
  Volume2,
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
  deleteRecordFromRoomHistory,
  getInitialTabFromUrl,
  getRoomCodeFromUrl,
  loadActiveRoomSession,
  pushSquadRoomUpdate,
  saveRecordToRoomHistory,
  subscribeSquadRoom,
  type ActiveRoomSession,
  type RoomSyncStatus,
} from './services/squadRoom';
import { TeamAvatar } from './components/TeamAvatar';
import { ToastContainer } from './components/ToastContainer';
import { ConfirmModal } from './components/ConfirmModal';
import { ProofLightbox } from './components/ProofLightbox';
import { SquadRoomModal } from './components/SquadRoomModal';
import { VoiceChatModal } from './components/VoiceChatModal';
import {
  getVoiceCodeFromUrl,
  voiceChat,
  type VoiceStateSnapshot,
} from './services/voiceChat';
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
  const [tab, setTab] = useState<NavTab>(() => getInitialTabFromUrl() || 'track');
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

  // Live Squad Room + Permanent Shared History state
  const [roomSession, setRoomSession] = useState<ActiveRoomSession | null>(() =>
    loadActiveRoomSession()
  );
  const [roomData, setRoomData] = useState<SquadRoomData | null>(null);
  const [roomStatus, setRoomStatus] = useState<RoomSyncStatus>('local-only');
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [urlJoinCode, setUrlJoinCode] = useState('');

  // Zero-login Discord-style Voice Chat state (with Raw POV media routing)
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [urlVoiceCode, setUrlVoiceCode] = useState('');
  const [voiceState, setVoiceState] = useState<VoiceStateSnapshot>(() => voiceChat.getSnapshot());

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

  // Subscribe to WebRTC voice chat engine updates
  useEffect(() => voiceChat.subscribe(setVoiceState), []);

  // Auto-open Join dialog when opened via ?room=CODE or ?voice=CODE
  useEffect(() => {
    const code = getRoomCodeFromUrl();
    const targetTab = getInitialTabFromUrl();
    const vCode = getVoiceCodeFromUrl();
    if (targetTab) setTab(targetTab);
    if (vCode && vCode.length >= 4) {
      setUrlVoiceCode(vCode);
      setVoiceModalOpen(true);
    } else if (code && code.length === 6) {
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

  // Combine permanent shared room history + local history (newest version wins by firebaseId)
  const combinedRecords = useMemo(() => {
    const map = new Map<string, SavedRecord>();
    for (const r of records) {
      map.set(r.firebaseId, r);
    }
    if (roomData?.history) {
      for (const [id, remoteRec] of Object.entries(roomData.history)) {
        const existing = map.get(id);
        if (!existing || (remoteRec.updatedAt || 0) >= (existing.updatedAt || 0)) {
          map.set(id, { ...remoteRec, firebaseId: id, source: 'cloud', synced: true });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => (b.id || 0) - (a.id || 0));
  }, [records, roomData?.history]);

  const activeTeam = useMemo<TeamProfile>(() => {
    return teams.find((t) => t.id === settings.activeTeamId) || teams[0] || createDefaultTeam();
  }, [teams, settings.activeTeamId]);

  const displayTeamName = activeTeam.name.trim() || 'Your Squad';

  const totals = useMemo(
    () => calculateSessionTotals(draft.matches, settings.pointsConfig),
    [draft.matches, settings.pointsConfig]
  );

  // Subscribe to permanent Squad Room (live draft + permanent history)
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
      firebaseId: `rec-${Date.now()}`,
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
      source: roomSession ? 'cloud' : 'local',
      synced: Boolean(roomSession && roomStatus === 'live'),
      updatedAt: now.getTime(),
      lastEditedBy: roomSession?.memberName,
    };

    setRecords((prev) => [record, ...prev]);

    if (roomSession) {
      await saveRecordToRoomHistory(roomSession, record);
    }

    await new Promise((r) => setTimeout(r, 320));
    setSaving(false);
    tapSound('success');
    notify(
      'success',
      roomSession ? 'Saved to Shared History!' : 'Session saved!',
      roomSession
        ? `${savedTeamName} — ${record.total} pts (visible & editable anytime in Room ${roomSession.roomCode})`
        : `${savedTeamName} — ${record.total} pts saved on this device.`
    );
  }

  async function handleUpdateSavedRecord(updated: SavedRecord) {
    const withMeta: SavedRecord = {
      ...updated,
      updatedAt: Date.now(),
      lastEditedBy: roomSession?.memberName || updated.lastEditedBy,
    };
    setRecords((prev) => {
      const exists = prev.some((r) => r.firebaseId === withMeta.firebaseId);
      return exists
        ? prev.map((r) => (r.firebaseId === withMeta.firebaseId ? withMeta : r))
        : [withMeta, ...prev];
    });
    if (roomSession) {
      await saveRecordToRoomHistory(roomSession, withMeta);
    }
    notify(
      'success',
      'History record updated!',
      `${withMeta.teamName} • ${withMeta.total} pts saved permanently.`
    );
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
    if (roomSession) {
      deleteRecordFromRoomHistory(roomSession, record.firebaseId).catch(() => {});
    }
    notify('info', 'Record deleted', `${record.teamName} — ${record.sessionName}`, {
      actionLabel: 'Undo',
      duration: 7000,
      onAction: () => {
        setRecords((prev) => [record, ...prev]);
        if (roomSession) {
          saveRecordToRoomHistory(roomSession, record).catch(() => {});
        }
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
  const activeNavIndex = Math.max(
    0,
    NAV_ITEMS.findIndex((item) => item.id === tab)
  );

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top App Header with safe-area-top protection */}
      <header className="sticky top-0 z-30 bg-[#0d0d0d]/96 border-b border-white/10 safe-pt">
        <div className="max-w-5xl mx-auto px-3.5 pb-3 flex items-center justify-between gap-2.5">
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

          {/* Desktop Navigation Rail with smooth gliding pill */}
          <nav
            className="hidden md:flex relative items-center bg-[#141414] border border-white/10 rounded-xl p-1"
            aria-label="Primary navigation"
          >
            <div
              aria-hidden="true"
              className="pill-glide pointer-events-none absolute top-1 bottom-1 left-1 rounded-lg bg-[#00ffcc]/15 border border-[#00ffcc]/40"
              style={{
                width: `calc((100% - 8px) / ${NAV_ITEMS.length})`,
                transform: `translateX(${activeNavIndex * 100}%)`,
              }}
            />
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
                  className={`relative z-10 inline-flex items-center justify-center gap-1.5 px-3 py-2 w-[92px] rounded-lg text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                    active ? 'text-[#00ffcc]' : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${active ? 'animate-icon-pop' : ''}`} />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Voice Chat + Squad Room Connect Buttons */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                tapSound();
                setVoiceModalOpen(true);
              }}
              className={`squash-btn shrink-0 inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-bold uppercase tracking-wider cursor-pointer ${
                voiceState.status === 'connected'
                  ? 'bg-[#00ffcc]/15 border-[#00ffcc]/55 text-[#00ffcc] glow-border'
                  : 'bg-[#181818] hover:bg-[#222] border-white/15 text-neutral-100'
              }`}
              title="Zero-login Squad Voice Chat (Raw POV Mode)"
              aria-label="Open Squad Voice Chat"
            >
              <Headphones
                className={`w-3.5 h-3.5 ${
                  voiceState.status === 'connected' ? 'text-[#00ffcc] animate-pulse' : 'text-[#00ffcc]'
                }`}
              />
              {voiceState.status === 'connected' ? (
                <span>{1 + voiceState.peers.length}</span>
              ) : (
                <span className="hidden sm:inline">Voice</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                tapSound();
                setRoomModalOpen(true);
              }}
              className={`squash-btn shrink-0 inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl border text-xs font-bold uppercase tracking-wider cursor-pointer ${
                roomSession
                  ? 'bg-[#00ffcc]/15 border-[#00ffcc]/50 text-[#00ffcc] glow-border'
                  : 'bg-[#181818] hover:bg-[#222] border-white/15 text-neutral-100'
              }`}
              title="Connect 4–5 squad members & permanent shared history"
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
        </div>
      </header>

      {/* Permanent Shared Squad Banner + Discord-Style 1-Tap Voice Channel */}
      {roomSession && (
        <div className="bg-[#0e201b] border-b border-[#00ffcc]/25 px-3 sm:px-4 py-1.5">
          <div className="max-w-5xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
            <button
              type="button"
              onClick={() => setRoomModalOpen(true)}
              className="inline-flex items-center flex-wrap justify-center sm:justify-start gap-2 text-[11px] text-[#b4fff0] cursor-pointer hover:underline"
            >
              <span className="font-bold uppercase tracking-wider text-[#00ffcc]">
                Room {roomSession.roomCode}
              </span>
              <span>• {roomMembersCount}/5 members</span>
              <span>• {combinedRecords.length} shared saved</span>
              {roomData?.lastUpdatedBy && <span>• Last edit: {roomData.lastUpdatedBy}</span>}
            </button>

            {/* Discord-style persistent Voice Channel — join anytime with 1 tap, ZERO code needed! */}
            <div className="flex items-center justify-between sm:justify-end gap-2 rounded-xl bg-[#2b2d31] border border-white/10 px-2.5 py-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <Volume2
                  className={`w-3.5 h-3.5 shrink-0 ${
                    voiceState.status === 'connected' && voiceState.roomCode === roomSession.roomCode
                      ? 'text-[#23a55a]'
                      : 'text-[#b5bac1]'
                  }`}
                />
                <span className="text-[11px] font-bold text-[#f2f3f5] truncate">
                  voice-chat
                </span>
                {voiceState.status === 'connected' && voiceState.roomCode === roomSession.roomCode && (
                  <span className="text-[10px] font-bold text-[#23a55a] shrink-0">
                    {1 + voiceState.peers.length}/6
                  </span>
                )}
              </div>

              {voiceState.status === 'connected' && voiceState.roomCode === roomSession.roomCode ? (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setVoiceModalOpen(true)}
                    className="px-2.5 py-1 rounded-lg bg-[#5865f2] hover:bg-[#4752c4] text-[10px] font-bold text-white cursor-pointer"
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      voiceChat.leave();
                      notify('info', 'Left voice channel');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#da373c] hover:bg-[#a12828] text-[10px] font-bold text-white cursor-pointer"
                  >
                    Leave
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={voiceState.status === 'joining'}
                  onClick={async () => {
                    tapSound();
                    const ok = await voiceChat.join({
                      roomCode: roomSession.roomCode,
                      name: roomSession.memberName || activeTeam.name || 'Player',
                      audioMode: 'pov',
                      micPreset: 'clear',
                    });
                    if (ok) {
                      setVoiceModalOpen(true);
                      notify('success', 'Voice Connected', `Joined Room ${roomSession.roomCode} voice-chat`);
                    } else {
                      setVoiceModalOpen(true);
                    }
                  }}
                  className="px-3 py-1 rounded-lg bg-[#23a55a] hover:bg-[#1f934f] disabled:opacity-50 text-[10px] font-bold text-white cursor-pointer shrink-0"
                >
                  {voiceState.status === 'joining' ? 'Joining...' : 'Join Voice Chat'}
                </button>
              )}
            </div>
          </div>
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
                history={combinedRecords}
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
            <aside className="hidden lg:block space-y-4 sticky top-24">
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
                  className="squash-btn w-full py-2.5 px-3 rounded-xl bg-[#00ffcc]/12 hover:bg-[#00ffcc] border border-[#00ffcc]/35 text-[#00ffcc] hover:text-black text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" />
                  {roomSession ? `Manage Room (${roomSession.roomCode})` : 'Permanent Squad Share'}
                </button>
              </div>
            </aside>
          </div>
        )}

        {tab === 'history' && (
          <HistoryPage
            records={combinedRecords}
            loading={false}
            roomCode={roomSession?.roomCode}
            onOpenShareRoom={() => setRoomModalOpen(true)}
            onLoadRecord={handleLoadRecord}
            onUpdateRecord={handleUpdateSavedRecord}
            onDeleteRecord={handleDeleteRecord}
            onOpenProof={(url, title) => setProofView({ url, title })}
            onRequestConfirm={requestConfirm}
            onTapSound={tapSound}
            onNotify={notify}
          />
        )}

        {tab === 'stats' && (
          <StatsPage records={combinedRecords} activeTeamName={displayTeamName} />
        )}

        {tab === 'board' && <LeaderboardPage records={combinedRecords} onNotify={notify} />}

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

      {/* Mobile Bottom Navigation Bar with smooth gliding neon pill */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#0e0e0e]/98 border-t border-white/10 safe-pb"
        aria-label="Mobile navigation"
      >
        <div className="relative grid grid-cols-5 px-1.5 pt-1.5">
          {/* Gliding pill behind active mobile tab */}
          <div
            aria-hidden="true"
            className="pill-glide pointer-events-none absolute top-1.5 bottom-0 left-1.5 rounded-2xl bg-[#00ffcc]/12 border border-[#00ffcc]/30"
            style={{
              width: 'calc((100% - 12px) / 5)',
              transform: `translateX(${activeNavIndex * 100}%)`,
            }}
          />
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
                className={`relative z-10 flex flex-col items-center gap-0.5 py-1.5 rounded-2xl cursor-pointer transition-colors ${
                  active ? 'text-[#00ffcc]' : 'text-neutral-500'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'animate-icon-pop' : ''}`} />
                <span className="text-[10px] font-bold uppercase tracking-wider">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Floating Minimized Discord Voice Pill when connected in background (zero blur, 60fps) */}
      {voiceState.status === 'connected' && !voiceModalOpen && (
        <div className="fixed bottom-20 md:bottom-5 right-3 sm:right-5 z-40 flex items-center gap-2 rounded-full bg-[#232428] border border-[#23a55a]/50 shadow-lg px-2.5 py-1.5">
          <button
            type="button"
            onClick={() => setVoiceModalOpen(true)}
            className="flex items-center gap-2 cursor-pointer"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-[#23a55a]" />
            <span className="text-[11px] font-bold text-[#f2f3f5] tracking-wide">
              voice-{voiceState.roomCode}
            </span>
            <span className="text-[10px] font-bold text-[#23a55a]">
              {1 + voiceState.peers.length}/6
            </span>
          </button>
          <button
            type="button"
            onClick={() => voiceChat.toggleMute()}
            aria-label={voiceState.muted ? 'Unmute microphone' : 'Mute microphone'}
            className={`p-1.5 rounded-full cursor-pointer transition-colors ${
              voiceState.muted || voiceState.deafened
                ? 'bg-white text-[#1e1f22]'
                : 'bg-[#383a40] text-[#f2f3f5]'
            }`}
          >
            {voiceState.muted || voiceState.deafened ? (
              <MicOff className="w-3.5 h-3.5" />
            ) : (
              <Mic className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      )}

      {/* Modals & Toasts */}
      <VoiceChatModal
        open={voiceModalOpen}
        initialJoinCode={urlVoiceCode}
        defaultName={roomSession?.memberName || activeTeam.name}
        defaultRoomCode={roomSession?.roomCode}
        voiceState={voiceState}
        onNotify={notify}
        onClose={() => setVoiceModalOpen(false)}
      />
      <SquadRoomModal
        open={roomModalOpen}
        initialJoinCode={urlJoinCode}
        activeSession={roomSession}
        roomData={roomData}
        syncStatus={roomStatus}
        activeTeam={activeTeam}
        draft={draft}
        pointsConfig={settings.pointsConfig}
        existingHistory={combinedRecords}
        voiceConnected={
          voiceState.status === 'connected' &&
          Boolean(roomSession && voiceState.roomCode === roomSession.roomCode)
        }
        voiceCount={1 + voiceState.peers.length}
        voiceJoining={voiceState.status === 'joining'}
        onJoinVoice={async () => {
          if (!roomSession) return;
          tapSound();
          const ok = await voiceChat.join({
            roomCode: roomSession.roomCode,
            name: roomSession.memberName || activeTeam.name || 'Player',
            audioMode: 'pov',
            micPreset: 'clear',
          });
          setRoomModalOpen(false);
          setVoiceModalOpen(true);
          if (ok) {
            notify('success', 'Voice Connected', `Joined Room ${roomSession.roomCode} voice-chat`);
          }
        }}
        onOpenVoice={() => {
          setRoomModalOpen(false);
          setVoiceModalOpen(true);
        }}
        onLeaveVoice={() => {
          voiceChat.leave();
          notify('info', 'Left voice channel');
        }}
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
