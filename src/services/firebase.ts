import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAnalytics, isSupported as isAnalyticsSupported, logEvent, type Analytics } from 'firebase/analytics';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  getDatabase,
  onValue,
  push,
  ref,
  remove,
  set,
  type Database,
  type Unsubscribe,
} from 'firebase/database';
import {
  getDownloadURL,
  getStorage,
  ref as storageRef,
  uploadString,
  type FirebaseStorage,
} from 'firebase/storage';
import type { AppSettings, LegacyFirebaseRecord, SavedRecord, TeamProfile } from '../types';
import { normalizeLegacyRecord } from '../utils/scoring';

// Reuse the existing Firebase project config so legacy cloud history stays intact.
// Environment variables override these defaults when building with a custom .env file.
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

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Database | null = null;
let storage: FirebaseStorage | null = null;
let analytics: Analytics | null = null;
let analyticsReady = false;

function initFirebase() {
  if (app) return;
  try {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getDatabase(app);
    storage = getStorage(app);

    if (typeof window !== 'undefined' && !analyticsReady) {
      analyticsReady = true;
      isAnalyticsSupported()
        .then((supported) => {
          if (supported && app) {
            analytics = getAnalytics(app);
          }
        })
        .catch(() => {});
    }
  } catch {
    // App gracefully runs in offline/local mode if Firebase init fails
  }
}

initFirebase();

export function trackEvent(name: string, params?: Record<string, string | number | boolean>): void {
  try {
    if (analytics) {
      logEvent(analytics, name, params);
    }
  } catch {
    // Analytics must never interrupt UX
  }
}

// ---------- Auth ----------

export function subscribeToAuth(cb: (user: User | null) => void): () => void {
  if (!auth) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(auth, cb);
}

export async function signInWithGoogle(): Promise<User> {
  if (!auth) throw new Error('Firebase Auth unavailable');
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  trackEvent('sign_in', { method: 'google' });
  return cred.user;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  if (!auth) throw new Error('Firebase Auth unavailable');
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  trackEvent('sign_in', { method: 'email' });
  return cred.user;
}

export async function signUpWithEmail(email: string, password: string, displayName?: string): Promise<User> {
  if (!auth) throw new Error('Firebase Auth unavailable');
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (displayName?.trim()) {
    await updateProfile(cred.user, { displayName: displayName.trim() }).catch(() => {});
  }
  trackEvent('sign_up', { method: 'email' });
  return cred.user;
}

export async function logoutUser(): Promise<void> {
  if (!auth) return;
  await signOut(auth);
}

export function getFirebaseErrorMessage(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const map: Record<string, string> = {
    'auth/invalid-credential': 'Incorrect email or password.',
    'auth/user-not-found': 'No account found with this email.',
    'auth/wrong-password': 'Incorrect password.',
    'auth/email-already-in-use': 'An account already exists with this email.',
    'auth/weak-password': 'Password must be at least 6 characters.',
    'auth/invalid-email': 'Please enter a valid email address.',
    'auth/popup-closed-by-user': 'Sign-in popup was closed.',
    'auth/unauthorized-domain': 'Add this domain in Firebase Console → Auth → Authorized domains.',
    'auth/operation-not-allowed': 'Enable this sign-in provider in Firebase Console → Authentication.',
    'PERMISSION_DENIED': 'Database rules blocked this request. Saved locally instead.',
  };
  if (map[code]) return map[code];
  const msg = (err as { message?: string })?.message || 'Cloud operation failed.';
  if (msg.toLowerCase().includes('permission_denied')) {
    return 'Database rules blocked access. Using local storage safely.';
  }
  return msg;
}

// ---------- Records ----------

function stripUndefined<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

export function subscribeUserRecords(
  uid: string,
  onData: (records: SavedRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!db) {
    onData([]);
    return () => {};
  }
  const recordsRef = ref(db, `users/${uid}/records`);
  return onValue(
    recordsRef,
    (snapshot) => {
      const val = snapshot.val() as Record<string, SavedRecord> | null;
      const list: SavedRecord[] = [];
      if (val) {
        for (const [firebaseId, item] of Object.entries(val)) {
          list.push({
            ...item,
            firebaseId,
            source: 'cloud',
            ownerUid: uid,
            synced: true,
          });
        }
      }
      list.sort((a, b) => (b.id || 0) - (a.id || 0));
      onData(list);
    },
    (err) => {
      onError?.(err);
    }
  );
}

/**
 * Backward-compatible listener for the legacy `/matches` RTDB node used by the old single-file app.
 * Fails silently if security rules restrict `/matches` so there are never console errors.
 */
