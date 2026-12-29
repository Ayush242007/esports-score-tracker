import type { AppSettings, SavedRecord, SessionDraft, TeamProfile } from '../types';
import {
  createDefaultTeam,
  createEmptyMatchesMap,
  DEFAULT_POINTS_CONFIG,
  getTodayIso,
} from '../utils/scoring';

const KEYS = {
  SETTINGS: 'est_settings_v2',
  TEAMS: 'est_teams_v2',
  DRAFT: 'est_draft_v2',
  LOCAL_RECORDS: 'est_local_records_v2',
  PENDING_SYNC: 'est_pending_sync_v2',
} as const;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadTeams(): TeamProfile[] {
  const teams = readJson<TeamProfile[]>(KEYS.TEAMS, []);
  if (!Array.isArray(teams) || teams.length === 0) {
    const def = createDefaultTeam();
    writeJson(KEYS.TEAMS, [def]);
    return [def];
  }
  return teams;
}

export function saveTeams(teams: TeamProfile[]): void {
  writeJson(KEYS.TEAMS, teams);
}

export function loadSettings(): AppSettings {
  const teams = loadTeams();
  const saved = readJson<Partial<AppSettings>>(KEYS.SETTINGS, {});
  const activeTeamId =
    saved.activeTeamId && teams.some((t) => t.id === saved.activeTeamId)
      ? saved.activeTeamId
      : teams[0].id;

  return {
    activeTeamId,
    pointsConfig: saved.pointsConfig?.placementPoints
      ? {
          ...DEFAULT_POINTS_CONFIG,
          ...saved.pointsConfig,
          placementPoints: {
            ...DEFAULT_POINTS_CONFIG.placementPoints,
            ...saved.pointsConfig.placementPoints,
          },
        }
      : { ...DEFAULT_POINTS_CONFIG, placementPoints: { ...DEFAULT_POINTS_CONFIG.placementPoints } },
    soundEnabled: saved.soundEnabled !== undefined ? saved.soundEnabled : true,
    ocrEngine: saved.ocrEngine === 'vision' ? 'vision' : 'tesseract',
    autoAdvanceAfterOcr:
      saved.autoAdvanceAfterOcr !== undefined ? saved.autoAdvanceAfterOcr : true,
  };
}

export function saveSettings(settings: AppSettings): void {
  writeJson(KEYS.SETTINGS, settings);
}

export function loadDraft(matchCount: number, activeTeamId: string): SessionDraft {
  const saved = readJson<Partial<SessionDraft> | null>(KEYS.DRAFT, null);
  const matches = createEmptyMatchesMap(matchCount);
  if (saved?.matches) {
    for (let i = 1; i <= matchCount; i++) {
      const m = saved.matches[i];
      if (m) {
        matches[i] = {
          matchNumber: i,
          placement: Number(m.placement) || 0,
          kills: Math.max(0, Math.floor(Number(m.kills) || 0)),
          playerKills: m.playerKills,
          proof: m.proof,
        };
      }
    }
  }

  return {
    sessionName: saved?.sessionName ?? 'Evening Scrims',
    sessionDate: saved?.sessionDate ?? getTodayIso(),
    lobbyTime: saved?.lobbyTime ?? '',
    teamId: saved?.teamId ?? activeTeamId,
    matches,
    updatedAt: saved?.updatedAt ?? Date.now(),
  };
}

export function saveDraft(draft: SessionDraft): boolean {
  return writeJson(KEYS.DRAFT, { ...draft, updatedAt: Date.now() });
}

export function clearDraft(matchCount: number, activeTeamId: string): SessionDraft {
  const fresh: SessionDraft = {
    sessionName: 'Evening Scrims',
    sessionDate: getTodayIso(),
    lobbyTime: '',
    teamId: activeTeamId,
    matches: createEmptyMatchesMap(matchCount),
    updatedAt: Date.now(),
  };
  writeJson(KEYS.DRAFT, fresh);
  return fresh;
}

export function loadLocalRecords(): SavedRecord[] {
  const list = readJson<SavedRecord[]>(KEYS.LOCAL_RECORDS, []);
  return Array.isArray(list) ? list : [];
}

export function saveLocalRecords(records: SavedRecord[]): boolean {
  // Trim proof inline thumbnails only if localStorage quota gets tight
  if (writeJson(KEYS.LOCAL_RECORDS, records)) return true;
  const slim = records.map((r) => ({
    ...r,
    matches: Object.fromEntries(
      Object.entries(r.matches || {}).map(([k, m]) => [
        k,
        m.proof?.storedAs === 'inline' ? { ...m, proof: undefined } : m,
      ])
    ),
  }));
  return writeJson(KEYS.LOCAL_RECORDS, slim);
}

export function loadPendingSyncQueue(): SavedRecord[] {
  const list = readJson<SavedRecord[]>(KEYS.PENDING_SYNC, []);
  return Array.isArray(list) ? list : [];
}

export function savePendingSyncQueue(queue: SavedRecord[]): void {
  writeJson(KEYS.PENDING_SYNC, queue);
}

export function clearAllLocalData(): void {
  Object.values(KEYS).forEach((k) => {
    try {
      localStorage.removeItem(k);
    } catch {
      // ignore
    }
  });
}
