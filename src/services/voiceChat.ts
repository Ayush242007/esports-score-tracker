/**
 * Zero-Login Discord-Style Voice Chat (PeerJS WebSocket + WebRTC P2P Mesh)
 * ------------------------------------------------------------------------
 * - NO login, NO account, NO ntfy.sh (which blocks POST with HTTP 403 / rate limits).
 * - Atomic 6-slot room discovery using PeerJS Cloud WebSockets (wss://0.peerjs.com):
 *     estv3_<CODE>_s0 .. estv3_<CODE>_s5
 *   PeerJS guarantees unique slot IDs atomically ('unavailable-id' on collision),
 *   so up to 6 friends entering the SAME room code find & connect to each other
 *   in ~1–2 seconds with zero race conditions and zero backend setup.
 * - Dual Audio Routing:
 *   - 'pov' (Raw POV / Media Mode): Routes remote audio through Web Audio API
 *     (GainNode 0-200% boost + DynamicsCompressor -> destination) so audio stays
 *     in Media pipeline where supported for Internal Audio screen recording.
 *   - 'standard': Direct WebRTC <audio> element output.
 */

import Peer, { type DataConnection, type MediaConnection } from 'peerjs';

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
  level: number; // 0 to 1 live audio level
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

const MAX_SLOTS = 6;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const VOICE_NAME_KEY = 'est_voice_name_v1';
const PROBE_INTERVAL_MS = 4500;

const ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun2.l.google.com:19302'] },
  { urls: ['stun:stun.cloudflare.com:3478'] },
  { urls: ['stun:global.stun.twilio.com:3478'] },
];

interface PeerMeta {
  name?: string;
  muted?: boolean;
  deafened?: boolean;
}

interface DataStateMsg {
  type: 'state';
  name: string;
  muted: boolean;
  deafened: boolean;
}

interface InternalPeer {
  peerId: string;
  name: string;
  status: PeerConnectionStatus;
  muted: boolean;
  deafened: boolean;
  speaking: boolean;
  volume: number;
  level: number;
  mediaCall: MediaConnection | null;
  dataConn: DataConnection | null;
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

function slotPeerId(roomCode: string, slot: number): string {
  return `estv3_${normalizeVoiceCode(roomCode)}_s${slot}`;
}

function parseSlotIndex(peerId: string): number {
  const m = /_s(\d+)$/.exec(peerId);
  return m ? Number(m[1]) : -1;
}

export class VoiceChatEngine {
  private listeners = new Set<(snap: VoiceStateSnapshot) => void>();
  private status: VoiceSessionStatus = 'idle';
  private error: string | null = null;
  private roomCode = '';
  private myPeerId = '';
  private mySlot = -1;
  private myName = '';
  private muted = false;
  private deafened = false;
  private pttEnabled = false;
  private pttActive = false;
  private mySpeaking = false;
  private myLevel = 0;
  private audioMode: VoiceAudioMode = 'pov';
  private micPreset: VoiceMicPreset = 'clear';

  private peer: Peer | null = null;
  private localStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private compressorNode: DynamicsCompressorNode | null = null;
  private localSource: MediaStreamAudioSourceNode | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private localAnalyserData: Uint8Array | null = null;

  private peers = new Map<string, InternalPeer>();
  private probingSlots = new Map<string, number>(); // peerId -> last probe timestamp
  private probeTimer: number | null = null;
  private meterTimer: number | null = null;
  private hiddenAudioRoot: HTMLDivElement | null = null;
  private joinNonce = 0;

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

    this.leave();
    const myNonce = ++this.joinNonce;

    this.status = 'joining';
    this.error = null;
    this.roomCode = code;
    this.myName = cleanName;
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
        ? 'Microphone permission denied. Allow mic access in Settings/Browser and try again.'
        : 'Could not start microphone. Check if another app is locking the mic.';
      this.status = 'error';
      this.emit();
      return false;
    }

    if (myNonce !== this.joinNonce) return false;

    this.setupLocalAnalyser();
    this.applyLocalTrackEnabled();

    // Atomically claim the first free slot (s0..s5) on PeerJS Cloud WebSocket
    const claimed = await this.claimFreeSlot(code, myNonce);
    if (myNonce !== this.joinNonce) return false;
    if (!claimed) {
      this.stopLocalMedia();
      this.status = 'error';
      this.error =
        this.error || 'Could not join voice room (room full or connection blocked). Try again.';
      this.emit();
      return false;
    }

