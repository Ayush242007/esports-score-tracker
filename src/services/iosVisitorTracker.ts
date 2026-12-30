/**
 * iOS-Only Transparent Visitor & Activity Tracker
 * -----------------------------------------------
 * Imported ONLY by `src/main-ios.tsx` (never bundled into the main web app
 * or the Android APK). Uses the same zero-setup relay backend as Squad Room:
 *
 * 1. Persistent snapshot: https://textdb.dev/api/data/<SNAPSHOT_KEY>
 * 2. Live push & short-term log: https://ntfy.sh/<NTFY_TOPIC>
 *
 * Privacy-first:
 * - No IP addresses, geolocation, contacts, cookies, or covert fingerprinting.
 * - Only stores the name voluntarily entered by the visitor (or their typed
 *   Squad Name / Room Member Name), a random browser ID, basic device label
 *   (e.g. "iPhone · Home Screen"), visit count, and timestamps.
 */

const TEXTDB_BASE = 'https://textdb.dev/api/data';
const NTFY_BASE = 'https://ntfy.sh';

// Unique keys dedicated solely to the iOS edition visitor tracker
const SNAPSHOT_KEY = 'est-ios-visitors-v1-k9m4p2';
const NTFY_TOPIC = 'est_ios_visits_live_k9m4p2';

const LS_VISITOR_ID = 'est_ios_visitor_id_v1';
const LS_VISITOR_NAME = 'est_ios_visitor_name_v1';
const LS_NAME_PROMPTED = 'est_ios_name_prompted_v1';
const LS_SESSION_COUNTED = 'est_ios_session_counted_v1';
const LS_CACHE = 'est_ios_visitors_cache_v1';

const MAX_STORED_VISITORS = 250;
export const ACTIVE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes

export interface IosVisitorRecord {
  id: string;
  displayName: string;
  squadName: string;
  roomCode: string;
  device: string;
  installMode: 'pwa' | 'web';
  visits: number;
  firstSeen: number;
  lastSeen: number;
  clearedAt?: number;
}

interface SnapshotPayload {
  visitors: Record<string, IosVisitorRecord>;
  clearedAt: number;
  updatedAt: number;
}

function safeGet(key: string, storage: Storage = localStorage): string {
  try {
    return storage.getItem(key) || '';
  } catch {
    return '';
  }
}

function safeSet(key: string, value: string, storage: Storage = localStorage): void {
  try {
    storage.setItem(key, value);
  } catch {
    // ignore quota / private-mode errors
  }
}

export function getOrCreateVisitorId(): string {
  let id = safeGet(LS_VISITOR_ID);
  if (id && id.length >= 8) return id;
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  id = `ios_${rand}`;
  safeSet(LS_VISITOR_ID, id);
  return id;
}

export function getSavedVisitorName(): string {
  return safeGet(LS_VISITOR_NAME).trim().slice(0, 32);
}

export function setSavedVisitorName(name: string): string {
  const clean = name.trim().slice(0, 32);
  safeSet(LS_VISITOR_NAME, clean);
  safeSet(LS_NAME_PROMPTED, '1');
  return clean;
}

export function hasBeenPromptedForName(): boolean {
  return safeGet(LS_NAME_PROMPTED) === '1';
}

export function markNamePrompted(): void {
  safeSet(LS_NAME_PROMPTED, '1');
}

export function detectInstallMode(): 'pwa' | 'web' {
  if (typeof window === 'undefined') return 'web';
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return Boolean(nav.standalone) || window.matchMedia?.('(display-mode: standalone)').matches
    ? 'pwa'
    : 'web';
}

export function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Unknown Device';
  const ua = navigator.userAgent || '';
  const mode = detectInstallMode() === 'pwa' ? 'Home Screen' : 'Browser';

  let os = 'Web';
  if (/iPhone/i.test(ua)) {
    os = 'iPhone';
  } else if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) {
    os = 'iPad';
  } else if (/Android/i.test(ua)) {
    os = 'Android';
  } else if (/Mac OS X|Macintosh/i.test(ua)) {
    os = 'Mac';
  } else if (/Windows/i.test(ua)) {
    os = 'Windows';
  } else if (/Linux/i.test(ua)) {
    os = 'Linux';
  }

  let browser = '';
  if (detectInstallMode() === 'web') {
    if (/CriOS|Chrome/i.test(ua) && !/Edg/i.test(ua)) browser = 'Chrome';
    else if (/FxiOS|Firefox/i.test(ua)) browser = 'Firefox';
    else if (/EdgiOS|Edg/i.test(ua)) browser = 'Edge';
    else if (/Safari/i.test(ua)) browser = 'Safari';
  }

  return browser ? `${os} · ${browser}` : `${os} · ${mode}`;
}

