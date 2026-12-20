import { describe, it, expect } from 'vitest';
import { fmtNum, fmtPct, fmtMadeAtt } from '../../src/domain/format';

describe('format', () => {
  it('fmtNum', () => {
    expect(fmtNum(null)).toBe('\u2212');
    expect(fmtNum(7)).toBe('7');
    expect(fmtNum(0)).toBe('0');
    expect(fmtNum(1.5)).toBe('1.5');
    expect(fmtNum(2 / 3)).toBe('0.7');
  });
  it('fmtPct', () => {
    expect(fmtPct(0.5)).toBe('50.0');
    expect(fmtPct(1)).toBe('100.0');
    expect(fmtPct(0)).toBe('0.0');
    expect(fmtPct(null)).toBe('\u2212');
  });
  it('fmtMadeAtt', () => {
    expect(fmtMadeAtt(3, 7)).toBe('3-7');
    expect(fmtMadeAtt(3, null)).toBe('3-\u2212');
  });
});