    this.status = 'connected';
    this.error = null;
    this.emit();

    // Immediately connect to all other occupied slots!
    this.discoverAndConnectPeers(true);

    // Gentle periodic probe so late joiners / reconnecting slots link automatically
    this.probeTimer = window.setInterval(() => {
      if (this.status !== 'connected') return;
      this.discoverAndConnectPeers(false);
    }, PROBE_INTERVAL_MS);

    this.meterTimer = window.setInterval(() => this.sampleAudioLevels(), 90);
    return true;
  }

  private claimFreeSlot(roomCode: string, myNonce: number): Promise<boolean> {
    return new Promise((resolve) => {
      const trySlot = (slot: number) => {
        if (myNonce !== this.joinNonce) {
          resolve(false);
          return;
        }
        if (slot >= MAX_SLOTS) {
          this.error = `Voice room ${roomCode} is full (max ${MAX_SLOTS} players).`;
          resolve(false);
          return;
        }

        const candidateId = slotPeerId(roomCode, slot);
        let settled = false;
        let peerInstance: Peer;

        try {
          peerInstance = new Peer(candidateId, {
            host: '0.peerjs.com',
            port: 443,
            path: '/',
            secure: true,
            debug: 0,
            config: { iceServers: ICE_SERVERS },
          });
        } catch {
          this.error = 'Could not initialize WebRTC voice engine.';
          resolve(false);
          return;
        }

        const timeout = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          try {
            peerInstance.destroy();
          } catch {
            // ignore
          }
          this.error = 'Voice server timeout. Check your internet connection and retry.';
          resolve(false);
        }, 8000);

        peerInstance.once('open', (id) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timeout);
          this.peer = peerInstance;
          this.myPeerId = id;
          this.mySlot = slot;
          this.attachPeerListeners(peerInstance);
          resolve(true);
        });

        peerInstance.on('error', (err) => {
          const type = (err as { type?: string })?.type || '';
          if (!settled) {
            if (type === 'unavailable-id') {
              settled = true;
              window.clearTimeout(timeout);
              try {
                peerInstance.destroy();
              } catch {
                // ignore
              }
              trySlot(slot + 1);
            } else if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'ssl-unavailable') {
              settled = true;
              window.clearTimeout(timeout);
              try {
                peerInstance.destroy();
              } catch {
                // ignore
              }
              this.error = 'Could not reach voice server. Check internet and try again.';
              resolve(false);
            }
          }
        });
      };

      trySlot(0);
    });
  }

  private attachPeerListeners(peerInstance: Peer): void {
    peerInstance.on('call', (call) => {
      if (call.peer === this.myPeerId || !this.localStream) return;
      const meta = (call.metadata || {}) as PeerMeta;
      const remotePeer = this.getOrCreatePeer(call.peer, meta);

      // Avoid double-call glare: if both initiated simultaneously, higher slot keeps outgoing call
      const remoteSlot = parseSlotIndex(call.peer);
      if (remotePeer.mediaCall && remotePeer.mediaCall.open && this.mySlot > remoteSlot) {
        try {
          call.close();
        } catch {
          // ignore
        }
        return;
      }

      if (remotePeer.mediaCall && remotePeer.mediaCall !== call) {
        try {
          remotePeer.mediaCall.close();
        } catch {
          // ignore
        }
      }

      remotePeer.mediaCall = call;
      call.answer(this.localStream);
      this.wireMediaCall(remotePeer, call);
      this.emit();
    });

    peerInstance.on('connection', (conn) => {
      if (conn.peer === this.myPeerId) return;
      const meta = (conn.metadata || {}) as PeerMeta;
      const remotePeer = this.getOrCreatePeer(conn.peer, meta);
      this.wireDataConn(remotePeer, conn);
      this.emit();
    });

    peerInstance.on('error', (err) => {
      const type = (err as { type?: string })?.type || '';
      if (type === 'peer-unavailable') {
        // Expected when probing empty room slots (s0..s5) — silently clean up
        const match = /Could not connect to peer\s+([^\s]+)/i.exec(err.message || '');
        if (match?.[1]) {
          const targetId = match[1];
          const existing = this.peers.get(targetId);
          if (existing && existing.status !== 'connected') {
            this.removePeer(targetId);
          }
        }
      }
    });

    peerInstance.on('disconnected', () => {
      if (this.status === 'connected' && this.peer && !this.peer.destroyed) {
        try {
          this.peer.reconnect();
        } catch {
          // ignore
        }
      }
    });
  }

  private discoverAndConnectPeers(initial: boolean): void {
    if (!this.peer || !this.localStream || this.peer.destroyed || !this.peer.open) return;
    const now = Date.now();

    for (let slot = 0; slot < MAX_SLOTS; slot++) {
      if (slot === this.mySlot) continue;
      const targetId = slotPeerId(this.roomCode, slot);
      const existing = this.peers.get(targetId);

      // Already connected or actively connecting
      if (existing && (existing.status === 'connected' || existing.status === 'connecting')) {
        continue;
      }

      // On initial join, probe EVERY slot (lower + higher) so we find anyone immediately!
      // Afterwards, re-probe higher slots only slowly so empty rooms stay super lightweight.
      const lastProbe = this.probingSlots.get(targetId) || 0;
      const minGap = initial ? 0 : slot < this.mySlot ? PROBE_INTERVAL_MS : PROBE_INTERVAL_MS * 2;
      if (now - lastProbe < minGap) continue;

      this.probingSlots.set(targetId, now);
      this.initiatePeerConnection(targetId);
    }
  }

  private initiatePeerConnection(targetId: string): void {
    if (!this.peer || !this.localStream || this.peer.destroyed || !this.peer.open) return;
    const myMeta: PeerMeta = {
      name: this.myName,
      muted: this.isEffectivelyMuted(),
      deafened: this.deafened,
    };

    try {
      const dataConn = this.peer.connect(targetId, { metadata: myMeta, reliable: true });
      const call = this.peer.call(targetId, this.localStream, { metadata: myMeta });
      if (!call) return;

      // Do NOT add to visible peers list until remote actually responds/streams (avoids ghost tiles!)
      dataConn.on('open', () => {
        const rp = this.getOrCreatePeer(targetId);
        this.wireDataConn(rp, dataConn);
        this.sendStateToPeer(rp);
        this.emit();
      });

      call.on('stream', (remoteStream) => {
        const rp = this.getOrCreatePeer(targetId);
        rp.mediaCall = call;
        this.wireMediaCall(rp, call);
        rp.stream = remoteStream;
        rp.status = 'connected';
        this.routePeerStream(rp);
        this.emit();
      });

      call.on('close', () => {
        if (this.peers.has(targetId)) {
          this.removePeer(targetId);
        }
      });

      call.on('error', () => {
        if (this.peers.has(targetId)) {
          this.removePeer(targetId);
        }
      });
    } catch {
      // ignore empty slot errors
    }
  }

  private getOrCreatePeer(peerId: string, meta?: PeerMeta): InternalPeer {
    let existing = this.peers.get(peerId);
    if (existing) {
      if (meta?.name) existing.name = meta.name.slice(0, 28);
      if (typeof meta?.muted === 'boolean') existing.muted = meta.muted;
      if (typeof meta?.deafened === 'boolean') existing.deafened = meta.deafened;
      return existing;
    }

    const slot = parseSlotIndex(peerId);
    existing = {
      peerId,
      name: meta?.name?.slice(0, 28) || (slot >= 0 ? `Player ${slot + 1}` : 'Player'),
      status: 'connecting',
      muted: Boolean(meta?.muted),
      deafened: Boolean(meta?.deafened),
      speaking: false,
      volume: 1,
      level: 0,
      mediaCall: null,
      dataConn: null,
      stream: null,
      audioEl: null,
      sourceNode: null,
      gainNode: null,
      analyser: null,
      analyserData: null,
    };
    this.peers.set(peerId, existing);
    return existing;
  }

  private wireMediaCall(peer: InternalPeer, call: MediaConnection): void {
    call.on('stream', (remoteStream) => {
      peer.stream = remoteStream;
      peer.status = 'connected';
      this.routePeerStream(peer);
      this.emit();
    });

    call.on('close', () => {
      if (peer.mediaCall === call) {
        this.removePeer(peer.peerId);
      }
    });

    call.on('error', () => {
      if (peer.mediaCall === call) {
        peer.status = 'failed';
        this.emit();
      }
    });

    const pc = call.peerConnection;
    if (pc) {
      pc.onconnectionstatechange = () => {
        const s = pc.connectionState;
        if (s === 'connected') peer.status = 'connected';
        else if (s === 'connecting' || s === 'new') peer.status = 'connecting';
        else if (s === 'disconnected') peer.status = 'disconnected';
        else if (s === 'failed' || s === 'closed') {
          this.removePeer(peer.peerId);
          return;
        }
        this.emit();
      };
    }
  }

  private wireDataConn(peer: InternalPeer, conn: DataConnection): void {
    if (peer.dataConn && peer.dataConn !== conn) {
      try {
        peer.dataConn.close();
      } catch {
        // ignore
      }
    }
    peer.dataConn = conn;

    conn.on('open', () => {
      this.sendStateToPeer(peer);
    });

    conn.on('data', (raw) => {
      const msg = raw as Partial<DataStateMsg>;
      if (msg && msg.type === 'state') {
        if (typeof msg.name === 'string' && msg.name.trim()) {
          peer.name = msg.name.trim().slice(0, 28);
        }
        if (typeof msg.muted === 'boolean') peer.muted = msg.muted;
        if (typeof msg.deafened === 'boolean') peer.deafened = msg.deafened;
        this.emit();
      }
    });

    conn.on('close', () => {
      if (peer.dataConn === conn) peer.dataConn = null;
    });
  }

  private sendStateToPeer(peer: InternalPeer): void {
    if (!peer.dataConn || !peer.dataConn.open) return;
    const msg: DataStateMsg = {
      type: 'state',
      name: this.myName,
      muted: this.isEffectivelyMuted(),
      deafened: this.deafened,
    };
    try {
      peer.dataConn.send(msg);
    } catch {
      // ignore
    }
  }

  private broadcastState(): void {
    for (const peer of this.peers.values()) {
      this.sendStateToPeer(peer);
    }
  }

  leave(): void {
    this.joinNonce += 1;

    if (this.probeTimer !== null) {
      window.clearInterval(this.probeTimer);
      this.probeTimer = null;
    }
    if (this.meterTimer !== null) {
      window.clearInterval(this.meterTimer);
      this.meterTimer = null;
    }

    for (const peer of this.peers.values()) {
      this.disposePeerResources(peer);
    }
    this.peers.clear();
    this.probingSlots.clear();

    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }

    this.stopLocalMedia();

    this.status = 'idle';
    this.error = null;
    this.myPeerId = '';
    this.mySlot = -1;
    this.mySpeaking = false;
    this.myLevel = 0;
    this.pttActive = false;
    this.emit();
  }

  private stopLocalMedia(): void {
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
      // ignore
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
    if (this.deafened) this.muted = true;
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
    if (!this.pttEnabled || this.pttActive === pressed) return;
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

      for (const peer of this.peers.values()) {
        const sender = peer.mediaCall?.peerConnection
          ?.getSenders()
          .find((s) => s.track?.kind === 'audio');
        if (sender) {
          await sender.replaceTrack(newTrack);
        }
      }

      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = nextStream;
      this.setupLocalAnalyser();
    } catch {
      // keep existing track
    }
    this.emit();
  }

  private routePeerStream(peer: InternalPeer): void {
    if (!peer.stream) return;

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
      // Keep raw <audio> muted so ALL output runs through Web Audio Media pipeline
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
        peer.audioEl.muted = this.deafened;
        peer.audioEl.volume = this.deafened ? 0 : Math.min(1, peer.volume);
      }
    } else {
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
      const clamped = Math.min(1, sum / this.localAnalyserData.length / 128);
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

  private removePeer(peerId: string): void {
    const peer = this.peers.get(peerId);
    if (!peer) return;
    this.disposePeerResources(peer);
    this.peers.delete(peerId);
    this.emit();
  }

  private disposePeerResources(peer: InternalPeer): void {
    try {
      peer.mediaCall?.close();
    } catch {
      // ignore
    }
    try {
      peer.dataConn?.close();
    } catch {
      // ignore
    }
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
  }
}

export const voiceChat = new VoiceChatEngine();