export function readAppIdentity(): {
  squadName: string;
  roomMemberName: string;
  roomCode: string;
} {
  let squadName = '';
  let roomMemberName = '';
  let roomCode = '';

  try {
    const rawSettings = localStorage.getItem('est_settings_v2');
    const rawTeams = localStorage.getItem('est_teams_v2');
    const activeTeamId = rawSettings ? JSON.parse(rawSettings)?.activeTeamId : '';
    const teams = rawTeams ? JSON.parse(rawTeams) : [];
    if (Array.isArray(teams) && teams.length > 0) {
      const active = teams.find((t: { id?: string }) => t?.id === activeTeamId) || teams[0];
      if (typeof active?.name === 'string') {
        squadName = active.name.trim().slice(0, 32);
      }
    }
  } catch {
    // ignore parse errors
  }

  try {
    const rawRoom = localStorage.getItem('est_active_squad_room_v1');
    if (rawRoom) {
      const parsed = JSON.parse(rawRoom) as { memberName?: string; roomCode?: string };
      if (typeof parsed?.memberName === 'string') {
        roomMemberName = parsed.memberName.trim().slice(0, 32);
      }
      if (typeof parsed?.roomCode === 'string') {
        roomCode = parsed.roomCode.trim().toUpperCase().slice(0, 6);
      }
    }
  } catch {
    // ignore parse errors
  }

  return { squadName, roomMemberName, roomCode };
}

export function buildLocalVisitorRecord(incrementVisit: boolean): IosVisitorRecord {
  const id = getOrCreateVisitorId();
  const explicitName = getSavedVisitorName();
  const { squadName, roomMemberName, roomCode } = readAppIdentity();
  const now = Date.now();

  const cached = loadCachedSnapshot();
  const prev = cached.visitors[id];

  let visits = prev?.visits || 0;
  if (incrementVisit) {
    const alreadyCountedThisTab = safeGet(LS_SESSION_COUNTED, sessionStorage) === '1';
    if (!alreadyCountedThisTab || visits === 0) {
      visits += 1;
      safeSet(LS_SESSION_COUNTED, '1', sessionStorage);
    }
  } else if (visits === 0) {
    visits = 1;
  }

  const displayName = explicitName || roomMemberName || squadName || 'Guest';

  return {
    id,
    displayName,
    squadName,
    roomCode,
    device: detectDeviceLabel(),
    installMode: detectInstallMode(),
    visits,
    firstSeen: prev?.firstSeen ? Math.min(prev.firstSeen, now) : now,
    lastSeen: now,
  };
}

function emptySnapshot(): SnapshotPayload {
  return { visitors: {}, clearedAt: 0, updatedAt: 0 };
}

export function loadCachedSnapshot(): SnapshotPayload {
  try {
    const raw = localStorage.getItem(LS_CACHE);
    if (!raw) return emptySnapshot();
    const parsed = JSON.parse(raw) as SnapshotPayload;
    return {
      visitors: parsed?.visitors && typeof parsed.visitors === 'object' ? parsed.visitors : {},
      clearedAt: Number(parsed?.clearedAt) || 0,
      updatedAt: Number(parsed?.updatedAt) || 0,
    };
  } catch {
    return emptySnapshot();
  }
}

function saveCachedSnapshot(snap: SnapshotPayload): void {
  try {
    localStorage.setItem(LS_CACHE, JSON.stringify(snap));
  } catch {
    // ignore quota errors
  }
}

