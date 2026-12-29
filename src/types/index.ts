export interface PointsConfig {
  id: string;
  name: string;
  matchCount: number; // 1–12
  killPoints: number; // default 1
  placementPoints: Record<number, number>; // 1..12
}

export interface PlayerKillEntry {
  playerId: string;
  name: string;
  kills: number;
}

export interface MatchProof {
  url: string; // Firebase Storage URL or compressed data URL
  hash: string; // SHA-256 hex digest for duplicate detection
  fileName?: string;
  storedAs: 'storage' | 'inline';
  uploadedAt: number;
}

export interface MatchEntry {
  matchNumber: number;
  placement: number; // 0 = unset, 1..12 = rank
  kills: number;
  playerKills?: PlayerKillEntry[];
  proof?: MatchProof;
}

export interface TeamProfile {
  id: string;
  name: string;
  tag: string;
  logoUrl?: string; // compressed data URL or Storage URL
  players: [string, string, string, string]; // 4 main players
  substitute: string;
  createdAt: number;
  updatedAt: number;
}

export interface SavedRecord {
  firebaseId: string;
  id: number; // timestamp ms
  saveDate: string;
  sessionName: string;
  sessionDate: string; // YYYY-MM-DD
  lobbyTime: string; // HH:mm
  teamId: string;
  teamName: string;
  teamTag?: string;
  teamLogo?: string;
  total: number;
  placementTotal: number;
  killTotal: number;
  booyahs: number;
  matchCount: number;
  pointsConfigSnapshot: PointsConfig;
  matches: Record<number, MatchEntry>;
  source: 'cloud' | 'local' | 'legacy';
  ownerUid?: string;
  synced?: boolean;
  updatedAt?: number;
  lastEditedBy?: string;
}

export interface LegacyFirebaseRecord {
  id?: number;
  saveDate?: string;
  lobbyTime?: string;
  total?: string | number;
  matches?: Record<string, { placement?: string | number; kills?: string | number }>;
}

export interface AppSettings {
  activeTeamId: string;
  pointsConfig: PointsConfig;
  soundEnabled: boolean;
  ocrEngine: 'tesseract' | 'vision';
  autoAdvanceAfterOcr: boolean;
}

export interface SessionDraft {
  sessionName: string;
  sessionDate: string;
  lobbyTime: string;
  teamId: string;
  matches: Record<number, MatchEntry>;
  updatedAt: number;
}

export interface MatchBreakdown {
  matchNumber: number;
  placement: number;
  kills: number;
  placementPoints: number;
  killPoints: number;
  totalPoints: number;
  isBooyah: boolean;
  hasData: boolean;
}

export interface SessionTotals {
  matches: MatchBreakdown[];
  playedCount: number;
  placementTotal: number;
  killTotal: number;
  totalKills: number;
  grandTotal: number;
  booyahs: number;
  avgPlacement: number;
  bestMatch: MatchBreakdown | null;
}

export interface PlayerStat {
  name: string;
  totalKills: number;
  matchesPlayed: number;
  avgKills: number;
  bestMatchKills: number;
  isMvp: boolean;
}

export interface LeaderboardRow {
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
  avgPlacement: number;
  rank: number;
}

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastMessage {
  id: string;
  type: ToastType;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  duration?: number;
}

export type NavTab = 'track' | 'history' | 'stats' | 'board' | 'settings';

export interface SquadMember {
  id: string;
  name: string;
  role: 'captain' | 'member';
  online?: boolean;
  lastSeen?: number;
}

export interface SquadRoomData {
  roomCode: string;
  squadName: string;
  squadTag?: string;
  createdAt: number;
  updatedAt: number;
  lastUpdatedBy: string;
  pointsConfig: PointsConfig;
  draft: SessionDraft;
  members: Record<string, SquadMember>; // up to 5 members
  history?: Record<string, SavedRecord>; // permanent shared history — view/edit anytime
}

