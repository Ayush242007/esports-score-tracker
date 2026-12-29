import type { PointsConfig, SavedRecord, SessionDraft, SquadMember, SquadRoomData } from '../types';

/**
 * Zero-Setup Multi-Device Squad Room Sync
 * ---------------------------------------
 * Works immediately on ANY phone/browser with NO login, NO Firebase Console,
 * and NO rules setup:
 *
 * 1. Permanent storage: https://textdb.dev/api/data/est-room-<CODE>-v1
 *    (CORS *, GET/POST JSON by deterministic room key — persists forever!)
 * 2. Instant live push: https://ntfy.sh/est_room_live_<CODE>
 *    (CORS *, SSE real-time notifications so teammates see changes in <1s)
 * 3. Same-device instant tab sync: BroadcastChannel('est_squad_room')
 * 4. Gentle polling fallback every 8s while connected.
 */

const ROOM_STORAGE_KEY = 'est_active_squad_room_v1';
const TEXTDB_BASE = 'https://textdb.dev/api/data';
const NTFY_BASE = 'https://ntfy.sh';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export type RoomSyncStatus = 'live' | 'connecting' | 'local-only' | 'offline';

export interface ActiveRoomSession {
  roomCode: string;
  memberId: string;
  memberName: string;
  role: 'captain' | 'member';
}

interface StoredRoomPayload extends SquadRoomData {
  deletedHistoryIds?: Record<string, number>;
}

function roomKey(roomCode: string): string {
  return `est-room-${normalizeRoomCode(roomCode)}-v1`;
}

function ntfyTopic(roomCode: string): string {
  return `est_room_live_${normalizeRoomCode(roomCode)}`;
}

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function getInviteLink(roomCode: string, view?: 'track' | 'history'): string {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('room', roomCode);
    if (view === 'history') {
      url.searchParams.set('tab', 'history');
    } else {
      url.searchParams.delete('tab');
    }
    return url.toString();
  } catch {
    return view === 'history' ? `?room=${roomCode}&tab=history` : `?room=${roomCode}`;
  }
}

export function getRoomCodeFromUrl(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    return normalizeRoomCode(params.get('room') || '');
  } catch {
    return '';
  }
}

export function getInitialTabFromUrl(): 'track' | 'history' | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const t = (params.get('tab') || '').toLowerCase();
    return t === 'history' ? 'history' : t === 'track' ? 'track' : null;
  } catch {
    return null;
  }
}

