import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { toPng } from 'html-to-image';
import type { LeaderboardRow, PointsConfig, SavedRecord, SessionTotals } from '../types';
import { calculateSessionTotals, formatOrdinal, formatTime12h, WATERMARK_TEXT } from '../utils/scoring';

function sanitizeFilename(name: string): string {
  return (name || 'session')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'esports-session';
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvEscape(value: string | number): string {
  const s = String(value ?? '');
  if (/[",\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportSessionCsv(params: {
  teamName: string;
  sessionName: string;
  sessionDate: string;
  lobbyTime: string;
  totals: SessionTotals;
  config: PointsConfig;
}): void {
  const { teamName, sessionName, sessionDate, lobbyTime, totals, config } = params;
  const rows: string[] = [
    `# Team,${csvEscape(teamName)}`,
    `# Session,${csvEscape(sessionName)}`,
    `# Date,${csvEscape(sessionDate)}`,
    `# Lobby Time,${csvEscape(formatTime12h(lobbyTime))}`,
    `# Scoring,${csvEscape(`${config.name} (Kill = ${config.killPoints} pt)`)}`,
    `# Generated,${csvEscape(WATERMARK_TEXT)}`,
    '',
    ['Match', 'Placement', 'Placement Pts', 'Kills', 'Kill Pts', 'Total Pts', 'Booyah'].join(','),
  ];

  for (const m of totals.matches) {
    rows.push(
      [
        `M${m.matchNumber}`,
        m.placement > 0 ? formatOrdinal(m.placement) : '-',
        m.placementPoints,
        m.kills,
        m.killPoints,
        m.totalPoints,
        m.isBooyah ? 'YES' : 'NO',
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  rows.push('');
  rows.push(
    ['GRAND TOTAL', `${totals.playedCount} Played`, totals.placementTotal, totals.totalKills, totals.killTotal, totals.grandTotal, `${totals.booyahs} Booyahs`]
      .map(csvEscape)
      .join(',')
  );
  rows.push('');
  rows.push(csvEscape(WATERMARK_TEXT));

  const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `${sanitizeFilename(teamName)}-${sanitizeFilename(sessionName)}.csv`);
}

export function exportSessionPdf(params: {
  teamName: string;
  sessionName: string;
  sessionDate: string;
  lobbyTime: string;
  totals: SessionTotals;
  config: PointsConfig;
}): void {
  const { teamName, sessionName, sessionDate, lobbyTime, totals, config } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });

  // Dark esports banner header
  doc.setFillColor(10, 10, 10);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 110, 'F');
  doc.setFillColor(0, 255, 204);
  doc.rect(0, 108, doc.internal.pageSize.getWidth(), 2, 'F');

  doc.setTextColor(0, 255, 204);
  doc.setFontSize(22);
  doc.setFont('helvetica', 'bold');
  doc.text(teamName.toUpperCase(), 40, 48);

  doc.setTextColor(210, 210, 210);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'normal');
  doc.text(`${sessionName}  •  ${sessionDate}  •  Lobby: ${formatTime12h(lobbyTime)}`, 40, 72);
  doc.setTextColor(145, 145, 145);
  doc.setFontSize(9);
  doc.text(`Scoring: ${config.name} | Kill Value: ${config.killPoints} pt`, 40, 90);

  // KPI strip
  const kpiY = 140;
  doc.setFillColor(245, 248, 247);
  doc.roundedRect(40, kpiY, 515, 58, 6, 6, 'F');
  const kpis = [
    { label: 'GRAND TOTAL', value: String(totals.grandTotal) },
    { label: 'PLACEMENT PTS', value: String(totals.placementTotal) },
    { label: 'KILL PTS', value: String(totals.killTotal) },
    { label: 'BOOYAHS', value: String(totals.booyahs) },
    { label: 'AVG RANK', value: totals.avgPlacement ? `#${totals.avgPlacement}` : '-' },
  ];
  kpis.forEach((k, idx) => {
    const x = 62 + idx * 102;
    doc.setTextColor(90, 90, 90);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.text(k.label, x, kpiY + 21);
    doc.setTextColor(12, 12, 12);
    doc.setFontSize(18);
    doc.text(k.value, x, kpiY + 44);
  });

  // Match breakdown table
  autoTable(doc, {
    startY: 220,
    head: [['Match', 'Placement', 'Placement Pts', 'Kills', 'Kill Pts', 'Total Pts']],
    body: totals.matches.map((m) => [
      `Match ${m.matchNumber}`,
      m.placement > 0 ? `${formatOrdinal(m.placement)}${m.isBooyah ? ' (Booyah!)' : ''}` : '-',
      String(m.placementPoints),
      String(m.kills),
      String(m.killPoints),
      String(m.totalPoints),
    ]),
    foot: [[
      'TOTAL',
      `${totals.playedCount} Played`,
      String(totals.placementTotal),
      String(totals.totalKills),
      String(totals.killTotal),
      String(totals.grandTotal),
    ]],
    theme: 'grid',
    headStyles: { fillColor: [18, 22, 21], textColor: [0, 255, 204], fontStyle: 'bold' },
    footStyles: { fillColor: [230, 250, 245], textColor: [10, 10, 10], fontStyle: 'bold' },
    styles: { fontSize: 10, cellPadding: 8 },
    margin: { left: 40, right: 40 },
  });

  // Watermark footer
  const pageH = doc.internal.pageSize.getHeight();
  doc.setTextColor(130, 130, 130);
  doc.setFontSize(9);
  doc.text(WATERMARK_TEXT, 40, pageH - 28);
  doc.text('Esports Score Tracker', doc.internal.pageSize.getWidth() - 40, pageH - 28, { align: 'right' });

  doc.save(`${sanitizeFilename(teamName)}-${sanitizeFilename(sessionName)}.pdf`);
}