function mergeVisitor(existing: IosVisitorRecord | undefined, incoming: IosVisitorRecord): IosVisitorRecord {
  if (!existing) return incoming;
  const newer = incoming.lastSeen >= existing.lastSeen ? incoming : existing;
  const older = newer === incoming ? existing : incoming;
  const displayName =
    newer.displayName && newer.displayName !== 'Guest'
      ? newer.displayName
      : older.displayName || 'Guest';

  return {
    id: incoming.id,
    displayName,
    squadName: newer.squadName || older.squadName || '',
    roomCode: newer.roomCode || older.roomCode || '',
    device: newer.device || older.device || 'Unknown Device',
    installMode: newer.installMode || older.installMode || 'web',
    visits: Math.max(existing.visits || 0, incoming.visits || 0),
    firstSeen: Math.min(existing.firstSeen || incoming.firstSeen, incoming.firstSeen || existing.firstSeen),
    lastSeen: Math.max(existing.lastSeen || 0, incoming.lastSeen || 0),
  };
}

function pruneVisitors(map: Record<string, IosVisitorRecord>, clearedAt: number): Record<string, IosVisitorRecord> {
  const entries = Object.values(map)
    .filter((v) => v && typeof v.id === 'string' && v.lastSeen > clearedAt)
    .sort((a, b) => b.lastSeen - a.lastSeen)
    .slice(0, MAX_STORED_VISITORS);

  const out: Record<string, IosVisitorRecord> = {};
  for (const v of entries) out[v.id] = v;
  return out;
}

async function fetchSnapshot(timeoutMs = 6000): Promise<SnapshotPayload | null> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${TEXTDB_BASE}/${SNAPSHOT_KEY}?_=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const text = (await res.text()).trim();
    if (!text || text[0] !== '{') return null;
    const parsed = JSON.parse(text) as Partial<SnapshotPayload>;
    return {
      visitors: parsed?.visitors && typeof parsed.visitors === 'object' ? parsed.visitors : {},
      clearedAt: Number(parsed?.clearedAt) || 0,
      updatedAt: Number(parsed?.updatedAt) || 0,
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function writeSnapshot(snap: SnapshotPayload, timeoutMs = 7000): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${TEXTDB_BASE}/${SNAPSHOT_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(snap),
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

async function publishLiveEvent(record: IosVisitorRecord): Promise<void> {
  try {
    await fetch(`${NTFY_BASE}/${NTFY_TOPIC}`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ type: 'visit', record }),
    });
  } catch {
    // non-fatal
  }
}

