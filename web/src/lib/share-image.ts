import type { CalendarCell } from './api.ts';
import { cellThresholds, level, weekOf, weekday, yearColour } from './calendar.ts';
import { cellState, cellValue } from './format.ts';

/** What a "Save image" card shows (storyboard §6). Built by each page; drawn locally on a 1080×1350 canvas. */
export type ShareCard = {
  /** Field colour year. Absent: the black all-time card. */
  year?: number;
  /** The big text: "2026", "2019–2026" or "15 October 2026". */
  numeral: string;
  /** Up to three figures, already formatted: { value: "1,777", label: "GitHub contributions" }. */
  figures: { value: string; label: string }[];
  /** Calendar fragment: one entry for a year or a day card, every year for the all-time card. */
  calendars: { year: number; cells: CalendarCell[] }[];
  /** A day card marks this date on its calendar. */
  date?: string;
  /** Repository names, drawn only when the user ticks "Include private repository names" for private ones. */
  repositories: { name: string; private: boolean }[];
  /** "Sealed 6 December 2026, 23:12 <zone> time". */
  sealed: string;
  /** Download name without extension: "wrapped-2026". */
  fileName: string;
};

const W = 1080;
const H = 1350;
const M = 72;
const INNER = W - 2 * M;
const DISPLAY = 'Panchang, "Arial Black", system-ui, sans-serif';
const TEXT = 'Switzer, system-ui, sans-serif';

type Ctx = CanvasRenderingContext2D;

function drawCalendar(ctx: Ctx, card: ShareCard, x: number, y: number, ink: string, onBlack: boolean) {
  const { calendars } = card;
  const uppers = cellThresholds(calendars.flatMap(c => c.cells), 'github');
  const single = calendars.length === 1;
  const columns = single ? 1 : 3;
  const colGap = 24;
  const colW = (INNER - colGap * (columns - 1)) / columns;
  const pitch = colW / 54;
  const size = pitch - Math.max(1, pitch * 0.18);
  const label = single ? 0 : 30;
  const tileH = label + 7 * pitch + 24;
  const zero = onBlack ? '#262626' : `${ink}29`;
  calendars.forEach((cal, i) => {
    const ox = x + (i % columns) * (colW + colGap);
    const oy = y + Math.floor(i / columns) * tileH;
    const ramp = yearColour(cal.year).ramp;
    if (!single) { ctx.font = `700 22px ${DISPLAY}`; ctx.fillStyle = ink; ctx.fillText(String(cal.year), ox, oy + 20); }
    for (const cell of cal.cells) {
      const state = cellState(cell, 'github');
      if (state === 'unobserved') continue;
      const date = cell.period.start;
      const cx = ox + weekOf(date) * pitch;
      const cy = oy + label + weekday(date) * pitch;
      if (state === 'unavailable') {
        ctx.save();
        ctx.beginPath(); ctx.rect(cx, cy, size, size); ctx.clip();
        ctx.strokeStyle = ink; ctx.globalAlpha = 0.6; ctx.lineWidth = Math.max(1, size / 8);
        ctx.beginPath();
        for (let d = -size; d < size * 2; d += size / 2.5) { ctx.moveTo(cx + d, cy + size); ctx.lineTo(cx + d + size, cy); }
        ctx.stroke();
        ctx.restore();
        continue;
      }
      ctx.fillStyle = state === 'zero' ? zero : ramp[Math.min(3, level(cellValue(cell, 'github') ?? 0, uppers) - 1)];
      if (state === 'partial') {
        ctx.beginPath();
        ctx.moveTo(cx, cy); ctx.lineTo(cx + size, cy); ctx.lineTo(cx + size, cy + size / 2); ctx.lineTo(cx + size / 2, cy + size); ctx.lineTo(cx, cy + size);
        ctx.closePath(); ctx.fill();
      } else ctx.fillRect(cx, cy, size, size);
    }
    if (card.date && cal.year === Number(card.date.slice(0, 4))) {
      const cx = ox + weekOf(card.date) * pitch;
      const cy = oy + label + weekday(card.date) * pitch;
      ctx.strokeStyle = ink; ctx.lineWidth = 3;
      ctx.strokeRect(cx - 3, cy - 3, size + 6, size + 6);
    }
  });
  return y + Math.ceil(calendars.length / columns) * tileH - (single ? 24 : 0);
}

function wrapNames(ctx: Ctx, names: string[], suffix: string, maxLines: number) {
  const lines: string[] = [];
  let current = '';
  let shown = 0;
  for (const name of names) {
    const next = current ? `${current}  ·  ${name}` : name;
    if (ctx.measureText(next).width <= INNER) { current = next; shown++; continue; }
    if (lines.length + 1 >= maxLines) break;
    lines.push(current); current = name; shown++;
  }
  if (current) lines.push(current);
  const hidden = names.length - shown;
  const extra = [hidden > 0 ? `+ ${hidden} more` : '', suffix].filter(Boolean).join('  ·  ');
  if (extra) lines.push(extra);
  return lines;
}

export async function drawCard(card: ShareCard, includePrivate: boolean): Promise<Blob> {
  await Promise.all(['700 100px Panchang', '400 28px Switzer', '500 28px Switzer'].map(f => document.fonts.load(f)));
  await document.fonts.ready;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const colour = card.year === undefined ? null : yearColour(card.year);
  const ink = colour?.ink ?? '#ffffff';
  ctx.fillStyle = colour?.field ?? '#000000';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = ink;
  ctx.textBaseline = 'alphabetic';

  // Numeral: fitted to the width, capped so a short numeral stays on the card.
  const numeral = card.numeral.toUpperCase();
  ctx.font = `700 100px ${DISPLAY}`;
  ctx.letterSpacing = '-4px';
  const size = Math.min(300, Math.floor((INNER / ctx.measureText(numeral).width) * 100));
  ctx.font = `700 ${size}px ${DISPLAY}`;
  ctx.letterSpacing = `${-0.04 * size}px`;
  const cap = ctx.measureText(numeral).actualBoundingBoxAscent;
  let y = M + cap;
  ctx.fillText(numeral, M, y);
  ctx.letterSpacing = '0px';

  // Figures.
  y += 90;
  for (const figure of card.figures.slice(0, 3)) {
    ctx.font = `700 64px ${DISPLAY}`; ctx.fillText(figure.value, M, y);
    ctx.font = `400 28px ${TEXT}`; ctx.fillText(figure.label, M, y + 40);
    y += 128;
  }

  // Calendar fragment.
  y = drawCalendar(ctx, card, M, y - 20, ink, card.year === undefined) + 56;

  // Repositories. drawCalendar leaves a ramp colour in fillStyle.
  ctx.fillStyle = ink;
  const shown = card.repositories.filter(r => includePrivate || !r.private).map(r => r.name);
  const skipped = card.repositories.length - shown.length;
  ctx.font = `400 28px ${TEXT}`;
  const lines = wrapNames(ctx, shown, skipped ? `+ ${skipped} private` : '', Math.max(1, Math.floor((H - 150 - y) / 42)));
  if (shown.length || skipped) lines.forEach((line, i) => ctx.fillText(line, M, y + i * 42));

  ctx.font = `400 24px ${TEXT}`;
  ctx.fillText(card.sealed, M, H - M);

  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('PNG_FAILED'))), 'image/png'));
}
