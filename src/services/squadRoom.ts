import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getDatabase,
  onDisconnect,
  onValue,
  ref,
  remove,
  set,
  update,
  get,
  type Database,
  type Unsubscribe,
} from 'firebase/database';
import type { PointsConfig, SessionDraft, SquadMember, SquadRoomData } from '../types';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyCBt7i9mvwCWLjuvNTJj5SZKmS8pdWjDzQ',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'xyrex-esp.firebaseapp.com',
  databaseURL:
    import.meta.env.VITE_FIREBASE_DATABASE_URL ||
    'https://xyrex-esp-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'xyrex-esp',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'xyrex-esp.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '1075375453640',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:1075375453640:web:f92c15c9212c8d82a37cfd',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-04XH478WBL',
};

const ROOM_STORAGE_KEY = 'est_active_squad_room_v1';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

let cachedApp: FirebaseApp | null = null;
let cachedDb: Database | null = null;

function getDb(): Database | null {
  try {
    if (!cachedDb) {
      cachedApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
      cachedDb = getDatabase(cachedApp);
    }
    return cachedDb;
  } catch {
    return null;
  }
}

export type RoomSyncStatus = 'live' | 'connecting' | 'local-only' | 'permission-blocked' | 'offline';

export interface ActiveRoomSession {
  roomCode: string;
  memberId: string;
  memberName: string;
  role: 'captain' | 'member';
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

function stripUndefined<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

function getChannel(): BroadcastChannel | null {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      return new BroadcastChannel('est_squad_room');
    }
  } catch {
    // ignore
  }
  return null;
}

export async function createSquadRoom(params: {
  squadName: string;
  squadTag?: string;
  captainName: string;
  memberNames: string[]; // up to 4 additional members (5 total)
  draft: SessionDraft;
  pointsConfig: PointsConfig;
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
      const id = `m-${idx + 2}`;
      members[id] = {
        id,
        name,
        role: 'member',
        online: false,
        lastSeen: now,
      };
    });

  const room: SquadRoomData = {
    roomCode,
    squadName: params.squadName.trim() || 'Our Squad',
    squadTag: params.squadTag || '',
    createdAt: now,
    updatedAt: now,
    lastUpdatedBy: cleanCaptain,
    pointsConfig: stripUndefined(params.pointsConfig),
    draft: stripUndefined(params.draft),
    members,
  };

  const session: ActiveRoomSession = {
    roomCode,
    memberId: captainId,
    memberName: cleanCaptain,
    role: 'captain',
  };

  const db = getDb();
  let status: RoomSyncStatus = 'local-only';

  if (db && navigator.onLine) {
    try {
      await set(ref(db, `squadRooms/${roomCode}`), stripUndefined(room));
      const presenceRef = ref(db, `squadRooms/${roomCode}/members/${captainId}/online`);
      onDisconnect(presenceRef).set(false).catch(() => {});
      status = 'live';
    } catch (err) {
      const msg = String((err as Error)?.message || '').toLowerCase();
      status = msg.includes('permission') ? 'permission-blocked' : 'local-only';
    }
  } else {
    status = navigator.onLine ? 'local-only' : 'offline';
  }

  saveActiveRoomSession(session);
  try {
    localStorage.setItem(`est_room_cache_${roomCode}`, JSON.stringify(room));
  } catch {
    // ignore
  }
  const ch = getChannel();
  ch?.postMessage({ type: 'room-update', room });
  ch?.close();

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
  const db = getDb();
  let room: SquadRoomData | null = null;
  let status: RoomSyncStatus = 'local-only';

  if (db && navigator.onLine) {
    try {
      const snap = await get(ref(db, `squadRooms/${roomCode}`));
      if (!snap.exists()) {
        return {
          session: { roomCode: '', memberId: '', memberName: cleanName, role: 'member' },
          room: null,
          status: 'live',
          error: `Room ${roomCode} not found. Double-check the code with your captain.`,
        };
      }
      room = snap.val() as SquadRoomData;
      status = 'live';
    } catch (err) {
      const msg = String((err as Error)?.message || '').toLowerCase();
      if (msg.includes('permission')) {
        return {
          session: { roomCode: '', memberId: '', memberName: cleanName, role: 'member' },
          room: null,
          status: 'permission-blocked',
          error:
            'Firebase database rules blocked room access. Ask the host to publish database.rules.json in Firebase Console.',
        };
      }
      status = 'offline';
    }
  }

  // Fallback to same-device cached room for local testing
  if (!room) {
    try {
      const cached = localStorage.getItem(`est_room_cache_${roomCode}`);
      if (cached) {
        room = JSON.parse(cached) as SquadRoomData;
        status = 'local-only';
      }
    } catch {
      // ignore
    }
  }

  if (!room) {
    return {
      session: { roomCode: '', memberId: '', memberName: cleanName, role: 'member' },
      room: null,
      status,
      error: `Could not reach Room ${roomCode}. Check internet connection and room code.`,
    };
  }

  // Match existing roster member slot by name (case-insensitive) or add up to 5 members
  const existingEntries = Object.values(room.members || {});
  const match = existingEntries.find(
    (m) => m.name.trim().toLowerCase() === cleanName.toLowerCase()
  );

  let memberId = match?.id || `m-${Date.now().toString(36).slice(-5)}`;
  let role: 'captain' | 'member' = match?.role || 'member';

  if (!match && existingEntries.length >= 5) {
    // Allow replacing an offline slot? Keep room clean at max 5 members.
    return {
      session: { roomCode: '', memberId: '', memberName: cleanName, role: 'member' },
      room: null,
      status,
      error: 'This squad room already has 5 members. Ask the captain to remove a slot or pick an existing name.',
    };
  }

  const now = Date.now();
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

  if (db && status === 'live') {
    try {
      await set(ref(db, `squadRooms/${roomCode}/members/${memberId}`), stripUndefined(updatedMember));
      onDisconnect(ref(db, `squadRooms/${roomCode}/members/${memberId}/online`))
        .set(false)
        .catch(() => {});
    } catch {
      // ignore
    }
  }

  const session: ActiveRoomSession = {
    roomCode,
    memberId,
    memberName: cleanName,
    role,
  };
  saveActiveRoomSession(session);
  try {
    localStorage.setItem(`est_room_cache_${roomCode}`, JSON.stringify(room));
  } catch {
    // ignore
  }
  const ch = getChannel();
  ch?.postMessage({ type: 'room-update', room });
  ch?.close();

  return { session, room, status };
}