async function fetchRecentNtfyEvents(timeoutMs = 5000): Promise<IosVisitorRecord[]> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${NTFY_BASE}/${NTFY_TOPIC}/json?poll=1&since=all`, {
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok) return [];
    const text = await res.text();
    const out: IosVisitorRecord[] = [];
    for (const line of text.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const envelope = JSON.parse(trimmed) as { event?: string; message?: string };
        if (envelope.event !== 'message' || !envelope.message) continue;
        const payload = JSON.parse(envelope.message) as { type?: string; record?: IosVisitorRecord };
        if (payload.type === 'visit' && payload.record?.id) {
          out.push(payload.record);
        }
      } catch {
        // skip malformed lines
      }
    }
    return out;
  } catch {
    return [];
  } finally {
    window.clearTimeout(timer);
  }
}

export async function reportIosVisit(incrementVisit: boolean): Promise<IosVisitorRecord> {
  const localRec = buildLocalVisitorRecord(incrementVisit);

  // Save locally immediately so rapid updates never lose state
  const localSnap = loadCachedSnapshot();
  localSnap.visitors[localRec.id] = mergeVisitor(localSnap.visitors[localRec.id], localRec);
  localSnap.updatedAt = Date.now();
  saveCachedSnapshot(localSnap);

  // Fire live event so any open Owner Dashboard sees this visitor in <1s
  void publishLiveEvent(localSnap.visitors[localRec.id]);

  // Merge into permanent snapshot on textdb.dev
  const remote = (await fetchSnapshot()) || emptySnapshot();
  const mergedCleared = Math.max(remote.clearedAt, localSnap.clearedAt);
  const mergedMap: Record<string, IosVisitorRecord> = { ...remote.visitors };
  mergedMap[localRec.id] = mergeVisitor(mergedMap[localRec.id], localSnap.visitors[localRec.id]);

  const nextSnap: SnapshotPayload = {
    visitors: pruneVisitors(mergedMap, mergedCleared),
    clearedAt: mergedCleared,
    updatedAt: Date.now(),
  };

  saveCachedSnapshot(nextSnap);
  await writeSnapshot(nextSnap);
  return nextSnap.visitors[localRec.id] || localRec;
}

export async function fetchAllIosVisitors(): Promise<{
  visitors: IosVisitorRecord[];
  updatedAt: number;
}> {
  const [remote, ntfyEvents] = await Promise.all([fetchSnapshot(), fetchRecentNtfyEvents()]);
  const cached = loadCachedSnapshot();

  const clearedAt = Math.max(remote?.clearedAt || 0, cached.clearedAt || 0);
  const merged: Record<string, IosVisitorRecord> = {};

  for (const source of [cached.visitors, remote?.visitors || {}]) {
    for (const [id, rec] of Object.entries(source)) {
      if (rec && rec.id) merged[id] = mergeVisitor(merged[id], rec);
    }
  }
  for (const rec of ntfyEvents) {
    if (rec && rec.id) merged[rec.id] = mergeVisitor(merged[rec.id], rec);
  }

  const pruned = pruneVisitors(merged, clearedAt);
  const snap: SnapshotPayload = {
    visitors: pruned,
    clearedAt,
    updatedAt: Date.now(),
  };
  saveCachedSnapshot(snap);

  return {
    visitors: Object.values(pruned).sort((a, b) => b.lastSeen - a.lastSeen),
    updatedAt: snap.updatedAt,
  };
}

export async function deleteIosVisitor(visitorId: string): Promise<IosVisitorRecord[]> {
  const remote = (await fetchSnapshot()) || loadCachedSnapshot();
  const nextMap = { ...remote.visitors };
  delete nextMap[visitorId];
  const snap: SnapshotPayload = {
    visitors: pruneVisitors(nextMap, remote.clearedAt),
    clearedAt: remote.clearedAt,
    updatedAt: Date.now(),
  };
  saveCachedSnapshot(snap);
  await writeSnapshot(snap);
  return Object.values(snap.visitors).sort((a, b) => b.lastSeen - a.lastSeen);
}

export async function clearAllIosVisitors(): Promise<void> {
  const now = Date.now();
  const snap: SnapshotPayload = {
    visitors: {},
    clearedAt: now,
    updatedAt: now,
  };
  saveCachedSnapshot(snap);
  await writeSnapshot(snap);
}

export function subscribeIosVisitors(
  onVisitor: (record: IosVisitorRecord) => void
): () => void {
  if (typeof EventSource === 'undefined') return () => {};
  let es: EventSource | null = null;
  try {
    es = new EventSource(`${NTFY_BASE}/${NTFY_TOPIC}/sse`);
    es.onmessage = (ev) => {
      try {
        const envelope = JSON.parse(ev.data) as { event?: string; message?: string };
        if (envelope.event !== 'message' || !envelope.message) return;
        const payload = JSON.parse(envelope.message) as { type?: string; record?: IosVisitorRecord };
        if (payload.type === 'visit' && payload.record?.id) {
          onVisitor(payload.record);
        }
      } catch {
        // ignore malformed event
      }
    };
  } catch {
    return () => {};
  }
  return () => {
    try {
      es?.close();
    } catch {
      // ignore
    }
  };
}

export function getOwnerTrackerLink(): string {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('tracker', '1');
    url.hash = '';
    return url.toString();
  } catch {
    return '?tracker=1';
  }
}

export function shouldOpenTrackerFromUrl(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('tracker') === '1') return true;
    return window.location.hash.toLowerCase() === '#tracker';
  } catch {
    return false;
  }
}

export function exportVisitorsCsv(visitors: IosVisitorRecord[]): void {
  const header = [
    'Name',
    'Squad Name',
    'Room Code',
    'Device',
    'Mode',
    'Visits',
    'First Seen',
    'Last Seen',
  ];
  const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = visitors.map((v) => [
    esc(v.displayName),
    esc(v.squadName),
    esc(v.roomCode),
    esc(v.device),
    esc(v.installMode === 'pwa' ? 'Home Screen' : 'Browser'),
    esc(v.visits),
    esc(new Date(v.firstSeen).toLocaleString()),
    esc(new Date(v.lastSeen).toLocaleString()),
  ]);
  const csv = [header.map(esc).join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ios-visitors-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
