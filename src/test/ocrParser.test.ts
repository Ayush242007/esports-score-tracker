import { describe, expect, it } from 'vitest';
import { parseMatchOcrText } from '../services/ocr/parser';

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
