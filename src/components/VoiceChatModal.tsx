import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  HeadphoneOff,
  Headphones,
  Info,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  generateVoiceCode,
  getVoiceInviteLink,
  loadSavedVoiceName,
  normalizeVoiceCode,
  voiceChat,
  type VoiceAudioMode,
  type VoiceMicPreset,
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

function getInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return 'P';
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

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
  const [createCode, setCreateCode] = useState<string>(
    () => defaultRoomCode || generateVoiceCode()
  );
  const [joinCode, setJoinCode] = useState<string>(() =>
    initialJoinCode ? normalizeVoiceCode(initialJoinCode) : ''
  );
  const [audioMode, setAudioMode] = useState<VoiceAudioMode>('pov');
  const [micPreset, setMicPreset] = useState<VoiceMicPreset>('clear');
  const [showSettings, setShowSettings] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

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

  // Spacebar Push-to-Talk support on desktop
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
        `Voice Room ${targetCode} joined`,
        audioMode === 'pov'
          ? 'Raw POV Media Mode active — share the code with your squad!'
          : 'Standard Call Mode active — share the code with your squad!'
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
      onNotify('success', 'Voice invite link copied', 'Send to your friends — no login needed');
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      onNotify('info', 'Share link', link);
    }
  }

  async function shareInvite() {
    const link = getVoiceInviteLink(activeCode);
    const text = `Join my Squad Voice Chat (No login, Raw POV mode) — Room ${activeCode}`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: `Voice Room ${activeCode}`, text, url: link });
        return;
      } catch {
        // user cancelled or unavailable
      }
    }
    await copyInvite();
  }

  function handleLeave() {
    voiceChat.leave();
    onNotify('info', 'Left voice room');
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-md p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="voice-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg max-h-[90vh] flex flex-col rounded-t-[28px] sm:rounded-[26px] glass-card neon-top-edge border border-white/12 overflow-hidden animate-pop-in">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 border ${
                isConnected
                  ? 'bg-[#00ffcc]/15 border-[#00ffcc]/45 text-[#00ffcc]'
                  : 'bg-white/8 border-white/15 text-neutral-200'
              }`}
            >
              <Headphones className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 id="voice-modal-title" className="text-[15px] font-bold text-white truncate">
                  {isConnected ? `Voice • ${voiceState.roomCode}` : 'Squad Voice Chat'}
                </h2>
                {isConnected ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#00ffcc]/15 border border-[#00ffcc]/35 text-[9px] font-bold text-[#00ffcc] uppercase tracking-wider">
                    <Radio className="w-2.5 h-2.5 live-dot" />
                    {totalCount}/6
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-white/8 border border-white/12 text-[9px] font-bold text-neutral-300 uppercase tracking-wider">
                    No Login
                  </span>
                )}
              </div>
              <p className="text-[11px] text-neutral-400 truncate">
                {isConnected
                  ? voiceState.audioMode === 'pov'
                    ? 'Raw POV Media Audio • Web Audio routing'
                    : 'Standard Call Audio • Direct WebRTC'
                  : 'Discord-style voice with Raw POV recording mode'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isConnected ? 'Minimize voice chat' : 'Close voice chat'}
            title={isConnected ? 'Keep call active in background' : 'Close'}
            className="p-2 rounded-full bg-white/8 hover:bg-white/15 text-neutral-300 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {!isConnected ? (
            <form onSubmit={handleJoin} className="space-y-4">
              {voiceState.error && (
                <div className="rounded-2xl bg-red-500/12 border border-red-400/35 px-3.5 py-2.5 text-[12px] text-red-200">
                  {voiceState.error}
                </div>
              )}

              {/* Clear 2-tab switch: Create Room vs Join with Code */}
              <div className="relative grid grid-cols-2 p-1 rounded-2xl bg-[#0d0d0d] border border-white/10">
                <div
                  aria-hidden="true"
                  className="pill-glide pointer-events-none absolute top-1 bottom-1 left-1 rounded-xl bg-[#00ffcc]/15 border border-[#00ffcc]/45"
                  style={{
                    width: 'calc(50% - 4px)',
                    transform: mode === 'join' ? 'translateX(100%)' : 'translateX(0%)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setMode('create')}
                  className={`relative z-10 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider cursor-pointer transition-colors ${
                    mode === 'create' ? 'text-[#00ffcc]' : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  Create Room
                </button>
                <button
                  type="button"
                  onClick={() => setMode('join')}
                  className={`relative z-10 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider cursor-pointer transition-colors ${
                    mode === 'join' ? 'text-[#00ffcc]' : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  Join with Code
                </button>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-400 mb-1.5">
                  Your Name / IGN
                </label>
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Enter your name"
                  maxLength={28}
                  className="w-full px-3.5 py-3 rounded-xl bg-[#0d0d0d] border border-white/12 text-white text-sm outline-none focus:border-[#00ffcc]/60"
                />
              </div>

              {mode === 'create' ? (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                      Your New Voice Room Code
                    </label>
                    <button
                      type="button"
                      onClick={() => setCreateCode(generateVoiceCode())}
                      className="text-[11px] font-bold text-[#00ffcc] hover:underline cursor-pointer"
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
                      className="flex-1 px-3.5 py-3 rounded-xl bg-[#0d0d0d] border border-white/12 text-white font-mono text-lg tracking-[0.28em] text-center uppercase outline-none focus:border-[#00ffcc]/60"
                    />
                    <button
                      type="button"
                      onClick={() => void copyCode()}
                      className="px-3.5 py-3 rounded-xl bg-white/8 hover:bg-white/15 border border-white/12 text-xs font-bold text-white cursor-pointer shrink-0"
                      title="Copy code to send to friends"
                    >
                      {copiedCode ? 'Copied!' : 'Copy'}
                    </button>
                  </div>
                  <p className="text-[11px] text-neutral-500 mt-1.5">
                    Send this code to your friends. On their phone, tap <strong className="text-neutral-300">Join with Code</strong> and paste it.
                  </p>
                </div>
              ) : (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                      Enter Friend&apos;s Voice Code
                    </label>
                    {defaultRoomCode && (
                      <button
                        type="button"
                        onClick={() => setJoinCode(normalizeVoiceCode(defaultRoomCode))}
                        className="text-[11px] font-bold text-[#00ffcc] hover:underline cursor-pointer"
                      >
                        Use Room {normalizeVoiceCode(defaultRoomCode)}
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
                      className="flex-1 px-3.5 py-3 rounded-xl bg-[#0d0d0d] border border-[#00ffcc]/40 text-white font-mono text-lg tracking-[0.26em] text-center uppercase outline-none focus:border-[#00ffcc]"
                    />
                    <button
                      type="button"
                      onClick={() => void handlePasteCode()}
                      className="px-3.5 py-3 rounded-xl bg-[#00ffcc]/15 hover:bg-[#00ffcc]/25 border border-[#00ffcc]/40 text-xs font-extrabold text-[#00ffcc] cursor-pointer shrink-0"
                    >
                      Paste
                    </button>
                  </div>
                  <p className="text-[11px] text-neutral-500 mt-1.5">
                    Type or paste the 6-character code your friend shared — no login needed.
                  </p>
                </div>
              )}

              {/* Audio Mode selector */}
              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                  Audio Output Mode
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAudioMode('pov')}
                    className={`text-left p-3 rounded-2xl border cursor-pointer transition-all ${
                      audioMode === 'pov'
                        ? 'bg-[#00ffcc]/12 border-[#00ffcc]/55 shadow-[0_0_20px_rgba(0,255,204,0.12)]'
                        : 'bg-[#121212] border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <Sparkles
                        className={`w-4 h-4 ${audioMode === 'pov' ? 'text-[#00ffcc]' : 'text-neutral-400'}`}
                      />
                      <span className="text-[13px] font-bold text-white">Raw POV Mode</span>
                    </div>
                    <p className="text-[11px] text-neutral-400 leading-snug">
                      Media-stream routing + 200% voice boost so teammate voice records with game sound.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAudioMode('standard')}
                    className={`text-left p-3 rounded-2xl border cursor-pointer transition-all ${
                      audioMode === 'standard'
                        ? 'bg-[#00ffcc]/12 border-[#00ffcc]/55'
                        : 'bg-[#121212] border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <Headphones
                        className={`w-4 h-4 ${
                          audioMode === 'standard' ? 'text-[#00ffcc]' : 'text-neutral-400'
                        }`}
                      />
                      <span className="text-[13px] font-bold text-white">Standard Call</span>
                    </div>
                    <p className="text-[11px] text-neutral-400 leading-snug">
                      Classic WebRTC call output — best for Bluetooth earpiece or low-latency chat.
                    </p>
                  </button>
                </div>
              </div>

              {/* Mic Preset */}
              <div className="flex items-center justify-between gap-2 rounded-2xl bg-white/4 border border-white/10 p-3">
                <div>
                  <div className="text-[12px] font-bold text-white">Mic Processing</div>
                  <div className="text-[10px] text-neutral-400">
                    {micPreset === 'clear'
                      ? 'Echo Cancel & Noise Suppress ON (best without headset)'
                      : 'Raw studio mic ON (best with headphones)'}
                  </div>
                </div>
                <div className="flex p-0.5 rounded-xl bg-black/40 border border-white/10 shrink-0">
                  {(['clear', 'raw'] as VoiceMicPreset[]).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setMicPreset(preset)}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase cursor-pointer ${
                        micPreset === preset ? 'bg-[#00ffcc]/20 text-[#00ffcc]' : 'text-neutral-400'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={isJoining || selectedCode.length < 4}
                className="squash-btn w-full py-3.5 rounded-2xl bg-[#00ffcc] hover:bg-[#33ffd6] disabled:opacity-50 text-black text-sm font-extrabold uppercase tracking-wider cursor-pointer"
              >
                {isJoining
                  ? 'Connecting Mic...'
                  : mode === 'join'
                  ? selectedCode.length >= 4
                    ? `Join Voice • ${selectedCode}`
                    : 'Enter Code to Join'
                  : 'Create & Join Voice'}
              </button>

              <div className="rounded-2xl bg-amber-500/8 border border-amber-400/20 p-3 flex gap-2.5">
                <Info className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                <p className="text-[11px] text-amber-100/80 leading-relaxed">
                  <strong>Raw POV Tip:</strong> Use <strong>headphones</strong> and turn on your
                  recorder&apos;s <strong>Internal Audio + Mic</strong>. This records your squad&apos;s
                  voice cleanly with game audio. Note: Opponent voice only appears if your game&apos;s
                  own &ldquo;All Chat&rdquo; plays internally; on iPhone Safari, switching apps may pause
                  browser mic audio.
                </p>
              </div>
            </form>
          ) : (
            <>
              {/* Invite / Share Bar */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#0d1f1b] border border-[#00ffcc]/25 px-3 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wider text-[#00ffcc]/80 font-bold">
                      Share Code (Friends tap Join with Code)
                    </div>
                    <div className="font-mono text-base font-extrabold text-white tracking-[0.22em]">
                      {voiceState.roomCode}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void copyCode()}
                      className="p-2 rounded-xl bg-white/8 hover:bg-white/15 border border-white/12 text-white cursor-pointer"
                      title="Copy code"
                    >
                      {copiedCode ? <Check className="w-4 h-4 text-[#00ffcc]" /> : <Copy className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyInvite()}
                      className="px-2.5 py-2 rounded-xl bg-white/8 hover:bg-white/15 border border-white/12 text-[11px] font-bold text-white cursor-pointer"
                    >
                      {copiedLink ? 'Copied!' : 'Link'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void shareInvite()}
                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-[#00ffcc] hover:bg-[#33ffd6] text-black text-[11px] font-extrabold cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    voiceChat.leave();
                    setMode('join');
                    setJoinCode('');
                  }}
                  className="w-full py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold text-neutral-300 cursor-pointer"
                >
                  Have a friend&apos;s code? Leave &amp; Enter Code
                </button>
              </div>

              {/* Participant Tiles (Discord-style grid) */}
              <div className="grid grid-cols-2 gap-2.5">
                {/* Your own tile */}
                <div
                  className={`rounded-2xl p-3 border transition-all bg-[#141414] ${
                    voiceState.mySpeaking
                      ? 'border-[#00ffcc] shadow-[0_0_20px_rgba(0,255,204,0.28)]'
                      : 'border-white/10'
                  }`}
                >
                  <div className="flex flex-col items-center text-center">
                    <div
                      className={`relative w-14 h-14 rounded-full flex items-center justify-center text-lg font-extrabold border-2 transition-all mb-2 ${
                        voiceState.mySpeaking
                          ? 'bg-[#00ffcc]/20 border-[#00ffcc] text-[#00ffcc] scale-105'
                          : 'bg-white/8 border-white/15 text-white'
                      }`}
                    >
                      {getInitials(voiceState.myName)}
                      {(voiceState.muted || voiceState.deafened) && (
                        <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-red-500 border-2 border-[#141414] flex items-center justify-center">
                          {voiceState.deafened ? (
                            <HeadphoneOff className="w-3 h-3 text-white" />
                          ) : (
                            <MicOff className="w-3 h-3 text-white" />
                          )}
                        </span>
                      )}
                    </div>
                    <div className="text-[13px] font-bold text-white truncate max-w-full">
                      {voiceState.myName} <span className="text-[10px] text-[#00ffcc]">(You)</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden mt-2">
                      <div
                        className="h-full bg-[#00ffcc] transition-all duration-75"
                        style={{ width: `${Math.min(100, Math.round(voiceState.myLevel * 100))}%` }}
                      />
                    </div>
                    <div className="text-[10px] text-neutral-500 mt-1">
                      {voiceState.deafened
                        ? 'Deafened'
                        : voiceState.muted
                        ? 'Muted'
                        : voiceState.pttEnabled
                        ? voiceState.pttActive
                          ? 'Talking (PTT)'
                          : 'Hold PTT to talk'
                        : voiceState.mySpeaking
                        ? 'Speaking'
                        : 'Mic ready'}
                    </div>
                  </div>
                </div>

                {/* Connected Peers */}
                {voiceState.peers.map((peer) => {
                  const pct = Math.round(peer.volume * 100);
                  return (
                    <div
                      key={peer.peerId}
                      className={`rounded-2xl p-3 border transition-all bg-[#141414] ${
                        peer.speaking
                          ? 'border-[#00ffcc] shadow-[0_0_20px_rgba(0,255,204,0.28)]'
                          : 'border-white/10'
                      }`}
                    >
                      <div className="flex flex-col items-center text-center">
                        <div
                          className={`relative w-14 h-14 rounded-full flex items-center justify-center text-lg font-extrabold border-2 transition-all mb-2 ${
                            peer.speaking
                              ? 'bg-[#00ffcc]/20 border-[#00ffcc] text-[#00ffcc] scale-105'
                              : 'bg-[#0a84ff]/15 border-[#0a84ff]/40 text-[#64d2ff]'
                          }`}
                        >
                          {getInitials(peer.name)}
                          {(peer.muted || peer.deafened) && (
                            <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-red-500 border-2 border-[#141414] flex items-center justify-center">
                              {peer.deafened ? (
                                <HeadphoneOff className="w-3 h-3 text-white" />
                              ) : (
                                <MicOff className="w-3 h-3 text-white" />
                              )}
                            </span>
                          )}
                        </div>
                        <div className="text-[13px] font-bold text-white truncate max-w-full">
                          {peer.name}
                        </div>
                        <div
                          className={`text-[10px] font-semibold mt-0.5 ${
                            peer.status === 'connected'
                              ? 'text-[#00ffcc]'
                              : peer.status === 'failed'
                              ? 'text-red-300'
                              : 'text-amber-300'
                          }`}
                        >
                          {peer.status === 'connected'
                            ? peer.speaking
                              ? 'Speaking'
                              : 'Connected'
                            : peer.status === 'failed'
                            ? 'NAT blocked — retry'
                            : 'Connecting...'}
                        </div>

                        {/* Per-friend Volume Boost Slider (0% - 200%) */}
                        <div className="w-full mt-2 flex items-center gap-1.5">
                          {pct === 0 ? (
                            <VolumeX className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5 text-[#00ffcc] shrink-0" />
                          )}
                          <input
                            type="range"
                            min={0}
                            max={200}
                            step={5}
                            value={pct}
                            onChange={(e) =>
                              voiceChat.setPeerVolume(peer.peerId, Number(e.target.value) / 100)
                            }
                            aria-label={`Volume for ${peer.name}`}
                            className="w-full accent-[#00ffcc] cursor-pointer"
                          />
                          <span className="text-[9px] font-mono text-neutral-400 w-7 text-right">
                            {pct}%
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {/* Waiting slot when alone */}
                {voiceState.peers.length === 0 && (
                  <button
                    type="button"
                    onClick={() => void shareInvite()}
                    className="rounded-2xl p-3 border border-dashed border-white/18 bg-white/3 hover:bg-white/6 flex flex-col items-center justify-center text-center cursor-pointer min-h-[146px]"
                  >
                    <Share2 className="w-6 h-6 text-[#00ffcc]/75 mb-2" />
                    <div className="text-[12px] font-bold text-white/85">Add Friends</div>
                    <div className="text-[10px] text-neutral-400 mt-0.5">
                      Tap to share room {voiceState.roomCode}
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
                  className={`w-full py-4 rounded-2xl border-2 text-sm font-extrabold uppercase tracking-wider select-none touch-none cursor-pointer transition-all ${
                    voiceState.pttActive
                      ? 'bg-[#00ffcc] border-[#00ffcc] text-black shadow-[0_0_24px_rgba(0,255,204,0.45)]'
                      : 'bg-white/6 border-[#00ffcc]/40 text-[#00ffcc]'
                  }`}
                >
                  {voiceState.pttActive ? '🎙 Transmitting...' : 'Hold to Talk (or Space)'}
                </button>
              )}

              {/* Collapsible Raw POV Audio Settings */}
              {showSettings && (
                <div className="rounded-2xl bg-white/4 border border-white/10 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[12px] font-bold text-white">Audio Output Mode</div>
                      <div className="text-[10px] text-neutral-400">
                        {voiceState.audioMode === 'pov'
                          ? 'Raw POV Media Mode (Web Audio + 200% boost)'
                          : 'Standard WebRTC Call Output'}
                      </div>
                    </div>
                    <div className="flex p-0.5 rounded-xl bg-black/40 border border-white/10">
                      {(['pov', 'standard'] as VoiceAudioMode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => void voiceChat.setAudioMode(m)}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase cursor-pointer ${
                            voiceState.audioMode === m
                              ? 'bg-[#00ffcc]/20 text-[#00ffcc]'
                              : 'text-neutral-400'
                          }`}
                        >
                          {m === 'pov' ? 'POV' : 'Call'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[12px] font-bold text-white">Mic Preset</div>
                      <div className="text-[10px] text-neutral-400">
                        {voiceState.micPreset === 'clear'
                          ? 'Echo cancel + noise suppression ON'
                          : 'Unprocessed raw mic audio'}
                      </div>
                    </div>
                    <div className="flex p-0.5 rounded-xl bg-black/40 border border-white/10">
                      {(['clear', 'raw'] as VoiceMicPreset[]).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => void voiceChat.setMicPreset(preset)}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase cursor-pointer ${
                            voiceState.micPreset === preset
                              ? 'bg-[#00ffcc]/20 text-[#00ffcc]'
                              : 'text-neutral-400'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[12px] font-bold text-white">Push-to-Talk (PTT)</div>
                      <div className="text-[10px] text-neutral-400">
                        Keep mic muted until you hold the talk button
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => voiceChat.setPttEnabled(!voiceState.pttEnabled)}
                      className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase border cursor-pointer ${
                        voiceState.pttEnabled
                          ? 'bg-[#00ffcc]/20 border-[#00ffcc]/50 text-[#00ffcc]'
                          : 'bg-white/8 border-white/12 text-neutral-400'
                      }`}
                    >
                      {voiceState.pttEnabled ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <p className="text-[10px] text-neutral-500 leading-relaxed pt-1 border-t border-white/8">
                    For best Raw POV recording, wear headphones and use Internal Audio + Mic in your
                    screen recorder. Strict mobile carrier NATs (some 4G/5G networks) may occasionally
                    block peer-to-peer WebRTC without a relay server.
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        {/* Bottom Discord Control Dock when connected */}
        {isConnected && (
          <div className="px-4 py-3 border-t border-white/10 bg-black/45 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => voiceChat.toggleMute()}
              className={`squash-btn flex-1 py-2.5 rounded-2xl border flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer ${
                voiceState.muted || voiceState.deafened
                  ? 'bg-red-500/20 border-red-400/50 text-red-200'
                  : 'bg-white/8 hover:bg-white/14 border-white/12 text-white'
              }`}
            >
              {voiceState.muted || voiceState.deafened ? (
                <MicOff className="w-4 h-4" />
              ) : (
                <Mic className="w-4 h-4 text-[#00ffcc]" />
              )}
              <span>{voiceState.muted || voiceState.deafened ? 'Muted' : 'Mute'}</span>
            </button>

            <button
              type="button"
              onClick={() => voiceChat.toggleDeafen()}
              className={`squash-btn flex-1 py-2.5 rounded-2xl border flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer ${
                voiceState.deafened
                  ? 'bg-red-500/20 border-red-400/50 text-red-200'
                  : 'bg-white/8 hover:bg-white/14 border-white/12 text-white'
              }`}
            >
              {voiceState.deafened ? (
                <HeadphoneOff className="w-4 h-4" />
              ) : (
                <Headphones className="w-4 h-4" />
              )}
              <span>{voiceState.deafened ? 'Deaf' : 'Deafen'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSettings((s) => !s)}
              className={`squash-btn p-2.5 rounded-2xl border cursor-pointer ${
                showSettings
                  ? 'bg-[#00ffcc]/15 border-[#00ffcc]/45 text-[#00ffcc]'
                  : 'bg-white/8 hover:bg-white/14 border-white/12 text-neutral-200'
              }`}
              title="Audio & POV settings"
              aria-label="Audio & POV settings"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleLeave}
              className="squash-btn px-4 py-2.5 rounded-2xl bg-red-500 hover:bg-red-400 text-white flex items-center justify-center gap-1.5 text-xs font-extrabold cursor-pointer"
              title="Leave voice room"
            >
              <PhoneOff className="w-4 h-4" />
              <span className="hidden sm:inline">Leave</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
