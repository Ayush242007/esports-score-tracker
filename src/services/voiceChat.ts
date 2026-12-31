/**
 * Zero-Login Discord-Style Voice Chat (WebRTC P2P Mesh)
 * -----------------------------------------------------
 * - NO login, NO account, NO paid server required.
 * - Signaling: free CORS-open ntfy.sh SSE + BroadcastChannel for same-device testing.
 * - Chunked signaling automatically handles any SDP size cleanly under ntfy's 4 KB limit.
 * - Dual Audio Routing:
 *   - 'pov' (Raw POV / Media Mode): Routes remote streams through Web Audio API
 *     (GainNode 0-200% boost + DynamicsCompressor -> destination) so audio behaves
 *     like Media output rather than forcing call-stream ducking where supported,
 *     ideal for Internal Audio screen recording alongside game sound.
 *   - 'standard': Classic WebRTC <audio> element output.
 */

export type VoiceAudioMode = 'pov' | 'standard';
export type VoiceMicPreset = 'clear' | 'raw';
export type PeerConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'failed';
export type VoiceSessionStatus = 'idle' | 'joining' | 'connected' | 'error';

export interface VoicePeerView {
  peerId: string;
  name: string;
  status: PeerConnectionStatus;
  muted: boolean;
  deafened: boolean;
  speaking: boolean;
  volume: number; // 0 to 2 (0% - 200%)
  level: number; // 0 to 1 live mic/audio meter
}

export interface VoiceStateSnapshot {
  status: VoiceSessionStatus;
  error: string | null;
  roomCode: string;
  myPeerId: string;
  myName: string;
  muted: boolean;
  deafened: boolean;
  pttEnabled: boolean;
  pttActive: boolean;
  mySpeaking: boolean;
  myLevel: number;
  audioMode: VoiceAudioMode;
  micPreset: VoiceMicPreset;
  peers: VoicePeerView[];
}

export interface VoiceJoinOptions {
  roomCode: string;
  name: string;
  audioMode: VoiceAudioMode;
  micPreset: VoiceMicPreset;
}

const NTFY_BASE = 'https://ntfy.sh';
const MAX_SIGNAL_BYTES = 3400; // safely below ntfy.sh 4096-byte body limit
const PEER_STALE_MS = 28000;
const HEARTBEAT_MS = 8000;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const VOICE_NAME_KEY = 'est_voice_name_v1';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: ['stun:stun.cloudflare.com:3478'] },
];

type SignalPayload =
  | {
      type: 'join' | 'ping';
      from: string;
      name: string;
      muted: boolean;
      deafened: boolean;
      ts: number;
    }
  | {
      type: 'state';
      from: string;
      name: string;
      muted: boolean;
      deafened: boolean;
      ts: number;
    }
  | {
      type: 'leave';
      from: string;
      ts: number;
    }
  | {
      type: 'offer' | 'answer';
      from: string;
      to: string;
      name: string;
      sdp: RTCSessionDescriptionInit;
      ts: number;
    }
  | {
      type: 'ice';
      from: string;
      to: string;
      candidate: RTCIceCandidateInit;
      ts: number;
    };

interface ChunkEnvelope {
  _vchunk: 1;
  id: string;
  idx: number;
  total: number;
  data: string;
}

interface InternalPeer {
  peerId: string;
  name: string;
  pc: RTCPeerConnection;
  status: PeerConnectionStatus;
  muted: boolean;
  deafened: boolean;
  speaking: boolean;
  volume: number;
  level: number;
  lastSeen: number;
  pendingIce: RTCIceCandidateInit[];
  stream: MediaStream | null;
  audioEl: HTMLAudioElement | null;
  sourceNode: MediaStreamAudioSourceNode | null;
  gainNode: GainNode | null;
  analyser: AnalyserNode | null;
  analyserData: Uint8Array | null;
}

export function normalizeVoiceCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function generateVoiceCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

export function loadSavedVoiceName(): string {
  try {
    return (localStorage.getItem(VOICE_NAME_KEY) || '').trim().slice(0, 28);
  } catch {
    return '';
  }
}

export function saveVoiceName(name: string): void {
  try {
    localStorage.setItem(VOICE_NAME_KEY, name.trim().slice(0, 28));
  } catch {
    // ignore
  }
}

