import type {
  LegacyFirebaseRecord,
  LeaderboardRow,
  MatchBreakdown,
  MatchEntry,
  PlayerStat,
  PointsConfig,
  SavedRecord,
  SessionTotals,
  TeamProfile,
} from '../types';

export const WATERMARK_TEXT = 'by ayushtarani';

export const DEFAULT_PLACEMENT_POINTS: Record<number, number> = {
  1: 12,
  2: 9,
  3: 8,
  4: 7,
  5: 6,
  6: 5,
  7: 4,
  8: 3,
  9: 2,
  10: 1,
  11: 0,
  12: 0,
};

export const POINTS_PRESETS: PointsConfig[] = [
  {
    id: 'ff-classic',
    name: 'Classic FF (12-pt)',
    matchCount: 6,
    killPoints: 1,
    placementPoints: { ...DEFAULT_PLACEMENT_POINTS },
  },
  {
    id: 'ff-aggressive',
    name: 'Aggressive (10-pt)',
    matchCount: 6,
    killPoints: 2,
    placementPoints: {
      1: 10, 2: 8, 3: 6, 4: 5, 5: 4, 6: 3,
      7: 2, 8: 1, 9: 0, 10: 0, 11: 0, 12: 0,
    },
  },
  {
    id: 'ff-survival',
    name: 'Survival (15-pt)',
    matchCount: 6,
    killPoints: 1,
    placementPoints: {
      1: 15, 2: 12, 3: 10, 4: 8, 5: 6, 6: 4,
      7: 3, 8: 2, 9: 1, 10: 0, 11: 0, 12: 0,
    },
  },
];

export const DEFAULT_POINTS_CONFIG: PointsConfig = {
  id: 'ff-classic',
  name: 'Classic FF (12-pt)',
  matchCount: 6,
  killPoints: 1,
  placementPoints: { ...DEFAULT_PLACEMENT_POINTS },
};

export function createDefaultTeam(): TeamProfile {
  const now = Date.now();
  return {
    id: 'team-default',
    name: 'Alpha Squad',
    tag: 'ALP',
    players: ['Player 1', 'Player 2', 'Player 3', 'Player 4'],
    substitute: 'Sub',
    createdAt: now,
    updatedAt: now,
  };
}

export function createEmptyMatch(matchNumber: number): MatchEntry {
  return {
    matchNumber,
    placement: 0,
    kills: 0,
  };
}

export function createEmptyMatchesMap(matchCount: number): Record<number, MatchEntry> {
  const map: Record<number, MatchEntry> = {};
  for (let i = 1; i <= matchCount; i++) {
    map[i] = createEmptyMatch(i);
  }
  return map;
}

/**
 * Pure function: calculates points for a single match given a PointsConfig.
 */
export function calculateMatchScore(
  entry: Pick<MatchEntry, 'matchNumber' | 'placement' | 'kills'> | undefined,
  config: PointsConfig
): MatchBreakdown {
  const matchNumber = entry?.matchNumber ?? 0;
  const rawPlacement = Number(entry?.placement ?? 0);
  const placement = Number.isFinite(rawPlacement)
    ? Math.max(0, Math.min(12, Math.floor(rawPlacement)))
    : 0;
  const rawKills = Number(entry?.kills ?? 0);
  const kills = Number.isFinite(rawKills) ? Math.max(0, Math.floor(rawKills)) : 0;

  const placementPoints = placement > 0 ? Math.max(0, Number(config.placementPoints[placement] ?? 0)) : 0;
  const killMultiplier = Number.isFinite(config.killPoints) ? Math.max(0, config.killPoints) : 1;
  const killPoints = kills * killMultiplier;
  const totalPoints = placementPoints + killPoints;
  const hasData = placement > 0 || kills > 0;

  return {
    matchNumber,
    placement,
    kills,
    placementPoints,
    killPoints,
    totalPoints,
    isBooyah: placement === 1,
    hasData,
  };
}

/**
 * Pure function: calculates full session totals and statistics.
 */
