/**
 * Generates realistic Free Fire-style match result screenshots on an HTML5 canvas
 * so users can immediately test single and batch screenshot OCR with zero external files.
 */

export interface SampleMatchSpec {
  matchNumber: number;
  placement: number;
  teamName: string;
  players: Array<{ name: string; kills: number; damage: number }>;
  mapName: string;
}

const DEFAULT_SAMPLE_SPECS: SampleMatchSpec[] = [
  {
    matchNumber: 1,
    placement: 1,
    teamName: 'ALPHA SQUAD',
    mapName: 'BERMUDA',
    players: [
      { name: 'RexOP', kills: 5, damage: 2480 },
      { name: 'NovaX', kills: 4, damage: 1920 },
      { name: 'Ghost', kills: 3, damage: 1510 },
      { name: 'Blaze', kills: 2, damage: 1120 },
    ],
  },
  {
    matchNumber: 2,
    placement: 3,
    teamName: 'ALPHA SQUAD',
    mapName: 'PURGATORY',
    players: [
      { name: 'RexOP', kills: 3, damage: 1640 },
      { name: 'NovaX', kills: 2, damage: 1210 },
      { name: 'Ghost', kills: 2, damage: 1090 },
      { name: 'Blaze', kills: 1, damage: 740 },
    ],
  },
  {
    matchNumber: 3,
    placement: 2,
    teamName: 'ALPHA SQUAD',
    mapName: 'KALAHARI',
    players: [
      { name: 'RexOP', kills: 4, damage: 2110 },
      { name: 'NovaX', kills: 3, damage: 1730 },
      { name: 'Ghost', kills: 1, damage: 890 },
      { name: 'Blaze', kills: 2, damage: 1180 },
    ],
  },
  {
    matchNumber: 4,
    placement: 5,
    teamName: 'ALPHA SQUAD',
    mapName: 'ALPINE',
    players: [
      { name: 'RexOP', kills: 2, damage: 1040 },
      { name: 'NovaX', kills: 1, damage: 820 },
      { name: 'Ghost', kills: 2, damage: 960 },
      { name: 'Blaze', kills: 0, damage: 430 },
    ],
  },
  {
    matchNumber: 5,
    placement: 1,
    teamName: 'ALPHA SQUAD',
    mapName: 'NEXTERRA',
    players: [
      { name: 'RexOP', kills: 6, damage: 2890 },
      { name: 'NovaX', kills: 3, damage: 1610 },
      { name: 'Ghost', kills: 2, damage: 1230 },
      { name: 'Blaze', kills: 1, damage: 940 },
    ],
  },
  {
    matchNumber: 6,
    placement: 4,
    teamName: 'ALPHA SQUAD',
    mapName: 'BERMUDA',
    players: [
      { name: 'RexOP', kills: 2, damage: 1320 },
      { name: 'NovaX', kills: 3, damage: 1470 },
      { name: 'Ghost', kills: 1, damage: 690 },
      { name: 'Blaze', kills: 1, damage: 780 },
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
    name: (playerNames?.[idx] || p.name).replace(/\s+/g, '') || p.name,
  }));
  const totalKills = players.reduce((s, p) => s + p.kills, 0);

  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unsupported');

  // High-contrast dark gaming result background (easy for OCR)
  const bg = ctx.createLinearGradient(0, 0, 1280, 720);
  bg.addColorStop(0, '#0d1514');
  bg.addColorStop(1, '#09090b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1280, 720);

  // Subtle top bar
  ctx.fillStyle = '#00ffcc';
  ctx.fillRect(0, 0, 1280, 6);

  // Placement headline
  ctx.font = 'bold 78px Arial, sans-serif';
  ctx.fillStyle = base.placement === 1 ? '#ffd700' : '#00ffcc';
  const headline = base.placement === 1 ? 'BOOYAH!' : `RANK #${base.placement} / 12`;
  ctx.fillText(headline, 72, 122);

  ctx.font = 'bold 42px Arial, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`#${base.placement}/12`, 72, 182);

  // Total kills box
  ctx.fillStyle = '#181f1e';
  ctx.strokeStyle = '#00ffcc';
  ctx.lineWidth = 3;
  ctx.fillRect(790, 56, 418, 136);
  ctx.strokeRect(790, 56, 418, 136);

  ctx.font = 'bold 34px Arial, sans-serif';
  ctx.fillStyle = '#a3a3a3';
  ctx.fillText('TOTAL KILLS:', 824, 114);
  ctx.font = 'bold 64px Arial, sans-serif';
  ctx.fillStyle = '#00ffcc';
  ctx.fillText(String(totalKills), 1084, 132);

  ctx.font = 'bold 24px Arial, sans-serif';
  ctx.fillStyle = '#d4d4d8';
  ctx.fillText(`${(teamName || base.teamName).toUpperCase()}   |   ${base.mapName}`, 824, 168);

  // Scoreboard header
  ctx.fillStyle = '#1b1e22';
  ctx.fillRect(72, 240, 1136, 58);
  ctx.font = 'bold 28px Arial, sans-serif';
  ctx.fillStyle = '#00ffcc';
  ctx.fillText('PLAYER', 110, 279);
  ctx.fillText('ELIMINATIONS', 620, 279);
  ctx.fillText('DAMAGE', 940, 279);

  // Player rows
  players.forEach((p, idx) => {
    const y = 304 + idx * 88;
    ctx.fillStyle = idx % 2 === 0 ? '#141619' : '#191c20';
    ctx.fillRect(72, y, 1136, 76);

    ctx.font = 'bold 34px Arial, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(p.name, 110, y + 49);

    ctx.fillStyle = '#00ffcc';
    ctx.fillText(String(p.kills), 690, y + 49);

    ctx.fillStyle = '#d4d4d8';
    ctx.fillText(String(p.damage), 960, y + 49);
  });

  // Footer note
  ctx.font = '22px Arial, sans-serif';
  ctx.fillStyle = '#71717a';
  ctx.fillText(`MATCH ${base.matchNumber} SAMPLE RESULT`, 72, 682);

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
