/**
 * Generates realistic Free Fire BR-Ranked style match result screenshots
 * matching the exact layout (centered #1/15 badge, RATING | NAME | K | A | DMG | REVIVAL | SURVIVAL TIME)
 * so users can immediately test single & batch OCR with the surgical ROI engine.
 */

export interface SampleMatchSpec {
  matchNumber: number;
  placement: number;
  lobbySize: number;
  teamName: string;
  players: Array<{ name: string; kills: number; assists: number; damage: number; revivals: number }>;
  mapName: string;
}

const DEFAULT_SAMPLE_SPECS: SampleMatchSpec[] = [
  {
    matchNumber: 1,
    placement: 1,
    lobbySize: 15,
    teamName: 'MY SQUAD',
    mapName: 'BERMUDA',
    players: [
      { name: '#YOGIT', kills: 24, assists: 7, damage: 9266, revivals: 2 },
      { name: 'RAGHAV', kills: 10, assists: 4, damage: 5615, revivals: 1 },
      { name: '#NE', kills: 10, assists: 17, damage: 5242, revivals: 3 },
      { name: '#SS', kills: 7, assists: 5, damage: 3166, revivals: 0 },
    ],
  },
  {
    matchNumber: 2,
    placement: 3,
    lobbySize: 15,
    teamName: 'MY SQUAD',
    mapName: 'PURGATORY',
    players: [
      { name: 'Player1', kills: 6, assists: 2, damage: 2440, revivals: 1 },
      { name: 'Player2', kills: 4, assists: 3, damage: 1810, revivals: 0 },
      { name: 'Player3', kills: 3, assists: 4, damage: 1590, revivals: 1 },
      { name: 'Player4', kills: 2, assists: 2, damage: 940, revivals: 0 },
    ],
  },
  {
    matchNumber: 3,
    placement: 2,
    lobbySize: 15,
    teamName: 'MY SQUAD',
    mapName: 'KALAHARI',
    players: [
      { name: 'Player1', kills: 8, assists: 3, damage: 3310, revivals: 1 },
      { name: 'Player2', kills: 5, assists: 4, damage: 2230, revivals: 2 },
      { name: 'Player3', kills: 4, assists: 2, damage: 1890, revivals: 0 },
      { name: 'Player4', kills: 3, assists: 5, damage: 1480, revivals: 1 },
    ],
  },
  {
    matchNumber: 4,
    placement: 5,
    lobbySize: 15,
    teamName: 'MY SQUAD',
    mapName: 'ALPINE',
    players: [
      { name: 'Player1', kills: 4, assists: 1, damage: 1640, revivals: 0 },
      { name: 'Player2', kills: 2, assists: 2, damage: 1020, revivals: 1 },
      { name: 'Player3', kills: 3, assists: 1, damage: 1260, revivals: 0 },
      { name: 'Player4', kills: 1, assists: 0, damage: 530, revivals: 0 },
    ],
  },
  {
    matchNumber: 5,
    placement: 1,
    lobbySize: 15,
    teamName: 'MY SQUAD',
    mapName: 'NEXTERRA',
    players: [
      { name: 'Player1', kills: 9, assists: 4, damage: 3890, revivals: 1 },
      { name: 'Player2', kills: 6, assists: 3, damage: 2610, revivals: 1 },
      { name: 'Player3', kills: 4, assists: 5, damage: 1930, revivals: 2 },
      { name: 'Player4', kills: 3, assists: 2, damage: 1440, revivals: 0 },
    ],
  },
  {
    matchNumber: 6,
    placement: 4,
    lobbySize: 15,
    teamName: 'MY SQUAD',
    mapName: 'BERMUDA',
    players: [
      { name: 'Player1', kills: 5, assists: 2, damage: 2120, revivals: 0 },
      { name: 'Player2', kills: 4, assists: 3, damage: 1970, revivals: 1 },
      { name: 'Player3', kills: 2, assists: 1, damage: 1090, revivals: 0 },
      { name: 'Player4', kills: 2, assists: 2, damage: 980, revivals: 0 },
    ],
  },
];

