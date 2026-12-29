import type { ExtractedPlayer, OcrConfidence } from './types';

export interface ParsedOcrScore {
  placement: number;
  lobbySize?: number;
  kills: number;
  players: ExtractedPlayer[];
  confidence: number;
  confidenceLevel: OcrConfidence;
  warnings: string[];
}

const NOISE_WORDS = new Set([
  'booyah', 'rank', 'kills', 'kill', 'eliminations', 'elimination', 'elim', 'elims',
  'damage', 'dmg', 'score', 'total', 'team', 'squad', 'player', 'players', 'name',
  'match', 'round', 'result', 'results', 'victory', 'defeat', 'eliminated', 'time',
  'survived', 'survival', 'headshot', 'headshots', 'revives', 'revival', 'assists',
  'place', 'position', 'classic', 'ranked', 'br-ranked', 'bermuda', 'purgatory',
  'kalahari', 'alpine', 'nexterra', 'free', 'fire', 'back', 'next', 'share',
  'report', 'like', 'likes', 'mvp', 'rating', 'waiting', 'ready', 'lobby',
  'suggestions', 'gold', 'medal', 'surpassed', 'knockdown', 'streak',
]);

function clampPlacement(val: number): number {
  if (!Number.isFinite(val)) return 0;
  const n = Math.floor(val);
  return n >= 1 && n <= 12 ? n : 0;
}

function cleanOcrText(raw: string): string {
  return raw
    .replace(/\r/g, '\n')
    .replace(/[|¦]/g, ' ')
    .replace(/[“”„]/g, '"')
    .replace(/[’‘]/g, "'")
    .replace(/\u00a0/g, ' ');
}

/**
 * Parses Free Fire placement strings including:
 * - "#1/15", "#3/16", "#2 / 12", "1/15", "#12/20", "#4/48"
 * - "BOOYAH!", "B00YAH"
 * - "RANK #3", "PLACE 4", "TOP 2", "1st", "2nd", "3rd"
 */
