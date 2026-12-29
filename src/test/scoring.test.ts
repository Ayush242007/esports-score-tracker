import { describe, expect, it } from 'vitest';
import {
  buildLeaderboard,
  calculateMatchScore,
  calculateSessionTotals,
  computePlayerStats,
  DEFAULT_POINTS_CONFIG,
  formatOrdinal,
  normalizeLegacyRecord,
} from '../utils/scoring';
import type { SavedRecord } from '../types';

describe('calculateMatchScore', () => {
  it('calculates Booyah (1st) + kills accurately', () => {
    const res = calculateMatchScore({ matchNumber: 1, placement: 1, kills: 9 }, DEFAULT_POINTS_CONFIG);
    expect(res.placementPoints).toBe(12);
    expect(res.killPoints).toBe(9);
    expect(res.totalPoints).toBe(21);
    expect(res.isBooyah).toBe(true);
    expect(res.hasData).toBe(true);
  });

  it('gives 0 placement points for 11th, 12th, and unset', () => {
    expect(calculateMatchScore({ matchNumber: 1, placement: 11, kills: 2 }, DEFAULT_POINTS_CONFIG).totalPoints).toBe(2);
    expect(calculateMatchScore({ matchNumber: 2, placement: 12, kills: 3 }, DEFAULT_POINTS_CONFIG).totalPoints).toBe(3);
    expect(calculateMatchScore({ matchNumber: 3, placement: 0, kills: 0 }, DEFAULT_POINTS_CONFIG).hasData).toBe(false);
  });

  it('respects custom kill point multiplier and custom placement table', () => {
    const custom = {
      id: 'custom',
      name: 'Custom',
      matchCount: 4,
      killPoints: 2,
      placementPoints: { 1: 15, 2: 10, 3: 8, 4: 6, 5: 4, 6: 2, 7: 0, 8: 0, 9: 0, 10: 0, 11: 0, 12: 0 },
    };
    const res = calculateMatchScore({ matchNumber: 1, placement: 2, kills: 5 }, custom);
    expect(res.placementPoints).toBe(10);
    expect(res.killPoints).toBe(10);
    expect(res.totalPoints).toBe(20);
  });
});

describe('calculateSessionTotals', () => {
  it('sums matches, booyahs, average placement, and best match', () => {
    const totals = calculateSessionTotals(
      {
        1: { matchNumber: 1, placement: 1, kills: 10 }, // 22
        2: { matchNumber: 2, placement: 3, kills: 6 },  // 14
        3: { matchNumber: 3, placement: 5, kills: 4 },  // 10
        4: { matchNumber: 4, placement: 0, kills: 0 },
        5: { matchNumber: 5, placement: 0, kills: 0 },
        6: { matchNumber: 6, placement: 0, kills: 0 },
      },
      DEFAULT_POINTS_CONFIG
    );
    expect(totals.playedCount).toBe(3);
    expect(totals.grandTotal).toBe(46);
    expect(totals.placementTotal).toBe(26);
    expect(totals.killTotal).toBe(20);
    expect(totals.booyahs).toBe(1);
    expect(totals.avgPlacement).toBe(3);
    expect(totals.bestMatch?.matchNumber).toBe(1);
  });
});

describe('normalizeLegacyRecord', () => {
  it('parses old RTDB matches structure accurately', () => {
    const rec = normalizeLegacyRecord('-Nx123', {
      id: 1700000000000,
      saveDate: '11/14/2023 10:00 PM',
      lobbyTime: '21:30',
      total: '50',
      matches: {
        '1': { placement: '1', kills: '8' },
        '2': { placement: '2', kills: '5' },
        '3': { placement: '10', kills: '1' },
      },
    });
    expect(rec.source).toBe('legacy');
    expect(rec.total).toBe(20 + 14 + 2);
    expect(rec.booyahs).toBe(1);
    expect(rec.matches[1].placement).toBe(1);
    expect(rec.matches[1].kills).toBe(8);
  });
});

describe('buildLeaderboard', () => {
  it('applies tie-breakers: total pts -> booyahs -> kills -> avg placement', () => {
    const base: Omit<SavedRecord, 'firebaseId' | 'teamName' | 'matches' | 'total'> = {
      id: 1,
      saveDate: 'now',
      sessionName: 'Cup',
      sessionDate: '2026-12-29',
      lobbyTime: '18:00',
      teamId: 't',
      placementTotal: 0,
      killTotal: 0,
      booyahs: 0,
      matchCount: 2,
      pointsConfigSnapshot: { ...DEFAULT_POINTS_CONFIG, matchCount: 2 },
      source: 'local',
    };

    const records: SavedRecord[] = [
      {
        ...base,
        firebaseId: 'a',
        teamName: 'Bravo',
        total: 20,
        matches: {
          1: { matchNumber: 1, placement: 2, kills: 11 }, // 9 + 11 = 20
        },
      },
      {
        ...base,
        firebaseId: 'b',
        teamName: 'Alpha',
        total: 20,
        matches: {
          1: { matchNumber: 1, placement: 1, kills: 8 }, // 12 + 8 = 20 (1 booyah wins tie!)
        },
      },
    ];

    const board = buildLeaderboard(records);
    expect(board[0].teamName).toBe('Alpha');
    expect(board[1].teamName).toBe('Bravo');
    expect(board[0].rank).toBe(1);
    expect(board[1].rank).toBe(2);
  });
});

describe('computePlayerStats', () => {
  it('aggregates kills across matches and marks MVP', () => {
    const rec: SavedRecord = {
      firebaseId: 'r1',
      id: 1,
      saveDate: 'now',
      sessionName: 'S1',
      sessionDate: '2026-12-29',
      lobbyTime: '18:00',
      teamId: 't1',
      teamName: 'Squad A',
      total: 30,
      placementTotal: 12,
      killTotal: 18,
      booyahs: 1,
      matchCount: 2,
      pointsConfigSnapshot: { ...DEFAULT_POINTS_CONFIG, matchCount: 2 },
      source: 'local',
      matches: {
        1: {
          matchNumber: 1,
          placement: 1,
          kills: 10,
          playerKills: [
            { playerId: 'p1', name: 'Rex', kills: 6 },
            { playerId: 'p2', name: 'Nova', kills: 4 },
          ],
        },
        2: {
          matchNumber: 2,
          placement: 4,
          kills: 8,
          playerKills: [
            { playerId: 'p1', name: 'Rex', kills: 5 },
            { playerId: 'p2', name: 'Nova', kills: 3 },
          ],
        },
      },
    };
    const stats = computePlayerStats([rec]);
    expect(stats[0].name).toBe('Rex');
    expect(stats[0].totalKills).toBe(11);
    expect(stats[0].avgKills).toBe(5.5);
    expect(stats[0].isMvp).toBe(true);
    expect(stats[1].isMvp).toBe(false);
  });
});

describe('formatOrdinal', () => {
  it('formats 1st, 2nd, 3rd, 4th, 11th, 12th properly', () => {
    expect(formatOrdinal(1)).toBe('1st');
    expect(formatOrdinal(2)).toBe('2nd');
    expect(formatOrdinal(3)).toBe('3rd');
    expect(formatOrdinal(4)).toBe('4th');
    expect(formatOrdinal(11)).toBe('11th');
    expect(formatOrdinal(12)).toBe('12th');
  });
});
