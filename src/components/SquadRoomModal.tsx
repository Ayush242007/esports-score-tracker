import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Link2,
  Loader2,
  LogOut,
  Plus,
  Radio,
  Share2,
  Trash2,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import type { PointsConfig, SavedRecord, SessionDraft, SquadMember, SquadRoomData, TeamProfile } from '../types';
import {
  addOrUpdateRoomMember,
  createSquadRoom,
  getInviteLink,
  joinSquadRoom,
  leaveSquadRoom,
  normalizeRoomCode,
  removeRoomMember,
  type ActiveRoomSession,
  type RoomSyncStatus,
} from '../services/squadRoom';
import { SlidingTabs } from './SlidingTabs';

interface SquadRoomModalProps {
  open: boolean;
  initialJoinCode?: string;
  activeSession: ActiveRoomSession | null;
  roomData: SquadRoomData | null;
  syncStatus: RoomSyncStatus;
  activeTeam: TeamProfile;
  draft: SessionDraft;
  pointsConfig: PointsConfig;
  existingHistory: SavedRecord[];
  voiceConnected?: boolean;
  voiceCount?: number;
  voiceJoining?: boolean;
  onJoinVoice?: () => void;
  onOpenVoice?: () => void;
  onLeaveVoice?: () => void;
  onSessionChange: (session: ActiveRoomSession | null, room: SquadRoomData | null, status: RoomSyncStatus) => void;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', title: string, description?: string) => void;
  onClose: () => void;
}