export function calculateSessionTotals(
  matches: Record<number, MatchEntry>,
  config: PointsConfig
): SessionTotals {
  const count = Math.max(1, Math.min(12, Math.floor(config.matchCount || 6)));
  const breakdowns: MatchBreakdown[] = [];

  let placementTotal = 0;
  let killTotal = 0;
  let totalKills = 0;
  let booyahs = 0;
  let placementSum = 0;
  let placementCount = 0;
  let bestMatch: MatchBreakdown | null = null;

  for (let i = 1; i <= count; i++) {
    const entry = matches[i] ?? createEmptyMatch(i);
    const b = calculateMatchScore({ ...entry, matchNumber: i }, config);
    breakdowns.push(b);
    placementTotal += b.placementPoints;
    killTotal += b.killPoints;
    totalKills += b.kills;
    if (b.isBooyah) booyahs += 1;
    if (b.placement > 0) {
      placementSum += b.placement;
      placementCount += 1;
    }
    if (b.hasData && (!bestMatch || b.totalPoints > bestMatch.totalPoints)) {
      bestMatch = b;
    }
  }

  return {
    matches: breakdowns,
    playedCount: breakdowns.filter((m) => m.hasData).length,
    placementTotal,
    killTotal,
    totalKills,
    grandTotal: placementTotal + killTotal,
    booyahs,
    avgPlacement: placementCount > 0 ? Number((placementSum / placementCount).toFixed(2)) : 0,
    bestMatch,
  };
}

/**
 * Normalize legacy Firebase Realtime Database records from the original single-file app.
 */
export function normalizeLegacyRecord(
  firebaseId: string,
  raw: LegacyFirebaseRecord
): SavedRecord {
  const matches: Record<number, MatchEntry> = {};
  const sourceMatches = raw.matches ?? {};
  const keys = Object.keys(sourceMatches)
    .map((k) => Number(k))
    .filter((k) => Number.isFinite(k) && k >= 1 && k <= 12);
  const matchCount = Math.max(6, keys.length ? Math.max(...keys) : 6);

  for (let i = 1; i <= matchCount; i++) {
    const m = sourceMatches[String(i)];
    matches[i] = {
      matchNumber: i,
      placement: m ? Math.max(0, Math.min(12, parseInt(String(m.placement ?? 0), 10) || 0)) : 0,
      kills: m ? Math.max(0, parseInt(String(m.kills ?? 0), 10) || 0) : 0,
    };
  }

  const snapshot: PointsConfig = {
    ...DEFAULT_POINTS_CONFIG,
    matchCount,
    placementPoints: { ...DEFAULT_PLACEMENT_POINTS },
  };
  const totals = calculateSessionTotals(matches, snapshot);
  const ts = Number(raw.id) || Date.now();
  const isoDate = new Date(ts).toISOString().slice(0, 10);

  return {
    firebaseId,
    id: ts,
    saveDate: raw.saveDate || new Date(ts).toLocaleString(),
    sessionName: 'Legacy Scrims',
    sessionDate: isoDate,
    lobbyTime: raw.lobbyTime || '',
    teamId: 'legacy-team',
    teamName: 'Saved Squad',
    total: totals.grandTotal,
    placementTotal: totals.placementTotal,
    killTotal: totals.killTotal,
    booyahs: totals.booyahs,
    matchCount,
    pointsConfigSnapshot: snapshot,
    matches,
    source: 'legacy',
    synced: true,
  };
}

/**
 * Pure function: builds ranked leaderboard with tie-breakers:
 * 1. Total Points DESC
 * 2. Booyahs DESC
 * 3. Total Kills DESC
 * 4. Average Placement ASC (lower rank number is better; 0 goes last)
 */