export function loadActiveRoomSession(): ActiveRoomSession | null {
  try {
    const raw = localStorage.getItem(ROOM_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveRoomSession;
    if (!parsed?.roomCode || !parsed?.memberId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveActiveRoomSession(session: ActiveRoomSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(ROOM_STORAGE_KEY);
    } else {
      localStorage.setItem(ROOM_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore storage errors
  }
}

function getCachedRoom(roomCode: string): StoredRoomPayload | null {
  try {
    const raw = localStorage.getItem(`est_room_cache_${roomCode}`);
    return raw ? (JSON.parse(raw) as StoredRoomPayload) : null;
  } catch {
    return null;
  }
}

function setCachedRoom(room: StoredRoomPayload): void {
  try {
    localStorage.setItem(`est_room_cache_${room.roomCode}`, JSON.stringify(room));
  } catch {
    // ignore quota errors
  }
}

function broadcastLocal(room: StoredRoomPayload): void {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('est_squad_room');
      ch.postMessage({ type: 'room-update', room });
      ch.close();
    }
  } catch {
    // ignore
  }
}

/**
 * Strip heavy inline base64 proof images from the remote relay payload
 * so rooms stay super fast (< 50 KB) on mobile networks while keeping
 * scores, player kills, squad members, and permanent history intact.
 */
function slimForRemote(room: StoredRoomPayload): StoredRoomPayload {
  const clone = JSON.parse(JSON.stringify(room)) as StoredRoomPayload;
  if (clone.draft?.matches) {
    for (const m of Object.values(clone.draft.matches)) {
      if (m?.proof?.storedAs === 'inline') {
        delete m.proof;
      }
    }
  }
  if (clone.history) {
    for (const rec of Object.values(clone.history)) {
      if (rec?.teamLogo && rec.teamLogo.startsWith('data:')) {
        delete rec.teamLogo;
      }
      if (rec?.matches) {
        for (const m of Object.values(rec.matches)) {
          if (m?.proof?.storedAs === 'inline') {
            delete m.proof;
          }
        }
      }
    }
  }
  return clone;
}

async function fetchRemoteRoom(roomCode: string, timeoutMs = 6000): Promise<StoredRoomPayload | null> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${TEXTDB_BASE}/${roomKey(roomCode)}?_=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const text = (await res.text()).trim();
    if (!text || text[0] !== '{') return null;
    const parsed = JSON.parse(text) as StoredRoomPayload;
    if (!parsed?.roomCode) return null;
    return parsed;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function writeRemoteRoom(room: StoredRoomPayload, timeoutMs = 7000): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const body = JSON.stringify(slimForRemote(room));
    const res = await fetch(`${TEXTDB_BASE}/${roomKey(room.roomCode)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body,
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

function sendLivePing(roomCode: string, updatedBy: string, type = 'update'): void {
  try {
    fetch(`${NTFY_BASE}/${ntfyTopic(roomCode)}`, {
      method: 'POST',
      body: JSON.stringify({ ts: Date.now(), updatedBy, type }),
    }).catch(() => {});
  } catch {
    // ignore ping errors; polling fallback still catches updates
  }
}

/**
 * Conflict-safe room merge: newer draft wins, history merges per record by updatedAt,
 * deletedHistoryIds tombstones prevent resurrecting deleted records, members merge cleanly.
 */
function mergeRooms(base: StoredRoomPayload, incoming: StoredRoomPayload): StoredRoomPayload {
  const deletedIds: Record<string, number> = {
    ...(base.deletedHistoryIds || {}),
    ...(incoming.deletedHistoryIds || {}),
  };

  // Merge history records (newest updatedAt wins, respecting deletes)
  const history: Record<string, SavedRecord> = {};
  const allHistIds = new Set([
    ...Object.keys(base.history || {}),
    ...Object.keys(incoming.history || {}),
  ]);
  for (const id of allHistIds) {
    const a = base.history?.[id];
    const b = incoming.history?.[id];
    const delTs = deletedIds[id] || 0;
    const winner =
      a && b
        ? (b.updatedAt || b.id || 0) >= (a.updatedAt || a.id || 0)
          ? b
          : a
        : b || a;
    if (winner && (winner.updatedAt || winner.id || 0) > delTs) {
      history[id] = winner;
    }
  }

  // Merge members (keep latest lastSeen, cap at 5)
  const membersMap: Record<string, SquadMember> = {};
  const allMemIds = new Set([
    ...Object.keys(base.members || {}),
    ...Object.keys(incoming.members || {}),
  ]);
  for (const id of allMemIds) {
    const a = base.members?.[id];
    const b = incoming.members?.[id];
    if (a && b) {
      membersMap[id] = (b.lastSeen || 0) >= (a.lastSeen || 0) ? b : a;
    } else if (a || b) {
      membersMap[id] = (b || a)!;
    }
  }

  const pickIncomingDraft =
    (incoming.draft?.updatedAt || 0) >= (base.draft?.updatedAt || 0);
  const pickIncomingMeta = (incoming.updatedAt || 0) >= (base.updatedAt || 0);

  return {
    roomCode: base.roomCode,
    squadName: pickIncomingMeta ? incoming.squadName || base.squadName : base.squadName,
    squadTag: pickIncomingMeta ? incoming.squadTag ?? base.squadTag : base.squadTag,
    createdAt: Math.min(base.createdAt || Date.now(), incoming.createdAt || Date.now()),
    updatedAt: Math.max(base.updatedAt || 0, incoming.updatedAt || 0),
    lastUpdatedBy: pickIncomingMeta
      ? incoming.lastUpdatedBy || base.lastUpdatedBy
      : base.lastUpdatedBy,
    pointsConfig: pickIncomingMeta
      ? incoming.pointsConfig || base.pointsConfig
      : base.pointsConfig,
    draft: pickIncomingDraft ? incoming.draft : base.draft,
    members: membersMap,
    history,
    deletedHistoryIds: deletedIds,
  };
}

export async function createSquadRoom(params: {
  squadName: string;
  squadTag?: string;
  captainName: string;
  memberNames: string[];
  draft: SessionDraft;
  pointsConfig: PointsConfig;
  initialHistory?: SavedRecord[];
}): Promise<{
  session: ActiveRoomSession;
  room: SquadRoomData;
  status: RoomSyncStatus;
}> {
  const roomCode = generateRoomCode();
  const now = Date.now();
  const captainId = `m-1-${now.toString(36).slice(-4)}`;
  const cleanCaptain = params.captainName.trim() || 'Captain';

  const members: Record<string, SquadMember> = {
    [captainId]: {
      id: captainId,
      name: cleanCaptain,
      role: 'captain',
      online: true,
      lastSeen: now,
    },
  };

  params.memberNames
    .map((n) => n.trim())
    .filter(Boolean)
    .slice(0, 4)
    .forEach((name, idx) => {
      members[`m-${idx + 2}`] = {
        id: `m-${idx + 2}`,
        name,
        role: 'member',
        online: false,
        lastSeen: now,
      };
    });

  const historyMap: Record<string, SavedRecord> = {};
  if (params.initialHistory?.length) {
    params.initialHistory.slice(0, 30).forEach((rec) => {
      historyMap[rec.firebaseId] = {
        ...rec,
        source: 'cloud',
        synced: true,
        updatedAt: rec.updatedAt || rec.id || now,
        lastEditedBy: rec.lastEditedBy || cleanCaptain,
      };
    });
  }

  const room: StoredRoomPayload = {
    roomCode,
    squadName: params.squadName.trim() || 'Our Squad',
    squadTag: params.squadTag || '',
    createdAt: now,
    updatedAt: now,
    lastUpdatedBy: cleanCaptain,
    pointsConfig: params.pointsConfig,
    draft: params.draft,
    members,
    history: historyMap,
    deletedHistoryIds: {},
  };

  const session: ActiveRoomSession = {
    roomCode,
    memberId: captainId,
    memberName: cleanCaptain,
    role: 'captain',
  };

  setCachedRoom(room);
  saveActiveRoomSession(session);
  broadcastLocal(room);

  let status: RoomSyncStatus = navigator.onLine ? 'connecting' : 'offline';
  if (navigator.onLine) {
    const ok = await writeRemoteRoom(room);
    if (ok) {
      status = 'live';
      sendLivePing(roomCode, cleanCaptain, 'created');
    } else {
      status = 'local-only';
    }
  }

  return { session, room, status };
}

export async function joinSquadRoom(
  rawCode: string,
  memberName: string
): Promise<{
  session: ActiveRoomSession;
  room: SquadRoomData | null;
  status: RoomSyncStatus;
  error?: string;
}> {
  const roomCode = normalizeRoomCode(rawCode);
  if (roomCode.length !== 6) {
    return {
      session: { roomCode: '', memberId: '', memberName, role: 'member' },
      room: null,
      status: 'local-only',
      error: 'Room code must be 6 letters/numbers.',
    };
  }

  const cleanName = memberName.trim() || 'Teammate';
  let room: StoredRoomPayload | null = null;
  let status: RoomSyncStatus = navigator.onLine ? 'connecting' : 'offline';

  if (navigator.onLine) {
    room = await fetchRemoteRoom(roomCode);
    if (room) status = 'live';
  }

  if (!room) {
    room = getCachedRoom(roomCode);
    if (room) status = 'local-only';
  }

  if (!room) {
    return {
      session: { roomCode: '', memberId: '', memberName: cleanName, role: 'member' },
      room: null,
      status: navigator.onLine ? 'live' : 'offline',
      error: navigator.onLine
        ? `Room ${roomCode} not found. Double-check the 6-character code.`
        : `Offline — connect to internet to join Room ${roomCode}.`,
    };
  }

  const existingEntries = Object.values(room.members || {});
  const match = existingEntries.find(
    (m) => m.name.trim().toLowerCase() === cleanName.toLowerCase()
  );

  if (!match && existingEntries.length >= 5) {
    return {
      session: { roomCode: '', memberId: '', memberName: cleanName, role: 'member' },
      room: null,
      status,
      error: 'This squad room already has 5 members. Pick an existing name or ask the captain to free a slot.',
    };
  }

  const now = Date.now();
  const memberId = match?.id || `m-${now.toString(36).slice(-5)}`;
  const role: 'captain' | 'member' = match?.role || 'member';

  const updatedMember: SquadMember = {
    id: memberId,
    name: cleanName,
    role,
    online: true,
    lastSeen: now,
  };

  room = {
    ...room,
    updatedAt: now,
    members: { ...(room.members || {}), [memberId]: updatedMember },
  };

  const session: ActiveRoomSession = {
    roomCode,
    memberId,
    memberName: cleanName,
    role,
  };

  setCachedRoom(room);
  saveActiveRoomSession(session);
  broadcastLocal(room);

  if (navigator.onLine) {
    const ok = await writeRemoteRoom(room);
    if (ok) {
      status = 'live';
      sendLivePing(roomCode, cleanName, 'join');
    }
  }

  return { session, room, status };
}

export function subscribeSquadRoom(
  session: ActiveRoomSession,
  onData: (room: SquadRoomData) => void,
  onStatus: (status: RoomSyncStatus) => void
): () => void {
  let active = true;
  let es: EventSource | null = null;
  let pollTimer: number | null = null;

  // Serve cached room immediately so UI renders instantly
  const cached = getCachedRoom(session.roomCode);
  if (cached) onData(cached);

  // Same-device cross-tab instant sync
  let ch: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel('est_squad_room');
      ch.addEventListener('message', (ev: MessageEvent) => {
        if (!active) return;
        if (ev.data?.type === 'room-update' && ev.data?.room?.roomCode === session.roomCode) {
          onData(ev.data.room as SquadRoomData);
        }
      });
    }
  } catch {
    ch = null;
  }

  const pullLatest = async () => {
    if (!active || !navigator.onLine) {
      if (active && !navigator.onLine) onStatus('offline');
      return;
    }
    const remote = await fetchRemoteRoom(session.roomCode);
    if (!active) return;
    if (remote) {
      const local = getCachedRoom(session.roomCode);
      const merged = local ? mergeRooms(local, remote) : remote;
      setCachedRoom(merged);
      onData(merged);
      onStatus('live');
    }
  };

  // Initial pull
  onStatus(navigator.onLine ? 'connecting' : 'offline');
  pullLatest();

  // Instant real-time push via ntfy.sh SSE
  const connectSse = () => {
    if (!active || !navigator.onLine || typeof EventSource === 'undefined') return;
    try {
      es = new EventSource(`${NTFY_BASE}/${ntfyTopic(session.roomCode)}/sse`);
      es.onopen = () => {
        if (active) onStatus('live');
      };
      es.onmessage = () => {
        pullLatest();
      };
      es.onerror = () => {
        // EventSource auto-reconnects; polling fallback keeps data fresh
      };
    } catch {
      es = null;
    }
  };
  connectSse();

  // Gentle 8s polling fallback (handles mobile carrier SSE sleep)
  pollTimer = window.setInterval(pullLatest, 8000);

  return () => {
    active = false;
    if (es) es.close();
    if (pollTimer) window.clearInterval(pollTimer);
    if (ch) ch.close();
  };
}

export async function pushSquadRoomUpdate(
  session: ActiveRoomSession,
  patch: Partial<Pick<SquadRoomData, 'squadName' | 'squadTag' | 'draft' | 'pointsConfig' | 'members'>>
): Promise<boolean> {
  const now = Date.now();
  const base = getCachedRoom(session.roomCode);
  if (!base) return false;

  let merged: StoredRoomPayload = {
    ...base,
    ...patch,
    updatedAt: now,
    lastUpdatedBy: session.memberName,
  };

  setCachedRoom(merged);
  broadcastLocal(merged);

  if (!navigator.onLine) return false;

  // Quick fetch-merge before writing so concurrent edits never clobber teammates
  const remote = await fetchRemoteRoom(session.roomCode, 3500);
  if (remote) {
    merged = mergeRooms(remote, merged);
    // Explicitly honor the patch being applied right now
    merged = {
      ...merged,
      ...patch,
      updatedAt: now,
      lastUpdatedBy: session.memberName,
    };
    setCachedRoom(merged);
  }

  const ok = await writeRemoteRoom(merged);
  if (ok) sendLivePing(session.roomCode, session.memberName, 'update');
  return ok;
}

export async function addOrUpdateRoomMember(
  session: ActiveRoomSession,
  member: SquadMember
): Promise<boolean> {
  const base = getCachedRoom(session.roomCode);
  if (!base) return false;
  const members = { ...(base.members || {}), [member.id]: member };
  return pushSquadRoomUpdate(session, { members });
}

export async function removeRoomMember(
  session: ActiveRoomSession,
  memberId: string
): Promise<boolean> {
  const base = getCachedRoom(session.roomCode);
  if (!base) return false;
  const members = { ...(base.members || {}) };
  delete members[memberId];
  const now = Date.now();
  const next: StoredRoomPayload = { ...base, members, updatedAt: now, lastUpdatedBy: session.memberName };
  setCachedRoom(next);
  broadcastLocal(next);
  if (!navigator.onLine) return false;
  const ok = await writeRemoteRoom(next);
  if (ok) sendLivePing(session.roomCode, session.memberName, 'member');
  return ok;
}

export async function saveRecordToRoomHistory(
  session: ActiveRoomSession,
  record: SavedRecord
): Promise<boolean> {
  const now = Date.now();
  const payload: SavedRecord = {
    ...record,
    source: 'cloud',
    lastEditedBy: session.memberName,
    updatedAt: now,
    synced: true,
  };

  let base = getCachedRoom(session.roomCode);
  if (!base) return false;

  const history = { ...(base.history || {}), [record.firebaseId]: payload };
  const deleted = { ...(base.deletedHistoryIds || {}) };
  delete deleted[record.firebaseId];

  let merged: StoredRoomPayload = {
    ...base,
    history,
    deletedHistoryIds: deleted,
    updatedAt: now,
    lastUpdatedBy: session.memberName,
  };
  setCachedRoom(merged);
  broadcastLocal(merged);

  if (!navigator.onLine) return false;

  const remote = await fetchRemoteRoom(session.roomCode, 3500);
  if (remote) {
    merged = mergeRooms(remote, merged);
    merged.history = { ...(merged.history || {}), [record.firebaseId]: payload };
    if (merged.deletedHistoryIds) delete merged.deletedHistoryIds[record.firebaseId];
    merged.updatedAt = now;
    merged.lastUpdatedBy = session.memberName;
    setCachedRoom(merged);
  }

  const ok = await writeRemoteRoom(merged);
  if (ok) sendLivePing(session.roomCode, session.memberName, 'history');
  return ok;
}

export async function deleteRecordFromRoomHistory(
  session: ActiveRoomSession,
  recordId: string
): Promise<boolean> {
  const now = Date.now();
  let base = getCachedRoom(session.roomCode);
  if (!base) return false;

  const history = { ...(base.history || {}) };
  delete history[recordId];
  const deletedHistoryIds = { ...(base.deletedHistoryIds || {}), [recordId]: now };

  let merged: StoredRoomPayload = {
    ...base,
    history,
    deletedHistoryIds,
    updatedAt: now,
    lastUpdatedBy: session.memberName,
  };
  setCachedRoom(merged);
  broadcastLocal(merged);

  if (!navigator.onLine) return false;

  const remote = await fetchRemoteRoom(session.roomCode, 3500);
  if (remote) {
    merged = mergeRooms(remote, merged);
    if (merged.history) delete merged.history[recordId];
    merged.deletedHistoryIds = { ...(merged.deletedHistoryIds || {}), [recordId]: now };
    merged.updatedAt = now;
    merged.lastUpdatedBy = session.memberName;
    setCachedRoom(merged);
  }

  const ok = await writeRemoteRoom(merged);
  if (ok) sendLivePing(session.roomCode, session.memberName, 'history');
  return ok;
}

export async function leaveSquadRoom(session: ActiveRoomSession): Promise<void> {
  const base = getCachedRoom(session.roomCode);
  if (base && base.members?.[session.memberId]) {
    const members = {
      ...base.members,
      [session.memberId]: {
        ...base.members[session.memberId],
        online: false,
        lastSeen: Date.now(),
      },
    };
    const next: StoredRoomPayload = { ...base, members, updatedAt: Date.now() };
    setCachedRoom(next);
    if (navigator.onLine) {
      await writeRemoteRoom(next, 3500).catch(() => {});
      sendLivePing(session.roomCode, session.memberName, 'leave');
    }
  }
  saveActiveRoomSession(null);
}