export function SquadRoomModal({
  open,
  initialJoinCode = '',
  activeSession,
  roomData,
  syncStatus,
  activeTeam,
  draft,
  pointsConfig,
  existingHistory,
  voiceConnected = false,
  voiceCount = 0,
  voiceJoining = false,
  onJoinVoice,
  onOpenVoice,
  onLeaveVoice,
  onSessionChange,
  onNotify,
  onClose,
}: SquadRoomModalProps) {
  const [mode, setMode] = useState<'create' | 'join'>(initialJoinCode ? 'join' : 'create');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string>('');

  const [squadName, setSquadName] = useState(activeTeam.name || '');
  const [captainName, setCaptainName] = useState(
    activeTeam.players[0] && !/^Player \d+$/i.test(activeTeam.players[0]) ? activeTeam.players[0] : ''
  );
  const [extraMembers, setExtraMembers] = useState<string[]>(() => {
    const base = [activeTeam.players[1] || '', activeTeam.players[2] || '', activeTeam.players[3] || ''];
    if (activeTeam.substitute && !/^Sub$/i.test(activeTeam.substitute)) {
      base.push(activeTeam.substitute);
    }
    return base.map((m) => (/^Player \d+$/i.test(m) ? '' : m));
  });

  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [joinName, setJoinName] = useState('');
  const [newMemberName, setNewMemberName] = useState('');

  useEffect(() => {
    if (open) {
      setError('');
      if (initialJoinCode) {
        setMode('join');
        setJoinCode(initialJoinCode);
      }
      if (!squadName && activeTeam.name) setSquadName(activeTeam.name);
    }
  }, [open, initialJoinCode, activeTeam.name, squadName]);

  if (!open) return null;

  async function copyText(text: string, key: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onNotify('success', `${label} copied!`);
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      onNotify('info', `Copy manually: ${text}`);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await createSquadRoom({
        squadName: squadName.trim() || activeTeam.name.trim() || 'Our Squad',
        squadTag: activeTeam.tag,
        captainName: captainName.trim() || 'Captain',
        memberNames: extraMembers,
        draft,
        pointsConfig,
        initialHistory: existingHistory,
      });
      onSessionChange(res.session, res.room, res.status);
      onNotify(
        res.status === 'live' ? 'success' : 'warning',
        `Room ${res.session.roomCode} ready!`,
        res.status === 'live'
          ? 'Share this code — teammates just download the app and enter it!'
          : 'Saved on device — connect to internet to share across phones.'
      );
    } catch (err) {
      setError((err as Error)?.message || 'Could not create squad room.');
    } finally {
      setBusy(false);
    }
  }

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await joinSquadRoom(joinCode, joinName.trim() || 'Teammate');
      if (res.error || !res.room) {
        setError(res.error || 'Could not join room.');
        setBusy(false);
        return;
      }
      onSessionChange(res.session, res.room, res.status);
      onNotify('success', `Connected to ${res.room.squadName}`, `Room ${res.session.roomCode} is live!`);
    } catch (err) {
      setError((err as Error)?.message || 'Could not join squad room.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLeave() {
    if (!activeSession) return;
    await leaveSquadRoom(activeSession);
    onSessionChange(null, null, 'local-only');
    onNotify('info', 'Left squad room', 'Your scores stay saved on this device.');
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSession || !roomData) return;
    const clean = newMemberName.trim();
    if (!clean) return;
    const current = Object.values(roomData.members || {});
    if (current.length >= 5) {
      onNotify('warning', 'Squad full', 'A squad room supports up to 5 members.');
      return;
    }
    const newMem: SquadMember = {
      id: `m-${Date.now().toString(36).slice(-5)}`,
      name: clean,
      role: 'member',
      online: false,
      lastSeen: Date.now(),
    };
    await addOrUpdateRoomMember(activeSession, newMem);
    setNewMemberName('');
    onNotify('success', `${clean} added to squad`);
  }

  async function handleRemoveMember(m: SquadMember) {
    if (!activeSession) return;
    if (m.id === activeSession.memberId) return;
    await removeRoomMember(activeSession, m.id);
    onNotify('info', `${m.name} removed`);
  }

  const membersList = roomData ? Object.values(roomData.members || {}) : [];
  const onlineCount = membersList.filter((m) => m.online).length;
  const inviteLink = activeSession ? getInviteLink(activeSession.roomCode) : '';
  const whatsappUrl = activeSession
    ? `https://wa.me/?text=${encodeURIComponent(
        `Join our live Esports Score Tracker room!\nSquad: ${roomData?.squadName || 'Our Squad'}\nRoom Code: ${activeSession.roomCode}\nJust open the app → Squad Room → Join with Code!`
      )}`
    : '';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Connect Squad Room"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[92vh] glass-card neon-top-edge rounded-2xl flex flex-col overflow-hidden animate-slide-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 bg-[#141414]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[#00ffcc]/12 text-[#00ffcc]">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black uppercase tracking-wider text-white">
                {activeSession ? 'Live Squad Room' : 'Connect Whole Squad'}
              </h2>
              <p className="text-xs text-[#a3a3a3]">
                {activeSession
                  ? 'Live scores & permanent history • Works on any phone'
                  : 'Zero setup • No login • Share one 6-char code'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-neutral-400 hover:text-white cursor-pointer"
            aria-label="Close squad room modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {activeSession ? (
            <>
              {/* Live status + Room Code */}
              <div className="rounded-2xl bg-[#0e1e1a] border border-[#00ffcc]/35 p-4 text-center space-y-3">
                <div className="flex items-center justify-center gap-2 text-[11px] font-bold uppercase tracking-widest">
                  <Radio
                    className={`w-3.5 h-3.5 ${
                      syncStatus === 'live' ? 'text-[#00ffcc] live-dot' : 'text-amber-300'
                    }`}
                  />
                  <span className={syncStatus === 'live' ? 'text-[#00ffcc]' : 'text-amber-300'}>
                    {syncStatus === 'live'
                      ? `LIVE ACROSS PHONES • ${onlineCount}/${membersList.length} Active`
                      : syncStatus === 'connecting'
                      ? 'Connecting Live Sync…'
                      : syncStatus === 'offline'
                      ? 'Offline — Will Sync When Online'
                      : 'Local Mode (Check Internet)'}
                  </span>
                </div>

                <div>
                  <div className="text-[10px] uppercase tracking-widest text-neutral-400">
                    Share This Room Code
                  </div>
                  <div className="text-4xl font-black tracking-[0.28em] text-[#00ffcc] glow-text mt-1 select-all">
                    {activeSession.roomCode}
                  </div>
                  <div className="text-[11px] text-neutral-400 mt-1">
                    Teammates just open the app → <strong>Room</strong> → <strong>Join</strong> with this code!
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 justify-center">
                  <button
                    type="button"
                    onClick={() => copyText(activeSession.roomCode, 'code', 'Room code')}
                    className="squash-btn inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-black/40 hover:bg-black/60 border border-white/15 text-xs font-bold text-white cursor-pointer"
                  >
                    {copiedKey === 'code' ? <Check className="w-3.5 h-3.5 text-[#00ffcc]" /> : <Copy className="w-3.5 h-3.5 text-[#00ffcc]" />}
                    Copy Code
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText(inviteLink, 'link', 'Live link')}
                    className="squash-btn inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-black/40 hover:bg-black/60 border border-white/15 text-xs font-bold text-white cursor-pointer"
                  >
                    {copiedKey === 'link' ? <Check className="w-3.5 h-3.5 text-[#00ffcc]" /> : <Link2 className="w-3.5 h-3.5 text-[#00ffcc]" />}
                    Live Link
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        getInviteLink(activeSession.roomCode, 'history'),
                        'hist',
                        'Permanent history link'
                      )
                    }
                    className="squash-btn inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#00ffcc]/15 hover:bg-[#00ffcc]/28 border border-[#00ffcc]/45 text-xs font-bold text-[#00ffcc] cursor-pointer"
                  >
                    {copiedKey === 'hist' ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                    History Link
                  </button>
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#25D366]/20 hover:bg-[#25D366]/35 border border-[#25D366]/45 text-xs font-bold text-[#6df09f]"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>
                </div>
              </div>

              {/* Discord-Style Voice Channel (No Code Needed Once in Room!) */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                  Voice Channels
                </div>
                <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#2b2d31] border border-white/10">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                        voiceConnected ? 'bg-[#23a55a]/20 text-[#23a55a]' : 'bg-[#383a40] text-[#b5bac1]'
                      }`}
                    >
                      <Volume2 className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#f2f3f5] truncate">voice-chat</div>
                      <div className="text-[10px] text-[#949ba4]">
                        {voiceConnected
                          ? `${voiceCount}/6 connected • Tap Open to manage`
                          : 'Optional • Join anytime with 1 tap (no code)'}
                      </div>
                    </div>
                  </div>
                  {voiceConnected ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenVoice?.()}
                        className="px-2.5 py-1.5 rounded-lg bg-[#5865f2] hover:bg-[#4752c4] text-[11px] font-bold text-white cursor-pointer"
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        onClick={() => onLeaveVoice?.()}
                        className="px-2.5 py-1.5 rounded-lg bg-[#da373c] hover:bg-[#a12828] text-[11px] font-bold text-white cursor-pointer"
                      >
                        Leave
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={voiceJoining}
                      onClick={() => onJoinVoice?.()}
                      className="px-3 py-1.5 rounded-lg bg-[#23a55a] hover:bg-[#1f934f] disabled:opacity-50 text-[11px] font-bold text-white cursor-pointer shrink-0"
                    >
                      {voiceJoining ? 'Joining...' : 'Join Voice'}
                    </button>
                  )}
                </div>
              </div>

              {/* Squad Members (up to 5) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-neutral-300">
                    Squad Members ({membersList.length}/5)
                  </span>
                  {roomData?.lastUpdatedBy && (
                    <span className="text-[11px] text-neutral-400">
                      Last edit by <strong className="text-[#00ffcc]">{roomData.lastUpdatedBy}</strong>
                    </span>
                  )}
                </div>

                <div className="space-y-1.5">
                  {membersList.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#161616] border border-white/10"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            m.online ? 'bg-[#00ffcc] shadow-[0_0_8px_#00ffcc]' : 'bg-neutral-600'
                          }`}
                        />
                        <span className="text-sm font-bold text-white truncate">
                          {m.name}
                          {m.id === activeSession.memberId && (
                            <span className="text-[10px] font-normal text-neutral-400 ml-1.5">(you)</span>
                          )}
                        </span>
                        {m.role === 'captain' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400/15 text-amber-300 text-[10px] font-bold uppercase">
                            <Crown className="w-3 h-3" /> Captain
                          </span>
                        )}
                      </div>
                      {m.id !== activeSession.memberId && (
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(m)}
                          className="p-1 text-neutral-500 hover:text-red-400 cursor-pointer"
                          aria-label={`Remove ${m.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {membersList.length < 5 && (
                  <form onSubmit={handleAddMember} className="flex gap-2">
                    <input
                      type="text"
                      maxLength={24}
                      value={newMemberName}
                      onChange={(e) => setNewMemberName(e.target.value)}
                      placeholder={`Add member ${membersList.length + 1} name…`}
                      className="flex-1 px-3 py-2 bg-[#1a1a1a] border border-white/15 rounded-xl text-sm text-white"
                    />
                    <button
                      type="submit"
                      className="squash-btn px-3 py-2 rounded-xl bg-[#00ffcc]/15 hover:bg-[#00ffcc] border border-[#00ffcc]/40 text-[#00ffcc] hover:text-black text-xs font-bold uppercase inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </form>
                )}
              </div>

              <button
                type="button"
                onClick={handleLeave}
                className="squash-btn w-full py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500 border border-red-500/30 text-red-300 hover:text-white text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Leave Squad Room
              </button>
            </>
          ) : (
            <>
              <SlidingTabs<'create' | 'join'>
                variant="pill"
                value={mode}
                onChange={(next) => {
                  setMode(next);
                  setError('');
                }}
                options={[
                  { id: 'create', label: 'Create Room' },
                  { id: 'join', label: 'Join with Code' },
                ]}
              />

              {mode === 'create' ? (
                <form onSubmit={handleCreate} className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#00ffcc] mb-1">
                      Squad Name
                    </label>
                    <input
                      type="text"
                      maxLength={32}
                      required
                      value={squadName}
                      onChange={(e) => setSquadName(e.target.value)}
                      placeholder="Enter your squad name…"
                      className="w-full px-3 py-2.5 bg-[#1a1a1a] border border-white/15 rounded-xl text-sm font-bold text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-amber-300 mb-1">
                      Member 1 — Your Name (Captain)
                    </label>
                    <input
                      type="text"
                      maxLength={24}
                      required
                      value={captainName}
                      onChange={(e) => setCaptainName(e.target.value)}
                      placeholder="e.g. #YOGIT"
                      className="w-full px-3 py-2.5 bg-[#1a1a1a] border border-amber-400/35 rounded-xl text-sm text-white"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                        Teammates (Total {1 + extraMembers.length}/5)
                      </span>
                      {extraMembers.length < 4 && (
                        <button
                          type="button"
                          onClick={() => setExtraMembers((prev) => [...prev, ''])}
                          className="text-[11px] font-bold text-[#00ffcc] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" /> Add 5th Member
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {extraMembers.map((val, idx) => (
                        <div key={idx} className="flex gap-1.5">
                          <input
                            type="text"
                            maxLength={24}
                            value={val}
                            onChange={(e) =>
                              setExtraMembers((prev) =>
                                prev.map((x, i) => (i === idx ? e.target.value : x))
                              )
                            }
                            placeholder={`Member ${idx + 2} name`}
                            className="flex-1 px-3 py-2 bg-[#1a1a1a] border border-white/15 rounded-xl text-sm text-white"
                          />
                          {idx >= 3 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExtraMembers((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="px-2 text-neutral-500 hover:text-red-400 cursor-pointer"
                              aria-label="Remove member slot"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {error && (
                    <div className="rounded-lg bg-red-500/10 border border-red-500/35 px-3 py-2 text-xs text-red-300">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="squash-btn w-full py-3 rounded-xl bg-[#00ffcc] hover:bg-[#33ffd6] text-black text-sm font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Radio className="w-4 h-4" />}
                    Create Live Squad Room
                  </button>
                </form>
              ) : (
                <form onSubmit={handleJoin} className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#00ffcc] mb-1">
                      6-Character Room Code
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={joinCode}
                      onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
                      placeholder="e.g. EWPX26"
                      className="w-full px-3 py-3 bg-[#1a1a1a] border border-[#00ffcc]/40 rounded-xl text-center text-2xl font-black tracking-[0.3em] uppercase text-[#00ffcc]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-300 mb-1">
                      Your Name
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={24}
                      value={joinName}
                      onChange={(e) => setJoinName(e.target.value)}
                      placeholder="Enter your player name…"
                      className="w-full px-3 py-2.5 bg-[#1a1a1a] border border-white/15 rounded-xl text-sm text-white"
                    />
                  </div>

                  {error && (
                    <div className="rounded-lg bg-red-500/10 border border-red-500/35 px-3 py-2 text-xs text-red-300">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="squash-btn w-full py-3 rounded-xl bg-[#00ffcc] hover:bg-[#33ffd6] text-black text-sm font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />}
                    Join Live Room
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