export function parsePlacementBadge(text: string): {
  value: number;
  lobbySize?: number;
  score: number;
} {
  const upper = text.toUpperCase().replace(/\s+/g, ' ').trim();

  // 1. Free Fire BR-Ranked / Custom Room format: "#1/15", "1 / 15", "#3/12", "#4/48"
  const slashMatch = upper.match(/#?\s*(1[0-2]|[1-9])\s*\/\s*(1[2-9]|[2-5][0-9])\b/);
  if (slashMatch) {
    return {
      value: clampPlacement(Number(slashMatch[1])),
      lobbySize: Number(slashMatch[2]),
      score: 96,
    };
  }

  // Handle slight OCR misread of "/" as "7" or "l" or "I" when followed by 12..50 (e.g. "#1I15")
  const slashFuzzy = upper.match(/#\s*(1[0-2]|[1-9])\s*[IL1|]\s*(1[2-9]|2[0-9]|48|50)\b/);
  if (slashFuzzy) {
    return {
      value: clampPlacement(Number(slashFuzzy[1])),
      lobbySize: Number(slashFuzzy[2]),
      score: 84,
    };
  }

  // 2. BOOYAH! variants (OCR often reads O as 0)
  if (/\bB[O0]{2}Y[A4]H\b/.test(upper) || /\bBOOYAH\b/.test(upper) || /\bV[I1]CT[O0]RY\b/.test(upper)) {
    const explicitNonFirst = upper.match(/(?:#|RANK|PLACE|POS)\s*[:\-]?\s*([2-9]|1[0-2])(?:\s*\/\s*\d{2}|\b)/);
    if (!explicitNonFirst) {
      return { value: 1, score: 92 };
    }
  }

  // 3. "RANK #3", "RANK: 3", "PLACE 4", "POSITION 5", "TOP 2", "ELIMINATED #6"
  const rankLabelMatch = upper.match(
    /(?:RANK|PLACE|PLACEMENT|POSITION|POS|TOP|ELIMINATED|FINISHED)\s*[:#\-]?\s*(1[0-2]|[1-9])(?:ST|ND|RD|TH)?\b/
  );
  if (rankLabelMatch) {
    return { value: clampPlacement(Number(rankLabelMatch[1])), score: 86 };
  }

  // 4. Standalone "#3" or "#11" (must NOT be attached to letters like "#YOGIT" or "#NE")
  const hashMatch = upper.match(/(?:^|[\s(])#\s*(1[0-2]|[1-9])(?=$|[\s)/])/);
  if (hashMatch) {
    return { value: clampPlacement(Number(hashMatch[1])), score: 80 };
  }

  // 5. Ordinal "1st", "2nd", "3rd", "4th" .. "12th"
  const ordMatch = upper.match(/\b(1[0-2]|[1-9])\s*(?:ST|ND|RD|TH)\b/);
  if (ordMatch) {
    return { value: clampPlacement(Number(ordMatch[1])), score: 74 };
  }

  return { value: 0, score: 0 };
}

function extractPlayerRows(text: string): ExtractedPlayer[] {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const players: ExtractedPlayer[] = [];
  const seenNames = new Set<string>();

  for (const line of lines) {
    if (/\b(total|team|squad|placement|rank|booyah|eliminated|lobby|damage\s+dealt|surpassed)\b/i.test(line)) {
      continue;
    }

    // Match rows like:
    // "#YOGIT 24 7 9266 2 16'09"
    // "DRS.RAGHAV- 10 4 5615"
    // "RexOP 6 2450"
    // "1. Nova 4"
    const m = line.match(
      /^(?:\d{1,2}[.)]\s*)?([#A-Za-z][A-Za-z0-9_.\-~#]{1,20})\s+(?:[:\-]?\s*)?(?:KILLS?\s*[:\-]?\s*)?(\d{1,2})(?:\s+(?:\d{1,5}|KILLS?|ELIMS?|DMG).*)?$/i
    );
    if (!m) continue;

    const name = m[1].trim();
    const kills = Number(m[2]);
    const lower = name.toLowerCase().replace(/^#/, '');

    if (NOISE_WORDS.has(lower)) continue;
    if (seenNames.has(lower)) continue;
    if (!Number.isFinite(kills) || kills < 0 || kills > 45) continue;
    if (lower.length < 2) continue;

    seenNames.add(lower);
    players.push({ name, kills });
    if (players.length >= 5) break;
  }

  return players;
}

function extractKills(text: string, players: ExtractedPlayer[]): { value: number; score: number } {
  const upper = text.toUpperCase();

  // 1. Explicit "TOTAL KILLS: 14" / "TEAM KILLS 14" / "TEAM ELIMINATIONS: 14"
  const totalKillMatch = upper.match(
    /(?:TOTAL|TEAM|SQUAD)\s+(?:KILLS?|ELIMINATIONS?|ELIMS?)\s*[:\-]?\s*(\d{1,2})\b/
  );
  if (totalKillMatch) {
    const val = Number(totalKillMatch[1]);
    if (val >= 0 && val <= 99) return { value: val, score: 94 };
  }

  // 2. "KILLS: 14" / "ELIMINATIONS: 14" / "ELIMS 12"
  const labelFirstMatch = upper.match(
    /(?:ELIMINATIONS?|ELIMS?|KILLS?|K\.?O\.?)\s*[:\-=]?\s*(\d{1,2})\b/
  );
  if (labelFirstMatch) {
    const val = Number(labelFirstMatch[1]);
    if (val >= 0 && val <= 99) return { value: val, score: 85 };
  }

  // 3. "14 KILLS" / "14 ELIMINATIONS"
  const valueFirstMatch = upper.match(
    /\b(\d{1,2})\s*(?:TOTAL\s+)?(?:ELIMINATIONS?|ELIMS?|KILLS?)\b/
  );
  if (valueFirstMatch) {
    const val = Number(valueFirstMatch[1]);
    if (val >= 0 && val <= 99) return { value: val, score: 85 };
  }

  // 4. Sum of detected per-player rows
  if (players.length >= 2) {
    const sum = players.reduce((acc, p) => acc + p.kills, 0);
    if (sum >= 0 && sum <= 99) {
      return { value: sum, score: 78 };
    }
  }

  return { value: 0, score: 0 };
}

/**
 * Pure, unit-tested parser that extracts Free Fire placement (#1/15, #3/12, BOOYAH),
 * total kills (explicit label OR sum of K-column player rows), and player names/kills.
 */
export function parseMatchOcrText(rawText: string): ParsedOcrScore {
  const cleaned = cleanOcrText(rawText || '');
  const warnings: string[] = [];

  const placementRes = parsePlacementBadge(cleaned);
  const players = extractPlayerRows(cleaned);
  const killsRes = extractKills(cleaned, players);

  const playerSum = players.reduce((acc, p) => acc + p.kills, 0);
  if (players.length >= 2 && killsRes.score >= 85 && Math.abs(playerSum - killsRes.value) > 0) {
    warnings.push(
      `Detected player kills sum to ${playerSum}, while total kills reads ${killsRes.value}. Please double-check.`
    );
  }

  let confidence = 0;
  if (placementRes.value > 0 && killsRes.score > 0) {
    confidence = Math.round(placementRes.score * 0.52 + killsRes.score * 0.48);
  } else if (placementRes.value > 0) {
    confidence = Math.round(placementRes.score * 0.5);
    warnings.push('Could not detect total eliminations reliably — please enter kills manually.');
  } else if (killsRes.score > 0) {
    confidence = Math.round(killsRes.score * 0.48);
    warnings.push('Could not detect team placement reliably — please choose placement manually.');
  } else {
    confidence = 15;
    warnings.push('Low OCR readability — please verify placement and kills manually.');
  }

  const confidenceLevel: OcrConfidence =
    confidence >= 80 ? 'high' : confidence >= 55 ? 'medium' : 'low';

  return {
    placement: placementRes.value,
    lobbySize: placementRes.lobbySize,
    kills: killsRes.value,
    players,
    confidence,
    confidenceLevel,
    warnings,
  };
}