export function exportRecordCsv(record: SavedRecord): void {
  const totals = calculateSessionTotals(record.matches, record.pointsConfigSnapshot);
  exportSessionCsv({
    teamName: record.teamName,
    sessionName: record.sessionName,
    sessionDate: record.sessionDate,
    lobbyTime: record.lobbyTime,
    totals,
    config: record.pointsConfigSnapshot,
  });
}

export function exportRecordPdf(record: SavedRecord): void {
  const totals = calculateSessionTotals(record.matches, record.pointsConfigSnapshot);
  exportSessionPdf({
    teamName: record.teamName,
    sessionName: record.sessionName,
    sessionDate: record.sessionDate,
    lobbyTime: record.lobbyTime,
    totals,
    config: record.pointsConfigSnapshot,
  });
}

export function exportLeaderboardCsv(rows: LeaderboardRow[], sessionLabel: string): void {
  const lines = [
    `# Leaderboard,${csvEscape(sessionLabel)}`,
    `# Generated,${csvEscape(WATERMARK_TEXT)}`,
    '',
    ['Rank', 'Team', 'Matches', 'Booyahs', 'Kills', 'Placement Pts', 'Kill Pts', 'Total Pts', 'Avg Rank'].join(','),
    ...rows.map((r) =>
      [r.rank, r.teamName, r.matchesPlayed, r.booyahs, r.totalKills, r.placementPoints, r.killPoints, r.totalPoints, r.avgPlacement || '-']
        .map(csvEscape)
        .join(',')
    ),
    '',
    csvEscape(WATERMARK_TEXT),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `leaderboard-${sanitizeFilename(sessionLabel)}.csv`);
}

export async function shareElementAsImage(
  element: HTMLElement,
  filename: string,
  title: string
): Promise<'shared' | 'downloaded'> {
  const dataUrl = await toPng(element, {
    cacheBust: true,
    pixelRatio: 2,
    backgroundColor: '#0a0a0a',
  });

  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const safeName = `${sanitizeFilename(filename)}.png`;
  const file = new File([blob], safeName, { type: 'image/png' });

  if (
    typeof navigator !== 'undefined' &&
    'canShare' in navigator &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        title,
        text: `${title} — ${WATERMARK_TEXT}`,
        files: [file],
      });
      return 'shared';
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return 'shared';
      }
    }
  }

  triggerDownload(blob, safeName);
  return 'downloaded';
}
