import { describe, expect, it } from 'vitest';
import { parseMatchOcrText, parsePlacementBadge } from '../services/ocr/parser';

describe('parsePlacementBadge', () => {
  it('parses Free Fire BR-Ranked #1/15, #3/16, #12/20, and #4/48 formats', () => {
    expect(parsePlacementBadge('#1/15')).toMatchObject({ value: 1, lobbySize: 15, score: 96 });
    expect(parsePlacementBadge('#3 / 16')).toMatchObject({ value: 3, lobbySize: 16, score: 96 });
    expect(parsePlacementBadge('#12/20')).toMatchObject({ value: 12, lobbySize: 20, score: 96 });
    expect(parsePlacementBadge('4/48')).toMatchObject({ value: 4, lobbySize: 48, score: 96 });
  });

  it('recovers slight slash misread like #1I15', () => {
    expect(parsePlacementBadge('#1I15').value).toBe(1);
    expect(parsePlacementBadge('#2l15').value).toBe(2);
  });

  it('does NOT mistake player tags like #YOGIT or #NE for placement rank', () => {
    expect(parsePlacementBadge('#YOGIT #NE #SS').value).toBe(0);
  });
});

describe('parseMatchOcrText', () => {
  it('detects BOOYAH! and explicit team kills', () => {
    const res = parseMatchOcrText(`
      BOOYAH!
      #1 / 12
      TOTAL KILLS: 14
      RexOP 5
      NovaX 4
      Ghost 3
      Blaze 2
    `);
    expect(res.placement).toBe(1);
    expect(res.kills).toBe(14);
    expect(res.confidenceLevel).toBe('high');
    expect(res.players.length).toBeGreaterThanOrEqual(3);
  });

  it('reads real Free Fire BR-Ranked #1/15 rows summing to 51 kills', () => {
    const res = parseMatchOcrText(`
      BR-RANKED
      #1/15
      #YOGIT 24 7 9266 2
      DRS.RAGHAV- 10 4 5615 1
      #NE 10 17 5242 3
      #SS 7 5 3166 0
    `);
    expect(res.placement).toBe(1);
    expect(res.lobbySize).toBe(15);
    expect(res.kills).toBe(51);
    expect(res.players).toHaveLength(4);
    expect(res.players[0]).toMatchObject({ name: '#YOGIT', kills: 24 });
    expect(res.players[1]).toMatchObject({ name: 'DRS.RAGHAV-', kills: 10 });
    expect(res.players[2]).toMatchObject({ name: '#NE', kills: 10 });
    expect(res.players[3]).toMatchObject({ name: '#SS', kills: 7 });
  });

  it('detects non-1st placement (#3 / 12) and eliminations label', () => {
    const res = parseMatchOcrText(`
      RANK #3 / 12
      TEAM ELIMINATIONS: 9
    `);
    expect(res.placement).toBe(3);
    expect(res.kills).toBe(9);
    expect(res.confidence).toBeGreaterThanOrEqual(80);
  });

  it('handles OCR B00YAH typo and sums player rows when total label missing', () => {
    const res = parseMatchOcrText(`
      B00YAH
      Alpha1 4
      Bravo2 3
      Charlie3 5
    `);
    expect(res.placement).toBe(1);
    expect(res.kills).toBe(12);
    expect(res.players).toHaveLength(3);
  });

  it('flags low confidence gracefully on unreadable text', () => {
    const res = parseMatchOcrText('random blurry screenshot noise');
    expect(res.placement).toBe(0);
    expect(res.kills).toBe(0);
    expect(res.confidenceLevel).toBe('low');
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it('warns when explicit kills differ from player kill sum', () => {
    const res = parseMatchOcrText(`
      #4/12
      TOTAL KILLS: 15
      Rex 4
      Nova 3
    `);
    expect(res.placement).toBe(4);
    expect(res.kills).toBe(15);
    expect(res.warnings.some((w) => w.includes('sum to 7'))).toBe(true);
  });
});