export function getVoiceCodeFromUrl(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    return normalizeVoiceCode(params.get('voice') || '');
  } catch {
    return '';
  }
}

export function getVoiceInviteLink(roomCode: string): string {
  const code = normalizeVoiceCode(roomCode);
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('voice', code);
    return url.toString();
  } catch {
    return `?voice=${code}`;
  }
}

function makePeerId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `vp_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `vp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function voiceTopic(roomCode: string): string {
  return `est_voice_sig_${normalizeVoiceCode(roomCode)}_v1`;
}

export class VoiceChatEngine {
  private listeners = new Set<(snap: VoiceStateSnapshot) => void>();
  private status: VoiceSessionStatus = 'idle';
  private error: string | null = null;
  private roomCode = '';
  private myPeerId = makePeerId();
  private myName = '';
  private muted = false;
  private deafened = false;
  private pttEnabled = false;
  private pttActive = false;
  private mySpeaking = false;
  private myLevel = 0;
  private audioMode: VoiceAudioMode = 'pov';
  private micPreset: VoiceMicPreset = 'clear';

  private localStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private compressorNode: DynamicsCompressorNode | null = null;
  private localSource: MediaStreamAudioSourceNode | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private localAnalyserData: Uint8Array | null = null;

  private peers = new Map<string, InternalPeer>();
  private chunkBuffers = new Map<string, { parts: string[]; total: number; ts: number }>();

  private eventSource: EventSource | null = null;
  private broadcast: BroadcastChannel | null = null;
  private heartbeatTimer: number | null = null;
  private meterTimer: number | null = null;
  private hiddenAudioRoot: HTMLDivElement | null = null;

  subscribe(listener: (snap: VoiceStateSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): VoiceStateSnapshot {
    const peerList: VoicePeerView[] = Array.from(this.peers.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => ({
        peerId: p.peerId,
        name: p.name,
        status: p.status,
        muted: p.muted,
        deafened: p.deafened,
        speaking: p.speaking,
        volume: p.volume,
        level: p.level,
      }));

    return {
      status: this.status,
      error: this.error,
      roomCode: this.roomCode,
      myPeerId: this.myPeerId,
      myName: this.myName,
      muted: this.muted,
      deafened: this.deafened,
      pttEnabled: this.pttEnabled,
      pttActive: this.pttActive,
      mySpeaking: this.mySpeaking,
      myLevel: this.myLevel,
      audioMode: this.audioMode,
      micPreset: this.micPreset,
      peers: peerList,
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  private ensureHiddenAudioRoot(): HTMLDivElement {
    if (this.hiddenAudioRoot && document.body.contains(this.hiddenAudioRoot)) {
      return this.hiddenAudioRoot;
    }
    const el = document.createElement('div');
    el.setAttribute('data-voice-audio-root', '1');
    el.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;opacity:0;';
    document.body.appendChild(el);
    this.hiddenAudioRoot = el;
    return el;
  }

  private async ensureAudioContext(): Promise<AudioContext | null> {
    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      if (!this.audioCtx || this.audioCtx.state === 'closed') {
        this.audioCtx = new AC({ latencyHint: 'interactive' });
        const comp = this.audioCtx.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.knee.value = 18;
        comp.ratio.value = 3;
        comp.attack.value = 0.004;
        comp.release.value = 0.14;
        comp.connect(this.audioCtx.destination);
        this.compressorNode = comp;
      }
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }
      return this.audioCtx;
    } catch {
      return null;
    }
  }

  private getMicConstraints(preset: VoiceMicPreset): MediaTrackConstraints {
    if (preset === 'raw') {
      return {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      };
    }
    return {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };
  }

  async join(opts: VoiceJoinOptions): Promise<boolean> {
    const code = normalizeVoiceCode(opts.roomCode);
    const cleanName = opts.name.trim().slice(0, 28) || 'Player';
    if (code.length < 4) {
      this.error = 'Enter a valid 4–6 character room code.';
      this.status = 'error';
      this.emit();
      return false;
    }

    if (this.status === 'connected' || this.status === 'joining') {
      this.leave();
    }

    this.status = 'joining';
    this.error = null;
    this.roomCode = code;
    this.myName = cleanName;
    this.myPeerId = makePeerId();
    this.audioMode = opts.audioMode;
    this.micPreset = opts.micPreset;
    this.muted = false;
    this.deafened = false;
    this.pttActive = false;
    saveVoiceName(cleanName);
    this.emit();

    // Must resume AudioContext inside user tap gesture for iOS Safari / Android Chrome
    await this.ensureAudioContext();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.error = 'Microphone is not supported on this browser or insecure connection (use HTTPS).';
      this.status = 'error';
      this.emit();
      return false;
    }

    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: this.getMicConstraints(this.micPreset),
        video: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      this.error = /denied|permission|notallowed/i.test(msg)
        ? 'Microphone permission denied. Allow mic access in browser settings and try again.'
        : 'Could not start microphone. Check if another app is locking the mic.';
      this.status = 'error';
      this.emit();
      return false;
    }

