import { IMAGE_COLUMNS, type ImageLayout } from './layout';

const WIDTH = 1200;
const PAD = 24;
const FONT = "-apple-system, 'Hiragino Sans', 'Noto Sans JP', sans-serif";
const BODY_PX = 26;
const ROW_H = 44;
const TITLE_PX = 40;
const SCORE_PX = 56;
const HEADER_H = 150;
// Column widths (px) matching IMAGE_COLUMNS; sums to WIDTH - 2 * PAD.
// Name column fits 8 full-width Japanese characters; FG/3P/FT fit '10-20'.
const COL_W = [48, 244, 54, 64, 88, 88, 88, 46, 46, 56, 56, 56, 56, 46, 46, 70];
const NAME_COL = 1;

function computeHeight(layout: ImageLayout): number {
  const periodH = (layout.periodRows.length + 1) * ROW_H + PAD;
  const secH = layout.sections.reduce((n, s) => n + ROW_H * 2 + s.rows.length * ROW_H + PAD, 0);
  return PAD + HEADER_H + periodH + secH + PAD;
}

function drawRow(
  ctx: CanvasRenderingContext2D, cells: string[], widths: number[], y: number,
  opts: { bold?: boolean; fill?: string; leftCols: number[] },
): void {
  if (opts.fill) {
    ctx.fillStyle = opts.fill;
    ctx.fillRect(PAD, y, widths.reduce((a, b) => a + b, 0), ROW_H);
  }
  ctx.font = `${opts.bold ? 'bold ' : ''}${BODY_PX}px ${FONT}`;
  ctx.fillStyle = '#111';
  ctx.textBaseline = 'middle';
  let x = PAD;
  cells.forEach((text, i) => {
    const left = opts.leftCols.includes(i);
    ctx.textAlign = left ? 'left' : 'right';
    ctx.fillText(text, left ? x + 6 : x + widths[i] - 6, y + ROW_H / 2, widths[i] - 12);
    x += widths[i];
  });
}

export async function renderLayoutToPng(layout: ImageLayout): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = computeHeight(layout);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  let y = PAD;
  const h = layout.header;
  ctx.fillStyle = '#111';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.font = `${BODY_PX}px ${FONT}`;
  ctx.fillText(h.date, PAD, y);
  ctx.font = `bold ${TITLE_PX}px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.font = `bold ${SCORE_PX}px ${FONT}`;
  const scoreW = ctx.measureText(h.score).width;
  ctx.fillText(h.score, WIDTH - PAD, y + 40);
  // Title is squeezed to the space left of the score so long team names never overlap it.
  ctx.textAlign = 'left';
  ctx.font = `bold ${TITLE_PX}px ${FONT}`;
  ctx.fillText(`${h.homeName} vs ${h.awayName}`, PAD, y + 44, WIDTH - 2 * PAD - scoreW - 24);
  y += HEADER_H;

  // Period score table: first column wide, then equal columns.
  const n = layout.periodHeader.length;
  const firstW = 320;
  const otherW = Math.floor((WIDTH - 2 * PAD - firstW) / (n - 1));
  const pw = [firstW, ...Array<number>(n - 1).fill(otherW)];
  drawRow(ctx, layout.periodHeader, pw, y, { bold: true, fill: '#e5e7eb', leftCols: [0] });
  y += ROW_H;
  layout.periodRows.forEach((r) => {
    drawRow(ctx, r, pw, y, { leftCols: [0] });
    y += ROW_H;
  });
  y += PAD;

  for (const section of layout.sections) {
    ctx.fillStyle = '#111';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${BODY_PX}px ${FONT}`;
    ctx.fillText(section.title, PAD, y + ROW_H / 2);
    y += ROW_H;
    drawRow(ctx, [...IMAGE_COLUMNS], COL_W, y, { bold: true, fill: '#e5e7eb', leftCols: [NAME_COL] });
    y += ROW_H;
    section.rows.forEach((r, i) => {
      const summary = r[0] === '' && (r[1] === 'チーム' || r[1] === '合計');
      drawRow(ctx, r, COL_W, y, {
        bold: r[1] === '合計',
        fill: summary ? '#f3f4f6' : i % 2 ? '#f9fafb' : undefined,
        leftCols: [NAME_COL],
      });
      y += ROW_H;
    });
    y += PAD;
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png');
  });
}
