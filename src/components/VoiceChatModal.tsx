import { memo, useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  HeadphoneOff,
  Headphones,
  Info,
  Mic,
  MicOff,
  PhoneOff,
  Share2,
  SlidersHorizontal,
  Sparkles,
  UserPlus,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import {
  generateVoiceCode,
  getVoiceInviteLink,
  loadSavedVoiceName,
  normalizeVoiceCode,
  voiceChat,
  type VoiceAudioMode,
  type VoiceLevelSnapshot,
  type VoiceMicPreset,
  type VoicePeerView,
  type VoiceStateSnapshot,
} from '../services/voiceChat';

interface VoiceChatModalProps {
  open: boolean;
  initialJoinCode?: string;
  defaultName?: string;
  defaultRoomCode?: string;
  voiceState: VoiceStateSnapshot;
  onNotify: (type: 'success' | 'error' | 'info' | 'warning', title: string, description?: string) => void;
  onClose: () => void;
}

const AVATAR_PALETTE = [
  '#5865f2', // Discord Blurple
  '#23a55a', // Discord Green
  '#f0b232', // Discord Gold
  '#eb459e', // Discord Fuchsia
  '#00a8fc', // Discord Sky
  '#9b59b6', // Discord Violet
];

function getAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

function getInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return 'P';
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

interface TileProps {
  peerId: string;
  name: string;
  isSelf?: boolean;
  status: 'connected' | 'connecting' | 'disconnected' | 'failed';
  muted: boolean;
  deafened: boolean;
  speaking: boolean;
  level: number;
  volume?: number;
  subtitle: string;
  onVolumeChange?: (val: number) => void;
}

const VoiceTile = memo(function VoiceTile({
  peerId,
  name,
  isSelf,
  status,
  muted,
  deafened,
  speaking,
  level,
  volume = 1,
  subtitle,
  onVolumeChange,
}: TileProps) {
  const pct = Math.round(volume * 100);
  const bg = getAvatarColor(peerId + name);

  return (
    <div
      className="relative flex flex-col items-center justify-between rounded-2xl bg-[#1e1f22] px-3 py-3.5 min-h-[148px] select-none"
      style={{
        border: speaking ? '2px solid #23a55a' : '2px solid transparent',
        transition: 'border-color 120ms ease',
      }}
    >
      {/* Top-right mute/deafen/status chip */}
      {(muted || deafened) && (
        <span
          className="absolute top-2.5 right-2.5 w-6 h-6 rounded-full bg-[#111214]/90 flex items-center justify-center"
          title={deafened ? 'Deafened' : 'Muted'}
        >
          {deafened ? (
            <HeadphoneOff className="w-3.5 h-3.5 text-[#f23f43]" />
          ) : (
            <MicOff className="w-3.5 h-3.5 text-[#f23f43]" />
          )}
        </span>
      )}

      {/* Avatar circle with crisp Discord ring */}
      <div className="mt-1 mb-2.5 flex items-center justify-center">
        <div
          className="w-16 h-16 rounded-full flex items-center justify-center text-lg font-extrabold text-white"
          style={{
            backgroundColor: bg,
            boxShadow: speaking ? '0 0 0 3px #1e1f22, 0 0 0 5px #23a55a' : 'none',
            transition: 'box-shadow 120ms ease',
          }}
        >
          {getInitials(name)}
        </div>
      </div>

      {/* Name + status */}
      <div className="w-full text-center">
        <div className="text-[13px] font-bold text-[#f2f3f5] truncate">
          {name}
          {isSelf && <span className="ml-1 text-[10px] font-semibold text-[#949ba4]">(You)</span>}
        </div>
        <div
          className="text-[10px] font-semibold mt-0.5 truncate"
          style={{
            color: speaking
              ? '#23a55a'
              : status === 'failed'
              ? '#f23f43'
              : status === 'connecting'
              ? '#f0b232'
              : '#949ba4',
          }}
        >
          {subtitle}
        </div>
      </div>

      {/* Compact bottom bar: live mic meter for self, volume boost slider for friends */}
      {isSelf ? (
        <div className="w-full h-1.5 rounded-full bg-[#2b2d31] overflow-hidden mt-2.5">
          <div
            className="h-full bg-[#23a55a]"
            style={{
              width: '100%',
              transformOrigin: 'left center',
              transform: `scaleX(${muted || deafened ? 0 : Math.min(1, level)})`,
              transition: 'transform 110ms linear',
            }}
          />
        </div>
      ) : (
        <div className="w-full mt-2 flex items-center gap-1.5">
          {pct === 0 ? (
            <VolumeX className="w-3.5 h-3.5 text-[#f23f43] shrink-0" />
          ) : (
            <Volume2 className="w-3.5 h-3.5 text-[#b5bac1] shrink-0" />
          )}
          <input
            type="range"
            min={0}
            max={200}
            step={5}
            value={pct}
            onChange={(e) => onVolumeChange?.(Number(e.target.value) / 100)}
            aria-label={`Volume for ${name}`}
            className="w-full accent-[#5865f2] cursor-pointer h-1"
          />
          <span className="text-[9px] font-mono text-[#949ba4] w-7 text-right shrink-0">{pct}%</span>
        </div>
      )}
    </div>
  );
});

export function VoiceChatModal({
  open,
  initialJoinCode,
  defaultName,
  defaultRoomCode,
  voiceState,
  onNotify,
  onClose,
}: VoiceChatModalProps) {
  const [mode, setMode] = useState<'create' | 'join'>(() => (initialJoinCode ? 'join' : 'create'));
  const [nameInput, setNameInput] = useState<string>(() => loadSavedVoiceName() || defaultName || '');
  const [createCode, setCreateCode] = useState<string>(() => defaultRoomCode || generateVoiceCode());
  const [joinCode, setJoinCode] = useState<string>(() =>
    initialJoinCode ? normalizeVoiceCode(initialJoinCode) : ''
  );
  const [audioMode, setAudioMode] = useState<VoiceAudioMode>('pov');
  const [micPreset, setMicPreset] = useState<VoiceMicPreset>('clear');
  const [showSettings, setShowSettings] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Subscribe to high-frequency audio levels ONLY while modal is open & connected
  const [levels, setLevels] = useState<VoiceLevelSnapshot>({
    mySpeaking: false,
    myLevel: 0,
    peers: {},
  });

  useEffect(() => {
    if (!open || voiceState.status !== 'connected') return;
    return voiceChat.subscribeLevels(setLevels);
  }, [open, voiceState.status]);

  // Sync defaults when modal opens while idle
  useEffect(() => {
    if (!open || voiceState.status !== 'idle') return;
    if (initialJoinCode) {
      setMode('join');
      setJoinCode(normalizeVoiceCode(initialJoinCode));
    } else if (defaultRoomCode) {
      setCreateCode(normalizeVoiceCode(defaultRoomCode));
    }
    if (!nameInput.trim() && (loadSavedVoiceName() || defaultName)) {
      setNameInput(loadSavedVoiceName() || defaultName || '');
    }
  }, [open, initialJoinCode, defaultRoomCode, defaultName, voiceState.status, nameInput]);

  // Spacebar Push-to-Talk on desktop
  useEffect(() => {
    if (!voiceState.pttEnabled || voiceState.status !== 'connected') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      e.preventDefault();
      voiceChat.setPttPressed(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      voiceChat.setPttPressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [voiceState.pttEnabled, voiceState.status]);

  if (!open) return null;

  const isConnected = voiceState.status === 'connected';
  const isJoining = voiceState.status === 'joining';
  const selectedCode = normalizeVoiceCode(mode === 'join' ? joinCode : createCode);
  const activeCode = isConnected ? voiceState.roomCode : selectedCode;
  const totalCount = 1 + voiceState.peers.length;
  const myMuted = voiceState.muted || voiceState.deafened;

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    const targetCode = normalizeVoiceCode(mode === 'join' ? joinCode : createCode);
    if (targetCode.length < 4) {
      onNotify('warning', 'Enter room code', 'Type or paste the 4–6 character voice code first.');
      return;
    }
    const ok = await voiceChat.join({
      roomCode: targetCode,
      name: nameInput.trim() || 'Player',
      audioMode,
      micPreset,
    });
    if (ok) {
      onNotify(
        'success',
        `Voice Connected • ${targetCode}`,
        audioMode === 'pov'
          ? 'Raw POV Media Mode active'
          : 'Standard Call Mode active'
      );
    }
  }

  async function handlePasteCode() {
    try {
      const text = await navigator.clipboard.readText();
      const cleaned = normalizeVoiceCode(text);
      if (cleaned.length >= 4) {
        setJoinCode(cleaned);
        onNotify('success', 'Code pasted', cleaned);
      } else {
        onNotify('warning', 'No room code found', 'Copy the 6-character code and tap Paste again.');
      }
    } catch {
      onNotify('info', 'Paste manually', 'Long-press the code box to paste your friend’s code.');
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopiedCode(true);
      onNotify('success', 'Voice code copied', activeCode);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      onNotify('info', 'Voice room code', activeCode);
    }
  }

  async function copyInvite() {
    const link = getVoiceInviteLink(activeCode);
    try {
      await navigator.clipboard.writeText(link);
      setCopiedLink(true);
      onNotify('success', 'Invite link copied', 'Share with squad — no login needed');
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      onNotify('info', 'Share link', link);
    }
  }

  async function shareInvite() {
    const link = getVoiceInviteLink(activeCode);
    const text = `Join my Squad Voice Channel (${activeCode}) — No Login, Raw POV Mode`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: `Voice ${activeCode}`, text, url: link });
        return;
      } catch {
        // cancelled
      }
    }
    await copyInvite();
  }

  function handleLeave() {
    voiceChat.leave();
    onNotify('info', 'Disconnected from voice');
  }

  function peerSubtitle(peer: VoicePeerView, speaking: boolean): string {
    if (peer.deafened) return 'Deafened';
    if (peer.muted) return 'Muted';
    if (peer.status === 'failed') return 'NAT blocked — retry';
    if (peer.status === 'connecting') return 'Connecting...';
    return speaking ? 'Speaking' : 'Connected';
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="voice-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Discord Dark Shell — zero backdrop-blur for silky 60fps on every Android & iPhone */}
      <div
        data-discord-voice="true"
        className="w-full sm:max-w-[460px] max-h-[90vh] flex flex-col rounded-t-[26px] sm:rounded-[20px] bg-[#313338] border border-white/10 shadow-2xl overflow-hidden text-[#f2f3f5]"
      >
        {/* Discord-style Channel Top Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 bg-[#2b2d31] border-b border-[#1e1f22] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[#383a40] flex items-center justify-center shrink-0">
              {isConnected ? (
                <Volume2 className="w-4.5 h-4.5 text-[#23a55a]" />
              ) : (
                <Headphones className="w-4.5 h-4.5 text-[#b5bac1]" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 id="voice-modal-title" className="text-[15px] font-bold text-[#f2f3f5] truncate">
                  {isConnected ? `voice-${voiceState.roomCode}` : 'Squad Voice'}
                </h2>
                {isConnected ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#23a55a]/20 text-[10px] font-bold text-[#23a55a]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#23a55a]" />
                    {totalCount}/6
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-[#383a40] text-[10px] font-semibold text-[#b5bac1]">
                    No Login
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#949ba4] truncate">
                {isConnected
                  ? voiceState.audioMode === 'pov'
                    ? 'Raw POV Audio • Web Audio boost'
                    : 'Standard Call Audio'
                  : 'Create or join a voice channel instantly'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isConnected && (
              <button
                type="button"
                onClick={() => void shareInvite()}
                aria-label="Invite friends"
                title="Invite friends"
                className="w-8 h-8 rounded-full bg-[#383a40] hover:bg-[#4e5058] flex items-center justify-center text-[#f2f3f5] cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={isConnected ? 'Minimize voice channel' : 'Close voice modal'}
              title={isConnected ? 'Keep talking while tracking scores' : 'Close'}
              className="w-8 h-8 rounded-full bg-[#383a40] hover:bg-[#4e5058] flex items-center justify-center text-[#b5bac1] hover:text-white cursor-pointer"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Main Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5 bg-[#313338]">
          {!isConnected ? (
            <form onSubmit={handleJoin} className="space-y-3.5">
              {voiceState.error && (
                <div className="rounded-xl bg-[#f23f43]/15 border border-[#f23f43]/40 px-3.5 py-2.5 text-[12px] text-[#ffb4b6]">
                  {voiceState.error}
                </div>
              )}

              {/* Smooth Discord Segmented Switch: Create Room | Join with Code */}
              <div className="relative grid grid-cols-2 p-1 rounded-xl bg-[#1e1f22]">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 bottom-1 left-1 rounded-lg bg-[#404249]"
                  style={{
                    width: 'calc(50% - 4px)',
                    transform: mode === 'join' ? 'translateX(100%)' : 'translateX(0%)',
                    transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setMode('create')}
                  className={`relative z-10 py-2 rounded-lg text-[12px] font-bold cursor-pointer transition-colors ${
                    mode === 'create' ? 'text-white' : 'text-[#949ba4] hover:text-[#dbdee1]'
                  }`}
                >
                  Create Room
                </button>
                <button
                  type="button"
                  onClick={() => setMode('join')}
                  className={`relative z-10 py-2 rounded-lg text-[12px] font-bold cursor-pointer transition-colors ${
                    mode === 'join' ? 'text-white' : 'text-[#949ba4] hover:text-[#dbdee1]'
                  }`}
                >
                  Join with Code
                </button>
              </div>

              {/* Profile / Display Name Card */}
              <div className="rounded-2xl bg-[#2b2d31] p-3.5 flex items-center gap-3">
                <div
                  className="w-11 h-11 rounded-full flex items-center justify-center text-sm font-extrabold text-white shrink-0"
                  style={{ backgroundColor: getAvatarColor(nameInput || 'Player') }}
                >
                  {getInitials(nameInput || 'P')}
                </div>
                <div className="flex-1 min-w-0">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#949ba4] mb-1">
                    Display Name / IGN
                  </label>
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="Your name (e.g. Ayush)"
                    maxLength={28}
                    className="w-full px-3 py-2 rounded-lg bg-[#1e1f22] text-[14px] text-[#f2f3f5] placeholder-[#6d6f78] outline-none focus:ring-2 focus:ring-[#5865f2]"
                  />
                </div>
              </div>

              {/* Code Card */}
              <div className="rounded-2xl bg-[#2b2d31] p-3.5 space-y-2">
                {mode === 'create' ? (
                  <>
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] font-bold uppercase tracking-wider text-[#949ba4]">
                        Channel Code
                      </label>
                      <button
                        type="button"
                        onClick={() => setCreateCode(generateVoiceCode())}
                        className="text-[11px] font-bold text-[#949cf7] hover:underline cursor-pointer"
                      >
                        ↻ New Code
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={createCode}
                        onChange={(e) => setCreateCode(normalizeVoiceCode(e.target.value))}
                        placeholder="ABC123"
                        maxLength={6}
                        className="flex-1 px-3 py-2.5 rounded-lg bg-[#1e1f22] text-white font-mono text-lg font-bold tracking-[0.26em] text-center uppercase outline-none focus:ring-2 focus:ring-[#5865f2]"
                      />
                      <button
                        type="button"
                        onClick={() => void copyCode()}
                        className="px-3.5 py-2.5 rounded-lg bg-[#404249] hover:bg-[#4e5058] text-xs font-bold text-white cursor-pointer shrink-0"
                      >
                        {copiedCode ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <p className="text-[11px] text-[#949ba4]">
                      Share this code — friends open <strong className="text-[#dbdee1]">Join with Code</strong> to talk.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] font-bold uppercase tracking-wider text-[#949ba4]">
                        Enter Friend&apos;s Code
                      </label>
                      {defaultRoomCode && (
                        <button
                          type="button"
                          onClick={() => setJoinCode(normalizeVoiceCode(defaultRoomCode))}
                          className="text-[11px] font-bold text-[#949cf7] hover:underline cursor-pointer"
                        >
                          Use {normalizeVoiceCode(defaultRoomCode)}
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={joinCode}
                        onChange={(e) => setJoinCode(normalizeVoiceCode(e.target.value))}
                        placeholder="ENTER CODE"
                        maxLength={6}
                        autoFocus
                        className="flex-1 px-3 py-2.5 rounded-lg bg-[#1e1f22] text-white font-mono text-lg font-bold tracking-[0.26em] text-center uppercase outline-none ring-1 ring-[#5865f2]/60 focus:ring-2 focus:ring-[#5865f2]"
                      />
                      <button
                        type="button"
                        onClick={() => void handlePasteCode()}
                        className="px-3.5 py-2.5 rounded-lg bg-[#5865f2] hover:bg-[#4752c4] text-xs font-bold text-white cursor-pointer shrink-0"
                      >
                        Paste
                      </button>
                    </div>
                    <p className="text-[11px] text-[#949ba4]">
                      Paste the 6-character code from your friend — connects in 1–2s.
                    </p>
                  </>
                )}
              </div>

              {/* Audio Mode selector */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAudioMode('pov')}
                  className={`text-left p-3 rounded-xl border cursor-pointer transition-colors ${
                    audioMode === 'pov'
                      ? 'bg-[#5865f2]/18 border-[#5865f2]'
                      : 'bg-[#2b2d31] border-transparent hover:bg-[#383a40]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 mb-1">
                    <Sparkles className={`w-3.5 h-3.5 ${audioMode === 'pov' ? 'text-[#949cf7]' : 'text-[#949ba4]'}`} />
                    <span className="text-[12px] font-bold text-white">Raw POV Mode</span>
                  </div>
                  <p className="text-[10px] text-[#b5bac1] leading-snug">
                    Media routing + 200% boost for screen recording
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setAudioMode('standard')}
                  className={`text-left p-3 rounded-xl border cursor-pointer transition-colors ${
                    audioMode === 'standard'
                      ? 'bg-[#5865f2]/18 border-[#5865f2]'
                      : 'bg-[#2b2d31] border-transparent hover:bg-[#383a40]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 mb-1">
                    <Headphones
                      className={`w-3.5 h-3.5 ${
                        audioMode === 'standard' ? 'text-[#949cf7]' : 'text-[#949ba4]'
                      }`}
                    />
                    <span className="text-[12px] font-bold text-white">Standard Call</span>
                  </div>
                  <p className="text-[10px] text-[#b5bac1] leading-snug">
                    Best for Bluetooth earpiece &amp; low battery
                  </p>
                </button>
              </div>

              {/* Compact Mic Preset Row */}
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#2b2d31] px-3.5 py-2.5">
                <div className="min-w-0">
                  <div className="text-[12px] font-bold text-[#f2f3f5]">Mic Preset</div>
                  <div className="text-[10px] text-[#949ba4] truncate">
                    {micPreset === 'clear' ? 'Echo cancel + noise filter ON' : 'Raw mic (use headphones)'}
                  </div>
                </div>
                <div className="flex p-0.5 rounded-lg bg-[#1e1f22] shrink-0">
                  {(['clear', 'raw'] as VoiceMicPreset[]).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setMicPreset(preset)}
                      className={`px-2.5 py-1 rounded-md text-[10px] font-bold uppercase cursor-pointer transition-colors ${
                        micPreset === preset ? 'bg-[#5865f2] text-white' : 'text-[#949ba4]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {/* Primary Discord Blurple Join Button */}
              <button
                type="submit"
                disabled={isJoining || selectedCode.length < 4}
                className="w-full py-3.5 rounded-xl bg-[#23a55a] hover:bg-[#1f934f] active:scale-[0.98] disabled:opacity-45 text-white text-[14px] font-bold cursor-pointer transition-colors"
              >
                {isJoining
                  ? 'Joining Voice...'
                  : mode === 'join'
                  ? selectedCode.length >= 4
                    ? `Join Voice • ${selectedCode}`
                    : 'Enter Code to Join'
                  : 'Join Voice'}
              </button>

              <div className="rounded-xl bg-[#2b2d31] px-3 py-2.5 flex gap-2">
                <Info className="w-3.5 h-3.5 text-[#f0b232] shrink-0 mt-0.5" />
                <p className="text-[10px] text-[#b5bac1] leading-relaxed">
                  Wear <strong className="text-white">headphones</strong> and record with{' '}
                  <strong className="text-white">Internal Audio + Mic</strong> for clean squad voice + game sound.
                </p>
              </div>
            </form>
          ) : (
            <>
              {/* Compact Discord Invite Strip */}
              <div className="rounded-xl bg-[#2b2d31] p-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0 pl-1">
                  <div className="text-[9px] font-bold uppercase tracking-wider text-[#949ba4]">
                    Room Code
                  </div>
                  <div className="font-mono text-[15px] font-extrabold text-white tracking-[0.2em]">
                    {voiceState.roomCode}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void copyCode()}
                    className="p-2 rounded-lg bg-[#383a40] hover:bg-[#4e5058] text-white cursor-pointer"
                    title="Copy code"
                  >
                    {copiedCode ? <Check className="w-4 h-4 text-[#23a55a]" /> : <Copy className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyInvite()}
                    className="px-2.5 py-2 rounded-lg bg-[#383a40] hover:bg-[#4e5058] text-[11px] font-bold text-white cursor-pointer"
                  >
                    {copiedLink ? 'Copied' : 'Link'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void shareInvite()}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-[#5865f2] hover:bg-[#4752c4] text-[11px] font-bold text-white cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    Invite
                  </button>
                </div>
              </div>

              {/* Discord 2-column Voice Stage Grid */}
              <div className="grid grid-cols-2 gap-2.5">
                <VoiceTile
                  peerId={voiceState.myPeerId || voiceState.myName}
                  name={voiceState.myName}
                  isSelf
                  status="connected"
                  muted={myMuted}
                  deafened={voiceState.deafened}
                  speaking={levels.mySpeaking}
                  level={levels.myLevel}
                  subtitle={
                    voiceState.deafened
                      ? 'Deafened'
                      : voiceState.muted
                      ? 'Muted'
                      : voiceState.pttEnabled
                      ? voiceState.pttActive
                        ? 'Talking (PTT)'
                        : 'Hold PTT'
                      : levels.mySpeaking
                      ? 'Speaking'
                      : 'Ready'
                  }
                />

                {voiceState.peers.map((peer) => {
                  const pl = levels.peers[peer.peerId];
                  const speaking = Boolean(pl?.speaking && !peer.muted && !voiceState.deafened);
                  return (
                    <VoiceTile
                      key={peer.peerId}
                      peerId={peer.peerId}
                      name={peer.name}
                      status={peer.status}
                      muted={peer.muted}
                      deafened={peer.deafened}
                      speaking={speaking}
                      level={pl?.level || 0}
                      volume={peer.volume}
                      subtitle={peerSubtitle(peer, speaking)}
                      onVolumeChange={(val) => voiceChat.setPeerVolume(peer.peerId, val)}
                    />
                  );
                })}

                {voiceState.peers.length === 0 && (
                  <button
                    type="button"
                    onClick={() => void shareInvite()}
                    className="rounded-2xl bg-[#2b2d31] hover:bg-[#383a40] border border-dashed border-white/15 px-3 py-4 min-h-[148px] flex flex-col items-center justify-center text-center cursor-pointer transition-colors"
                  >
                    <div className="w-12 h-12 rounded-full bg-[#383a40] flex items-center justify-center mb-2">
                      <UserPlus className="w-5 h-5 text-[#23a55a]" />
                    </div>
                    <div className="text-[12px] font-bold text-[#f2f3f5]">Invite Squad</div>
                    <div className="text-[10px] text-[#949ba4] mt-0.5">
                      Share code {voiceState.roomCode}
                    </div>
                  </button>
                )}
              </div>

              {/* Push-to-Talk hold bar */}
              {voiceState.pttEnabled && (
                <button
                  type="button"
                  onPointerDown={() => voiceChat.setPttPressed(true)}
                  onPointerUp={() => voiceChat.setPttPressed(false)}
                  onPointerLeave={() => voiceChat.setPttPressed(false)}
                  onPointerCancel={() => voiceChat.setPttPressed(false)}
                  className={`w-full py-3.5 rounded-xl font-bold text-[13px] select-none touch-none cursor-pointer transition-colors ${
                    voiceState.pttActive
                      ? 'bg-[#23a55a] text-white'
                      : 'bg-[#2b2d31] border border-[#23a55a]/50 text-[#23a55a]'
                  }`}
                >
                  {voiceState.pttActive ? 'Transmitting...' : 'Hold to Talk (or Space)'}
                </button>
              )}

              {/* Switch room shortcut */}
              <button
                type="button"
                onClick={() => {
                  voiceChat.leave();
                  setMode('join');
                  setJoinCode('');
                }}
                className="w-full py-2 rounded-xl bg-[#2b2d31] hover:bg-[#383a40] text-[11px] font-semibold text-[#b5bac1] cursor-pointer transition-colors"
              >
                Have a friend&apos;s code? Leave &amp; Enter Code
              </button>

              {/* Collapsible Audio Settings */}
              {showSettings && (
                <div className="rounded-xl bg-[#2b2d31] p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[12px] font-bold text-white">Audio Mode</div>
                      <div className="text-[10px] text-[#949ba4]">
                        {voiceState.audioMode === 'pov'
                          ? 'Raw POV Media Audio + 200% boost'
                          : 'Standard WebRTC Call'}
                      </div>
                    </div>
                    <div className="flex p-0.5 rounded-lg bg-[#1e1f22]">
                      {(['pov', 'standard'] as VoiceAudioMode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => void voiceChat.setAudioMode(m)}
                          className={`px-2.5 py-1 rounded-md text-[10px] font-bold uppercase cursor-pointer ${
                            voiceState.audioMode === m ? 'bg-[#5865f2] text-white' : 'text-[#949ba4]'
                          }`}
                        >
                          {m === 'pov' ? 'POV' : 'Call'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[12px] font-bold text-white">Mic Processing</div>
                      <div className="text-[10px] text-[#949ba4]">
                        {voiceState.micPreset === 'clear'
                          ? 'Echo cancel + noise filter'
                          : 'Raw unprocessed mic'}
                      </div>
                    </div>
                    <div className="flex p-0.5 rounded-lg bg-[#1e1f22]">
                      {(['clear', 'raw'] as VoiceMicPreset[]).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => void voiceChat.setMicPreset(preset)}
                          className={`px-2.5 py-1 rounded-md text-[10px] font-bold uppercase cursor-pointer ${
                            voiceState.micPreset === preset ? 'bg-[#5865f2] text-white' : 'text-[#949ba4]'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[12px] font-bold text-white">Push-to-Talk</div>
                      <div className="text-[10px] text-[#949ba4]">Hold button / Spacebar to speak</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => voiceChat.setPttEnabled(!voiceState.pttEnabled)}
                      className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase cursor-pointer ${
                        voiceState.pttEnabled
                          ? 'bg-[#23a55a] text-white'
                          : 'bg-[#1e1f22] text-[#949ba4]'
                      }`}
                    >
                      {voiceState.pttEnabled ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Authentic Discord Bottom Voice Dock (#232428) */}
        {isConnected && (
          <div className="px-4 py-3 bg-[#232428] border-t border-[#1e1f22] shrink-0 space-y-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <div className="flex items-center gap-1.5 text-[#23a55a] font-bold">
                <Wifi className="w-3.5 h-3.5" />
                <span>Voice Connected</span>
              </div>
              <span className="font-mono text-[#949ba4]">
                voice-{voiceState.roomCode} • {voiceState.audioMode === 'pov' ? 'POV' : 'CALL'}
              </span>
            </div>

            <div className="grid grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => voiceChat.toggleMute()}
                aria-label={myMuted ? 'Unmute' : 'Mute'}
                className={`h-12 rounded-2xl flex items-center justify-center cursor-pointer transition-colors ${
                  myMuted
                    ? 'bg-white text-[#1e1f22]'
                    : 'bg-[#383a40] hover:bg-[#4e5058] text-[#f2f3f5]'
                }`}
              >
                {myMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>

              <button
                type="button"
                onClick={() => voiceChat.toggleDeafen()}
                aria-label={voiceState.deafened ? 'Undeafen' : 'Deafen'}
                className={`h-12 rounded-2xl flex items-center justify-center cursor-pointer transition-colors ${
                  voiceState.deafened
                    ? 'bg-white text-[#1e1f22]'
                    : 'bg-[#383a40] hover:bg-[#4e5058] text-[#f2f3f5]'
                }`}
              >
                {voiceState.deafened ? (
                  <HeadphoneOff className="w-5 h-5" />
                ) : (
                  <Headphones className="w-5 h-5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowSettings((s) => !s)}
                aria-label="Audio settings"
                className={`h-12 rounded-2xl flex items-center justify-center cursor-pointer transition-colors ${
                  showSettings
                    ? 'bg-[#5865f2] text-white'
                    : 'bg-[#383a40] hover:bg-[#4e5058] text-[#f2f3f5]'
                }`}
              >
                <SlidersHorizontal className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={handleLeave}
                aria-label="Disconnect"
                className="h-12 rounded-2xl bg-[#da373c] hover:bg-[#a12828] text-white flex items-center justify-center cursor-pointer transition-colors"
              >
                <PhoneOff className="w-5 h-5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
