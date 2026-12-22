import { afterEach, expect, it, vi } from 'vitest';
import { renderLayoutToPng } from '../../src/share/render';

afterEach(() => vi.restoreAllMocks());

it('never shortens jersey numbers or stats, only names', async () => {
  const drawn: string[] = [];
  // Wide digits (18px at 28px bold) as with the fallback font that truncated "23" to "…".
  const ctx = { font: '', fillRect() {}, fillText: (t: string) => { drawn.push(t); },
    measureText: (t: string) => ({ width: Array.from(t).reduce((n, c) => n + (/[ -~]/.test(c) ? 18 : 28), 0) }) };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => cb(new Blob(['x'])));
  const row = ['23', 'とても長い名前の選手', '200', '102', '40-88', '10-35', '22-30', '12', '34', '46', '25', '10', '12', '15', '20', '120'];
  await renderLayoutToPng({ header: { date: '', homeName: 'A', awayName: 'B', score: '0 - 0' },
    periodHeader: ['', 'Q1', '計'], periodRows: [['A', '0', '0']], sections: [{ title: 'A', rows: [row] }] });
  for (const [i, c] of row.entries()) if (i !== 1) expect(drawn).toContain(c);
  expect(drawn.filter(t => t.endsWith('…'))).toHaveLength(1);
});