export function subscribeSquadRoom(
  session: ActiveRoomSession,
  onData: (room: SquadRoomData) => void,
  onStatus: (status: RoomSyncStatus) => void
): () => void {
  const unsubs: Unsubscribe[] = [];
  const db = getDb();

  // Cross-tab instant broadcast on same device
  const ch = getChannel();
  if (ch) {
    const handler = (ev: MessageEvent) => {
      if (ev.data?.type === 'room-update' && ev.data?.room?.roomCode === session.roomCode) {
        onData(ev.data.room as SquadRoomData);
      }
    };
    ch.addEventListener('message', handler);
    unsubs.push(() => {
      ch.removeEventListener('message', handler);
      ch.close();
    });
  }

  if (db) {
    onStatus(navigator.onLine ? 'connecting' : 'offline');
    const roomRef = ref(db, `squadRooms/${session.roomCode}`);
    const unsub = onValue(
      roomRef,
      (snap) => {
        if (snap.exists()) {
          const val = snap.val() as SquadRoomData;
          onData(val);
          try {
            localStorage.setItem(`est_room_cache_${session.roomCode}`, JSON.stringify(val));
          } catch {
            // ignore
          }
          onStatus('live');
        }
      },
      (err) => {
        const msg = String(err?.message || '').toLowerCase();
        onStatus(msg.includes('permission') ? 'permission-blocked' : 'local-only');
      }
    );
    unsubs.push(unsub);

    // Mark member online
    update(ref(db, `squadRooms/${session.roomCode}/members/${session.memberId}`), {
      online: true,
      lastSeen: Date.now(),
      name: session.memberName,
    }).catch(() => {});
    onDisconnect(ref(db, `squadRooms/${session.roomCode}/members/${session.memberId}/online`))
      .set(false)
      .catch(() => {});
  } else {
    onStatus('local-only');
  }

  return () => {
    unsubs.forEach((fn) => fn());
  };
}

export async function pushSquadRoomUpdate(
  session: ActiveRoomSession,
  patch: Partial<Pick<SquadRoomData, 'squadName' | 'squadTag' | 'draft' | 'pointsConfig' | 'members'>>
): Promise<boolean> {
  const now = Date.now();
  const fullPatch = stripUndefined({
    ...patch,
    updatedAt: now,
    lastUpdatedBy: session.memberName,
  });

  // Update local cache + BroadcastChannel immediately
  try {
    const raw = localStorage.getItem(`est_room_cache_${session.roomCode}`);
    if (raw) {
      const merged = { ...(JSON.parse(raw) as SquadRoomData), ...fullPatch };
      localStorage.setItem(`est_room_cache_${session.roomCode}`, JSON.stringify(merged));
      const ch = getChannel();
      ch?.postMessage({ type: 'room-update', room: merged });
      ch?.close();
    }
  } catch {
    // ignore
  }

  const db = getDb();
  if (!db || !navigator.onLine) return false;
  try {
    await update(ref(db, `squadRooms/${session.roomCode}`), fullPatch);
    return true;
  } catch {
    return false;
  }
}