export function buildLeaderboard(records: SavedRecord[]): LeaderboardRow[] {
  const byTeam = new Map<
    string,
    {
      teamName: string;
      teamTag?: string;
      teamLogo?: string;
      sessions: number;
      matchesPlayed: number;
      placementPoints: number;
      killPoints: number;
      totalKills: number;
      booyahs: number;
      totalPoints: number;
      placementSum: number;
      placementCount: number;
    }
  >();

  for (const r of records) {
    const key = (r.teamName || 'Unknown Team').trim().toLowerCase();
    const cfg = r.pointsConfigSnapshot || { ...DEFAULT_POINTS_CONFIG, matchCount: r.matchCount || 6 };
    const totals = calculateSessionTotals(r.matches || {}, cfg);

    let bucket = byTeam.get(key);
    if (!bucket) {
      bucket = {
        teamName: r.teamName || 'Unknown Team',
        teamTag: r.teamTag,
        teamLogo: r.teamLogo,
        sessions: 0,
        matchesPlayed: 0,
        placementPoints: 0,
        killPoints: 0,
        totalKills: 0,
        booyahs: 0,
        totalPoints: 0,
        placementSum: 0,
        placementCount: 0,
      };
      byTeam.set(key, bucket);
    }

    bucket.sessions += 1;
    bucket.matchesPlayed += totals.playedCount;
    bucket.placementPoints += totals.placementTotal;
    bucket.killPoints += totals.killTotal;
    bucket.totalKills += totals.totalKills;
    bucket.booyahs += totals.booyahs;
    bucket.totalPoints += totals.grandTotal;
    if (!bucket.teamLogo && r.teamLogo) bucket.teamLogo = r.teamLogo;
    if (!bucket.teamTag && r.teamTag) bucket.teamTag = r.teamTag;

    for (const m of totals.matches) {
      if (m.placement > 0) {
        bucket.placementSum += m.placement;
        bucket.placementCount += 1;
      }
    }
  }

  const rows: LeaderboardRow[] = Array.from(byTeam.values()).map((b) => ({
    teamName: b.teamName,
    teamTag: b.teamTag,
    teamLogo: b.teamLogo,
    sessions: b.sessions,
    matchesPlayed: b.matchesPlayed,
    placementPoints: b.placementPoints,
    killPoints: b.killPoints,
    totalKills: b.totalKills,
    booyahs: b.booyahs,
    totalPoints: b.totalPoints,
    avgPlacement: b.placementCount > 0 ? Number((b.placementSum / b.placementCount).toFixed(2)) : 0,
    rank: 0,
  }));

  rows.sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.booyahs !== a.booyahs) return b.booyahs - a.booyahs;
    if (b.totalKills !== a.totalKills) return b.totalKills - a.totalKills;
    const ap = a.avgPlacement || 999;
    const bp = b.avgPlacement || 999;
    return ap - bp;
  });

  return rows.map((row, idx) => ({ ...row, rank: idx + 1 }));
}

/**
 * Pure function: aggregates per-player kill stats across records.
 */
export function computePlayerStats(records: SavedRecord[]): PlayerStat[] {
  const map = new Map<string, { name: string; totalKills: number; matchesPlayed: number; bestMatchKills: number }>();

  for (const r of records) {
    for (const m of Object.values(r.matches || {})) {
      if (!m.playerKills?.length) continue;
      for (const pk of m.playerKills) {
        const cleanName = pk.name.trim();
        if (!cleanName) continue;
        const key = cleanName.toLowerCase();
        const kills = Math.max(0, Math.floor(Number(pk.kills) || 0));
        let entry = map.get(key);
        if (!entry) {
          entry = { name: cleanName, totalKills: 0, matchesPlayed: 0, bestMatchKills: 0 };
          map.set(key, entry);
        }
        entry.totalKills += kills;
        entry.matchesPlayed += 1;
        if (kills > entry.bestMatchKills) entry.bestMatchKills = kills;
      }
    }
  }

  const stats = Array.from(map.values())
    .map((p) => ({
      name: p.name,
      totalKills: p.totalKills,
      matchesPlayed: p.matchesPlayed,
      avgKills: p.matchesPlayed > 0 ? Number((p.totalKills / p.matchesPlayed).toFixed(2)) : 0,
      bestMatchKills: p.bestMatchKills,
      isMvp: false,
    }))
    .sort((a, b) => b.totalKills - a.totalKills || b.avgKills - a.avgKills);

  if (stats.length > 0 && stats[0].totalKills > 0) {
    stats[0].isMvp = true;
  }

  return stats;
}

export function formatOrdinal(rank: number): string {
  if (!rank || rank <= 0) return '-';
  const s = ['th', 'st', 'nd', 'rd'];
  const v = rank % 100;
  return rank + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function formatTime12h(time24?: string): string {
  if (!time24 || !time24.includes(':')) return 'Not Set';
  const [hStr, mStr] = time24.split(':');
  let hr = parseInt(hStr, 10);
  if (Number.isNaN(hr)) return time24;
  const ampm = hr >= 12 ? 'PM' : 'AM';
  hr = hr % 12 || 12;
  return `${hr}:${mStr} ${ampm}`;
}

export function getTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatSaveDate(d: Date = new Date()): string {
  return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}