export function subscribeLegacyRecords(onData: (records: SavedRecord[]) => void): Unsubscribe {
  if (!db) {
    onData([]);
    return () => {};
  }
  const legacyRef = ref(db, 'matches');
  return onValue(
    legacyRef,
    (snapshot) => {
      const val = snapshot.val() as Record<string, LegacyFirebaseRecord> | null;
      const list: SavedRecord[] = [];
      if (val) {
        for (const [firebaseId, raw] of Object.entries(val)) {
          if (raw && typeof raw === 'object' && raw.matches) {
            list.push(normalizeLegacyRecord(firebaseId, raw));
          }
        }
      }
      list.sort((a, b) => (b.id || 0) - (a.id || 0));
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export async function saveRecordToCloud(uid: string, record: SavedRecord): Promise<string> {
  if (!db) throw new Error('Database unavailable');
  const recordsRef = ref(db, `users/${uid}/records`);
  const payload = stripUndefined({
    ...record,
    source: 'cloud' as const,
    ownerUid: uid,
    synced: true,
    updatedAt: Date.now(),
  });
  const newRef = await push(recordsRef, payload);
  trackEvent('match_saved', {
    total_score: record.total,
    match_count: record.matchCount,
    booyahs: record.booyahs,
  });
  return newRef.key || record.firebaseId;
}

export async function deleteRecordFromCloud(
  uid: string | null,
  record: SavedRecord
): Promise<void> {
  if (!db) throw new Error('Database unavailable');
  if (record.source === 'legacy') {
    await remove(ref(db, `matches/${record.firebaseId}`));
    return;
  }
  if (!uid) throw new Error('Not signed in');
  await remove(ref(db, `users/${uid}/records/${record.firebaseId}`));
}

export async function restoreRecordToCloud(uid: string | null, record: SavedRecord): Promise<void> {
  if (!db) return;
  const payload = stripUndefined(record);
  if (record.source === 'legacy') {
    const legacyPayload = {
      id: record.id,
      saveDate: record.saveDate,
      lobbyTime: record.lobbyTime,
      total: String(record.total),
      matches: Object.fromEntries(
        Object.entries(record.matches).map(([k, m]) => [
          k,
          { placement: String(m.placement), kills: String(m.kills) },
        ])
      ),
    };
    await set(ref(db, `matches/${record.firebaseId}`), legacyPayload);
    return;
  }
  if (!uid) return;
  await set(ref(db, `users/${uid}/records/${record.firebaseId}`), payload);
}

// ---------- Teams & Settings Sync ----------

export async function saveTeamsToCloud(uid: string, teams: TeamProfile[]): Promise<void> {
  if (!db) return;
  const map: Record<string, TeamProfile> = {};
  for (const t of teams) {
    map[t.id] = stripUndefined(t);
  }
  await set(ref(db, `users/${uid}/teams`), map);
}

export function subscribeUserTeams(
  uid: string,
  onData: (teams: TeamProfile[]) => void
): Unsubscribe {
  if (!db) return () => {};
  return onValue(
    ref(db, `users/${uid}/teams`),
    (snap) => {
      const val = snap.val() as Record<string, TeamProfile> | null;
      if (!val) return;
      const list = Object.values(val).filter((t) => t && t.id && t.name);
      if (list.length > 0) onData(list);
    },
    () => {}
  );
}

export async function saveSettingsToCloud(uid: string, settings: AppSettings): Promise<void> {
  if (!db) return;
  await set(ref(db, `users/${uid}/settings`), stripUndefined(settings));
}

export function subscribeUserSettings(
  uid: string,
  onData: (settings: Partial<AppSettings>) => void
): Unsubscribe {
  if (!db) return () => {};
  return onValue(
    ref(db, `users/${uid}/settings`),
    (snap) => {
      const val = snap.val() as Partial<AppSettings> | null;
      if (val) onData(val);
    },
    () => {}
  );
}

// ---------- Proof Screenshot Upload (Storage with inline fallback) ----------

export async function uploadProofScreenshot(
  uid: string | null,
  hash: string,
  dataUrl: string
): Promise<{ url: string; storedAs: 'storage' | 'inline' }> {
  if (!uid || !storage) {
    return { url: dataUrl, storedAs: 'inline' };
  }
  try {
    const path = `users/${uid}/proofs/${hash.slice(0, 24)}.jpg`;
    const sRef = storageRef(storage, path);
    await uploadString(sRef, dataUrl, 'data_url', { contentType: 'image/jpeg' });
    const url = await getDownloadURL(sRef);
    return { url, storedAs: 'storage' };
  } catch {
    // Graceful fallback: never break scoring if Storage rules/bucket aren't configured
    return { url: dataUrl, storedAs: 'inline' };
  }
}

export async function saveLegacyMatchDirect(record: SavedRecord): Promise<string> {
  if (!db) throw new Error('Database unavailable');
  const legacyPayload = {
    id: record.id,
    saveDate: record.saveDate,
    lobbyTime: record.lobbyTime,
    total: String(record.total),
    matches: Object.fromEntries(
      Object.entries(record.matches).map(([k, m]) => [
        k,
        { placement: String(m.placement), kills: String(m.kills) },
      ])
    ),
  };
  const newRef = await push(ref(db, 'matches'), legacyPayload);
  trackEvent('match_saved', {
    total_score: record.total,
    match_count: record.matchCount,
    mode: 'legacy_guest',
  });
  return newRef.key || record.firebaseId;
}