    this.setupLocalAnalyser();
    this.applyLocalTrackEnabled();
    this.openSignaling();

    this.status = 'connected';
    this.emit();

    // Broadcast join immediately so anyone already in the room connects right away
    this.sendSignal({
      type: 'join',
      from: this.myPeerId,
      name: this.myName,
      muted: this.muted || this.deafened,
      deafened: this.deafened,
      ts: Date.now(),
    });

    this.heartbeatTimer = window.setInterval(() => {
      if (this.status !== 'connected') return;
      this.sendSignal({
        type: 'ping',
        from: this.myPeerId,
        name: this.myName,
        muted: this.isEffectivelyMuted(),
        deafened: this.deafened,
        ts: Date.now(),
      });
      this.pruneStalePeers();
    }, HEARTBEAT_MS);

    this.meterTimer = window.setInterval(() => this.sampleAudioLevels(), 90);

    return true;
  }

  leave(): void {
    if (this.roomCode && this.status === 'connected') {
      this.sendSignal({
        type: 'leave',
        from: this.myPeerId,
        ts: Date.now(),
      });
    }

    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.meterTimer !== null) {
      window.clearInterval(this.meterTimer);
      this.meterTimer = null;
    }

    try {
      this.eventSource?.close();
    } catch {
      // ignore
    }
    this.eventSource = null;

    try {
      this.broadcast?.close();
    } catch {
      // ignore
    }
    this.broadcast = null;

    for (const peer of this.peers.values()) {
      this.disposePeerResources(peer);
    }
    this.peers.clear();
    this.chunkBuffers.clear();

    try {
      this.localSource?.disconnect();
    } catch {
      // ignore
    }
    this.localSource = null;
    this.localAnalyser = null;
    this.localAnalyserData = null;

    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }

    this.status = 'idle';
    this.error = null;
    this.mySpeaking = false;
    this.myLevel = 0;
    this.pttActive = false;
    this.emit();
  }

  private setupLocalAnalyser(): void {
    if (!this.localStream || !this.audioCtx) return;
    try {
      this.localSource?.disconnect();
    } catch {
      // ignore
    }
    try {
      const src = this.audioCtx.createMediaStreamSource(this.localStream);
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.6;
      src.connect(analyser);
      this.localSource = src;
      this.localAnalyser = analyser;
      this.localAnalyserData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    } catch {
      // ignore if analyser fails
    }
  }

  private isEffectivelyMuted(): boolean {
    if (this.deafened || this.muted) return true;
    if (this.pttEnabled && !this.pttActive) return true;
    return false;
  }

  private applyLocalTrackEnabled(): void {
    const enabled = !this.isEffectivelyMuted();
    if (this.localStream) {
      this.localStream.getAudioTracks().forEach((t) => {
        t.enabled = enabled;
      });
    }
  }

  private broadcastState(): void {
    if (this.status !== 'connected') return;
    this.sendSignal({
      type: 'state',
      from: this.myPeerId,
      name: this.myName,
      muted: this.isEffectivelyMuted(),
      deafened: this.deafened,
      ts: Date.now(),
    });
  }

  toggleMute(): void {
    if (this.deafened) {
      this.deafened = false;
      this.muted = false;
    } else {
      this.muted = !this.muted;
    }
    this.applyLocalTrackEnabled();
    this.applyAllRemoteVolumes();
    this.broadcastState();
    this.emit();
  }

  toggleDeafen(): void {
    this.deafened = !this.deafened;
    if (this.deafened) {
      this.muted = true;
    }
    this.applyLocalTrackEnabled();
    this.applyAllRemoteVolumes();
    this.broadcastState();
    this.emit();
  }

  setPttEnabled(enabled: boolean): void {
    this.pttEnabled = enabled;
    this.pttActive = false;
    this.applyLocalTrackEnabled();
    this.broadcastState();
    this.emit();
  }

  setPttPressed(pressed: boolean): void {
    if (!this.pttEnabled) return;
    if (this.pttActive === pressed) return;
    this.pttActive = pressed;
    if (pressed && this.deafened) this.deafened = false;
    if (pressed && this.muted) this.muted = false;
    this.applyLocalTrackEnabled();
    this.broadcastState();
    this.emit();
  }

  setPeerVolume(peerId: string, volume: number): void {
    const peer = this.peers.get(peerId);
    if (!peer) return;
    peer.volume = Math.max(0, Math.min(2, volume));
    this.applyPeerAudioOutput(peer);
    this.emit();
  }

  async setAudioMode(mode: VoiceAudioMode): Promise<void> {
    if (this.audioMode === mode) return;
    this.audioMode = mode;
    if (mode === 'pov') {
      await this.ensureAudioContext();
    }
    for (const peer of this.peers.values()) {
      this.routePeerStream(peer);
    }
    this.emit();
  }

  async setMicPreset(preset: VoiceMicPreset): Promise<void> {
    if (this.micPreset === preset) return;
    this.micPreset = preset;
    if (!this.localStream) {
      this.emit();
      return;
    }
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        audio: this.getMicConstraints(preset),
        video: false,
      });
      const newTrack = nextStream.getAudioTracks()[0];
      if (!newTrack) return;
      newTrack.enabled = !this.isEffectivelyMuted();

      // Replace outgoing track on every active RTCPeerConnection smoothly (no reconnect drop)
      for (const peer of this.peers.values()) {
        const sender = peer.pc.getSenders().find((s) => s.track?.kind === 'audio');
        if (sender) {
          await sender.replaceTrack(newTrack);
        }
      }

      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = nextStream;
      this.setupLocalAnalyser();
    } catch {
      // keep existing stream if constraints fail
    }
    this.emit();
  }

  private openSignaling(): void {
    const topic = voiceTopic(this.roomCode);

    // Same-device instant signaling (great for dual-tab testing)
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        this.broadcast = new BroadcastChannel(`est_voice_${normalizeVoiceCode(this.roomCode)}`);
        this.broadcast.onmessage = (ev) => {
          if (typeof ev.data === 'string') this.handleRawEnvelope(ev.data);
        };
      }
    } catch {
      // ignore
    }

    // Remote SSE signaling via ntfy.sh
    if (typeof EventSource !== 'undefined') {
      try {
        this.eventSource = new EventSource(`${NTFY_BASE}/${topic}/sse`);
        this.eventSource.onmessage = (ev) => {
          try {
            const env = JSON.parse(ev.data) as { event?: string; message?: string };
            if (env.event === 'message' && env.message) {
              this.handleRawEnvelope(env.message);
            }
          } catch {
            // ignore bad frames
          }
        };
      } catch {
        // ignore
      }
    }
  }

  private sendSignal(payload: SignalPayload): void {
    const json = JSON.stringify(payload);
    const enc = new TextEncoder();
    const bytes = enc.encode(json);

    if (bytes.length <= MAX_SIGNAL_BYTES) {
      this.postRawMessage(json);
      return;
    }

    // Lossless chunking for oversized SDPs so ntfy's 4 KB limit never truncates offers/answers
    const id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const chunkCharLen = 2200;
    const parts: string[] = [];
    for (let i = 0; i < json.length; i += chunkCharLen) {
      parts.push(json.slice(i, i + chunkCharLen));
    }
    parts.forEach((data, idx) => {
      const chunk: ChunkEnvelope = { _vchunk: 1, id, idx, total: parts.length, data };
      this.postRawMessage(JSON.stringify(chunk));
    });
  }

  private postRawMessage(raw: string): void {
    try {
      this.broadcast?.postMessage(raw);
    } catch {
      // ignore
    }
    const topic = voiceTopic(this.roomCode);
    void fetch(`${NTFY_BASE}/${topic}`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: raw,
    }).catch(() => {
      // transient network drop
    });
  }

  private handleRawEnvelope(raw: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }

    if (parsed && typeof parsed === 'object' && (parsed as ChunkEnvelope)._vchunk === 1) {
      const c = parsed as ChunkEnvelope;
      const now = Date.now();
      // Cleanup stale incomplete chunks
      for (const [k, buf] of this.chunkBuffers.entries()) {
        if (now - buf.ts > 15000) this.chunkBuffers.delete(k);
      }
      let buf = this.chunkBuffers.get(c.id);
      if (!buf) {
        buf = { parts: new Array(c.total).fill(''), total: c.total, ts: now };
        this.chunkBuffers.set(c.id, buf);
      }
      buf.parts[c.idx] = c.data;
      if (buf.parts.every((p) => p !== '')) {
        this.chunkBuffers.delete(c.id);
        this.handleRawEnvelope(buf.parts.join(''));
      }
      return;
    }

    const msg = parsed as SignalPayload;
    if (!msg || typeof msg !== 'object' || !msg.from || msg.from === this.myPeerId) return;
    // Ignore stale buffered messages older than 20s
    if (msg.ts && Date.now() - msg.ts > 20000) return;

    switch (msg.type) {
      case 'join':
      case 'ping':
        this.handlePeerPresence(msg.from, msg.name, msg.muted, msg.deafened, msg.type === 'join');
        break;
      case 'state': {
        const peer = this.peers.get(msg.from);
        if (peer) {
          peer.name = msg.name || peer.name;
          peer.muted = Boolean(msg.muted);
          peer.deafened = Boolean(msg.deafened);
          peer.lastSeen = Date.now();
          this.emit();
        }
        break;
      }
      case 'leave':
        this.removePeer(msg.from);
        break;
      case 'offer':
        if (msg.to === this.myPeerId) {
          void this.handleOffer(msg.from, msg.name, msg.sdp);
        }
        break;
      case 'answer':
        if (msg.to === this.myPeerId) {
          void this.handleAnswer(msg.from, msg.sdp);
        }
        break;
      case 'ice':
        if (msg.to === this.myPeerId) {
          void this.handleIce(msg.from, msg.candidate);
        }
        break;
    }
  }

  private handlePeerPresence(
    peerId: string,
    name: string,
    muted: boolean,
    deafened: boolean,
    isJoin: boolean
  ): void {
    const existing = this.peers.get(peerId);
    if (existing) {
      existing.name = name || existing.name;
      existing.muted = Boolean(muted);
      existing.deafened = Boolean(deafened);
      existing.lastSeen = Date.now();
      if (isJoin && (existing.status === 'failed' || existing.status === 'disconnected')) {
        this.removePeer(peerId);
      } else {
        this.emit();
        return;
      }
    }

    if (this.peers.size >= 5) return; // max 6 total players (you + 5)

    const peer = this.createPeer(peerId, name || 'Player');
    peer.muted = Boolean(muted);
    peer.deafened = Boolean(deafened);

    // Deterministic tie-breaker: higher peerId initiates WebRTC offer to avoid glare.
    // If our ID is lower, immediately reply with a ping so the joining peer sees us right away (<1s).
    if (this.myPeerId > peerId) {
      void this.createAndSendOffer(peer);
    } else if (isJoin) {
      this.sendSignal({
        type: 'ping',
        from: this.myPeerId,
        name: this.myName,
        muted: this.isEffectivelyMuted(),
        deafened: this.deafened,
        ts: Date.now(),
      });
    }
    this.emit();
  }

  private createPeer(peerId: string, name: string): InternalPeer {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

    if (this.localStream) {
      this.localStream.getTracks().forEach((track) => {
        pc.addTrack(track, this.localStream!);
      });
    }

    const peer: InternalPeer = {
      peerId,
      name,
      pc,
      status: 'connecting',
      muted: false,
      deafened: false,
      speaking: false,
      volume: 1,
      level: 0,
      lastSeen: Date.now(),
      pendingIce: [],
      stream: null,
      audioEl: null,
      sourceNode: null,
      gainNode: null,
      analyser: null,
      analyserData: null,
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.sendSignal({
          type: 'ice',
          from: this.myPeerId,
          to: peerId,
          candidate: ev.candidate.toJSON(),
          ts: Date.now(),
        });
      }
    };

    pc.ontrack = (ev) => {
      const [remoteStream] = ev.streams;
      if (remoteStream) {
        peer.stream = remoteStream;
      } else if (ev.track) {
        peer.stream = new MediaStream([ev.track]);
      }
      this.routePeerStream(peer);
    };

    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === 'connected') peer.status = 'connected';
      else if (s === 'connecting' || s === 'new') peer.status = 'connecting';
      else if (s === 'disconnected') peer.status = 'disconnected';
      else if (s === 'failed') peer.status = 'failed';
      else if (s === 'closed') peer.status = 'disconnected';
      this.emit();
    };

    this.peers.set(peerId, peer);
    return peer;
  }

  private async createAndSendOffer(peer: InternalPeer): Promise<void> {
    try {
      const offer = await peer.pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: false,
      });
      await peer.pc.setLocalDescription(offer);
      if (peer.pc.localDescription) {
        this.sendSignal({
          type: 'offer',
          from: this.myPeerId,
          to: peer.peerId,
          name: this.myName,
          sdp: {
            type: peer.pc.localDescription.type,
            sdp: peer.pc.localDescription.sdp,
          },
          ts: Date.now(),
        });
      }
    } catch {
      peer.status = 'failed';
      this.emit();
    }
  }

  private async handleOffer(from: string, name: string, sdp: RTCSessionDescriptionInit): Promise<void> {
    let peer = this.peers.get(from);
    if (!peer) {
      if (this.peers.size >= 5) return;
      peer = this.createPeer(from, name || 'Player');
    } else {
      peer.name = name || peer.name;
      peer.lastSeen = Date.now();
    }

    try {
      await peer.pc.setRemoteDescription(new RTCSessionDescription(sdp));
      for (const ice of peer.pendingIce) {
        await peer.pc.addIceCandidate(new RTCIceCandidate(ice)).catch(() => {});
      }
      peer.pendingIce = [];

      const answer = await peer.pc.createAnswer();
      await peer.pc.setLocalDescription(answer);
      if (peer.pc.localDescription) {
        this.sendSignal({
          type: 'answer',
          from: this.myPeerId,
          to: from,
          name: this.myName,
          sdp: {
            type: peer.pc.localDescription.type,
            sdp: peer.pc.localDescription.sdp,
          },
          ts: Date.now(),
        });
      }
      this.emit();
    } catch {
      peer.status = 'failed';
      this.emit();
    }
  }

  private async handleAnswer(from: string, sdp: RTCSessionDescriptionInit): Promise<void> {
    const peer = this.peers.get(from);
    if (!peer) return;
    peer.lastSeen = Date.now();
    try {
      if (peer.pc.signalingState === 'have-local-offer') {
        await peer.pc.setRemoteDescription(new RTCSessionDescription(sdp));
        for (const ice of peer.pendingIce) {
          await peer.pc.addIceCandidate(new RTCIceCandidate(ice)).catch(() => {});
        }
        peer.pendingIce = [];
      }
    } catch {
      peer.status = 'failed';
      this.emit();
    }
  }

  private async handleIce(from: string, candidate: RTCIceCandidateInit): Promise<void> {
    const peer = this.peers.get(from);
    if (!peer) return;
    peer.lastSeen = Date.now();
    if (peer.pc.remoteDescription) {
      await peer.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
    } else {
      peer.pendingIce.push(candidate);
    }
  }

  private routePeerStream(peer: InternalPeer): void {
    if (!peer.stream) return;

    // Clean up existing audio nodes before re-routing
    try {
      peer.sourceNode?.disconnect();
    } catch {
      // ignore
    }
    try {
      peer.gainNode?.disconnect();
    } catch {
      // ignore
    }
    peer.sourceNode = null;
    peer.gainNode = null;
    peer.analyser = null;
    peer.analyserData = null;

    // Always keep a hidden <audio> element attached so Chromium/Safari keep WebRTC pumping packets
    if (!peer.audioEl) {
      const audio = document.createElement('audio');
      audio.autoplay = true;
      audio.setAttribute('playsinline', 'true');
      this.ensureHiddenAudioRoot().appendChild(audio);
      peer.audioEl = audio;
    }
    peer.audioEl.srcObject = peer.stream;

    const useWebAudio = this.audioMode === 'pov' && this.audioCtx && this.compressorNode;
    if (useWebAudio && this.audioCtx && this.compressorNode) {
      // Mute raw <audio> element so ALL output flows through Web Audio Media pipeline
      peer.audioEl.muted = true;
      peer.audioEl.volume = 0;
      void peer.audioEl.play().catch(() => {});

      try {
        const src = this.audioCtx.createMediaStreamSource(peer.stream);
        const gain = this.audioCtx.createGain();
        const analyser = this.audioCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.55;

        src.connect(analyser);
        analyser.connect(gain);
        gain.connect(this.compressorNode);

        peer.sourceNode = src;
        peer.gainNode = gain;
        peer.analyser = analyser;
        peer.analyserData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      } catch {
        // Fallback cleanly to standard <audio> element
        peer.audioEl.muted = this.deafened;
        peer.audioEl.volume = this.deafened ? 0 : Math.min(1, peer.volume);
      }
    } else {
      // Standard WebRTC call element output
      peer.audioEl.muted = this.deafened;
      peer.audioEl.volume = this.deafened ? 0 : Math.min(1, peer.volume);
      void peer.audioEl.play().catch(() => {});
    }

    this.applyPeerAudioOutput(peer);
  }

  private applyPeerAudioOutput(peer: InternalPeer): void {
    const effective = this.deafened ? 0 : peer.volume;
    if (peer.gainNode && this.audioCtx) {
      peer.gainNode.gain.setTargetAtTime(effective, this.audioCtx.currentTime, 0.02);
    } else if (peer.audioEl) {
      peer.audioEl.muted = this.deafened;
      peer.audioEl.volume = Math.min(1, effective);
    }
  }

  private applyAllRemoteVolumes(): void {
    for (const peer of this.peers.values()) {
      this.applyPeerAudioOutput(peer);
    }
  }

  private sampleAudioLevels(): void {
    let changed = false;

    if (this.localAnalyser && this.localAnalyserData && !this.isEffectivelyMuted()) {
      this.localAnalyser.getByteFrequencyData(this.localAnalyserData);
      let sum = 0;
      for (let i = 0; i < this.localAnalyserData.length; i++) sum += this.localAnalyserData[i];
      const avg = sum / this.localAnalyserData.length / 128;
      const clamped = Math.min(1, avg);
      const speaking = clamped > 0.11;
      if (speaking !== this.mySpeaking || Math.abs(clamped - this.myLevel) > 0.08) {
        this.mySpeaking = speaking;
        this.myLevel = clamped;
        changed = true;
      }
    } else if (this.mySpeaking || this.myLevel > 0) {
      this.mySpeaking = false;
      this.myLevel = 0;
      changed = true;
    }

    for (const peer of this.peers.values()) {
      if (peer.analyser && peer.analyserData && !peer.muted && !this.deafened) {
        peer.analyser.getByteFrequencyData(peer.analyserData);
        let sum = 0;
        for (let i = 0; i < peer.analyserData.length; i++) sum += peer.analyserData[i];
        const clamped = Math.min(1, sum / peer.analyserData.length / 128);
        const speaking = clamped > 0.09;
        if (speaking !== peer.speaking || Math.abs(clamped - peer.level) > 0.08) {
          peer.speaking = speaking;
          peer.level = clamped;
          changed = true;
        }
      } else if (peer.speaking || peer.level > 0) {
        peer.speaking = false;
        peer.level = 0;
        changed = true;
      }
    }

    if (changed) this.emit();
  }

  private pruneStalePeers(): void {
    const now = Date.now();
    for (const [id, peer] of this.peers.entries()) {
      if (peer.status !== 'connected' && now - peer.lastSeen > PEER_STALE_MS) {
        this.removePeer(id);
      }
    }
  }

  private removePeer(peerId: string): void {
    const peer = this.peers.get(peerId);
    if (!peer) return;
    this.disposePeerResources(peer);
    this.peers.delete(peerId);
    this.emit();
  }

  private disposePeerResources(peer: InternalPeer): void {
    try {
      peer.sourceNode?.disconnect();
    } catch {
      // ignore
    }
    try {
      peer.gainNode?.disconnect();
    } catch {
      // ignore
    }
    if (peer.audioEl) {
      peer.audioEl.srcObject = null;
      peer.audioEl.remove();
      peer.audioEl = null;
    }
    try {
      peer.pc.close();
    } catch {
      // ignore
    }
  }
}

export const voiceChat = new VoiceChatEngine();