export async function generateSampleScreenshotFile(
  matchIndex: number,
  teamName?: string,
  playerNames?: string[]
): Promise<File> {
  const base = DEFAULT_SAMPLE_SPECS[matchIndex % DEFAULT_SAMPLE_SPECS.length];
  const players = base.players.map((p, idx) => ({
    ...p,
    name: playerNames?.[idx]?.trim() || p.name,
  }));

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 465;
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unsupported');

  // Dark Free Fire twilight backdrop
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#0a141d');
  bg.addColorStop(0.55, '#111a26');
  bg.addColorStop(1, '#090d14');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Top left mode labels
  ctx.font = 'bold 18px Arial, sans-serif';
  ctx.fillStyle = '#e5e7eb';
  ctx.fillText('BR-RANKED', 104, 28);
  ctx.font = '14px Arial, sans-serif';
  ctx.fillStyle = '#9ca3af';
  ctx.fillText(base.mapName, 104, 48);

  // Centered placement badge matching exact ROI (x: 0.435..0.552, y: 0.123..0.211)
  ctx.font = 'bold 52px Arial, sans-serif';
  ctx.textBaseline = 'alphabetic';
  const rankStr = `#${base.placement}`;
  const lobbyStr = `/${base.lobbySize}`;
  const totalRankW = ctx.measureText(rankStr).width + ctx.measureText(lobbyStr).width;
  const rx = (w - totalRankW) / 2;
  ctx.fillStyle = '#facc15';
  ctx.fillText(rankStr, rx, 94);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = 'bold 42px Arial, sans-serif';
  ctx.fillText(lobbyStr, rx + ctx.measureText(rankStr).width + 4, 94);

  // Table header bar (y: 0.39..0.435)
  ctx.fillStyle = 'rgba(20, 24, 32, 0.9)';
  ctx.fillRect(w * 0.10, h * 0.388, w * 0.79, h * 0.047);
  ctx.font = 'bold 12px Arial, sans-serif';
  ctx.fillStyle = '#d1d5db';
  ctx.fillText('RATING', w * 0.11, h * 0.418);
  ctx.fillText('NAME', w * 0.21, h * 0.418);
  ctx.fillText('K', w * 0.338, h * 0.418);
  ctx.fillText('A', w * 0.396, h * 0.418);
  ctx.fillText('DMG', w * 0.448, h * 0.418);
  ctx.fillText('REVIVAL', w * 0.512, h * 0.418);
  ctx.fillText('SURVIVAL TIME', w * 0.585, h * 0.418);

  // 4 player rows matching exact ROI bands (ry0 = 0.435 + i * 0.0865)
  players.forEach((p, idx) => {
    const ry0 = h * (0.435 + idx * 0.0865);
    const rh = h * 0.082;
    ctx.fillStyle = idx === 1 ? '#0068b5' : 'rgba(18, 22, 30, 0.92)';
    ctx.fillRect(w * 0.10, ry0, w * 0.79, rh);

    // Avatar box placeholder
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(w * 0.142, ry0 + 3, 28, rh - 6);

    // Player name
    ctx.font = 'bold 14px Arial, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(p.name, w * 0.184, ry0 + 18);

    // Team subtitle
    ctx.font = '9px Arial, sans-serif';
    ctx.fillStyle = '#9ca3af';
    ctx.fillText((teamName || base.teamName).toUpperCase(), w * 0.184, ry0 + 31);

    // Kills (centered at x = 0.342)
    ctx.textAlign = 'center';
    ctx.font = 'bold 15px Arial, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(p.kills), w * 0.342, ry0 + 23);

    // Assists
    ctx.fillText(String(p.assists), w * 0.400, ry0 + 23);

    // DMG
    ctx.fillText(String(p.damage), w * 0.458, ry0 + 23);

    // Revival
    ctx.fillText(String(p.revivals), w * 0.534, ry0 + 23);

    // Survival
    ctx.fillText("16'09\"", w * 0.618, ry0 + 23);
    ctx.textAlign = 'left';
  });

  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png');
  });

  return new File([blob], `sample-match-${base.matchNumber}.png`, { type: 'image/png' });
}

export async function generateSampleBatch(
  count: number,
  teamName?: string,
  playerNames?: string[]
): Promise<File[]> {
  const files: File[] = [];
  for (let i = 0; i < count; i++) {
    files.push(await generateSampleScreenshotFile(i, teamName, playerNames));
  }
  return files;
}