export async function addOrUpdateRoomMember(
  session: ActiveRoomSession,
  member: SquadMember
): Promise<boolean> {
  const db = getDb();
  try {
    const raw = localStorage.getItem(`est_room_cache_${session.roomCode}`);
    if (raw) {
      const parsed = JSON.parse(raw) as SquadRoomData;
      parsed.members = { ...(parsed.members || {}), [member.id]: member };
      parsed.updatedAt = Date.now();
      localStorage.setItem(`est_room_cache_${session.roomCode}`, JSON.stringify(parsed));
      const ch = getChannel();
      ch?.postMessage({ type: 'room-update', room: parsed });
      ch?.close();
    }
  } catch {
    // ignore
  }
  if (!db || !navigator.onLine) return false;
  try {
    await set(
      ref(db, `squadRooms/${session.roomCode}/members/${member.id}`),
      stripUndefined(member)
    );
    return true;
  } catch {
    return false;
  }
}

export async function removeRoomMember(
  session: ActiveRoomSession,
  memberId: string
): Promise<boolean> {
  const db = getDb();
  try {
    const raw = localStorage.getItem(`est_room_cache_${session.roomCode}`);
    if (raw) {
      const parsed = JSON.parse(raw) as SquadRoomData;
      if (parsed.members) delete parsed.members[memberId];
      parsed.updatedAt = Date.now();
      localStorage.setItem(`est_room_cache_${session.roomCode}`, JSON.stringify(parsed));
      const ch = getChannel();
      ch?.postMessage({ type: 'room-update', room: parsed });
      ch?.close();
    }
  } catch {
    // ignore
  }
  if (!db || !navigator.onLine) return false;
  try {
    await remove(ref(db, `squadRooms/${session.roomCode}/members/${memberId}`));
    return true;
  } catch {
    return false;
  }
}

export async function leaveSquadRoom(session: ActiveRoomSession): Promise<void> {
  const db = getDb();
  if (db && navigator.onLine) {
    await update(ref(db, `squadRooms/${session.roomCode}/members/${session.memberId}`), {
      online: false,
      lastSeen: Date.now(),
    }).catch(() => {});
  }
  saveActiveRoomSession(null);
}

export async function saveRecordToRoomHistory(
  session: ActiveRoomSession,
  record: import('../types').SavedRecord
): Promise<boolean> {
  const payload = stripUndefined({
    ...record,
    lastEditedBy: session.memberName,
    updatedAt: Date.now(),
    synced: true,
  });

  try {
    const raw = localStorage.getItem(`est_room_cache_${session.roomCode}`);
    if (raw) {
      const parsed = JSON.parse(raw) as SquadRoomData;
      parsed.history = { ...(parsed.history || {}), [record.firebaseId]: payload };
      parsed.updatedAt = Date.now();
      parsed.lastUpdatedBy = session.memberName;
      localStorage.setItem(`est_room_cache_${session.roomCode}`, JSON.stringify(parsed));
      const ch = getChannel();
      ch?.postMessage({ type: 'room-update', room: parsed });
      ch?.close();
    }
  } catch {
    // ignore
  }

  const db = getDb();
  if (!db || !navigator.onLine) return false;
  try {
    await set(ref(db, `squadRooms/${session.roomCode}/history/${record.firebaseId}`), payload);
    await update(ref(db, `squadRooms/${session.roomCode}`), {
      updatedAt: Date.now(),
      lastUpdatedBy: session.memberName,
    });
    return true;
  } catch {
    return false;
  }
}

export async function deleteRecordFromRoomHistory(
  session: ActiveRoomSession,
  recordId: string
): Promise<boolean> {
  try {
    const raw = localStorage.getItem(`est_room_cache_${session.roomCode}`);
    if (raw) {
      const parsed = JSON.parse(raw) as SquadRoomData;
      if (parsed.history) delete parsed.history[recordId];
      parsed.updatedAt = Date.now();
      parsed.lastUpdatedBy = session.memberName;
      localStorage.setItem(`est_room_cache_${session.roomCode}`, JSON.stringify(parsed));
      const ch = getChannel();
      ch?.postMessage({ type: 'room-update', room: parsed });
      ch?.close();
    }
  } catch {
    // ignore
  }

  const db = getDb();
  if (!db || !navigator.onLine) return false;
  try {
    await remove(ref(db, `squadRooms/${session.roomCode}/history/${recordId}`));
    return true;
  } catch {
    return false;
  }
}

export const SQUAD_ROOM_DB_RULES_SNIPPET = `{
  "rules": {
    "squadRooms": {
      ".read": false,
      ".write": false,
      "$roomCode": {
        ".read": "$roomCode.matches(/^[A-Z0-9]{6}$/)",
        ".write": "$roomCode.matches(/^[A-Z0-9]{6}$/)",
        "history": {
          "$recordId": {
            ".read": "$roomCode.matches(/^[A-Z0-9]{6}$/)",
            ".write": "$roomCode.matches(/^[A-Z0-9]{6}$/)"
          }
        }
      }
    }
  }
}`;

