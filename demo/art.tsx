import React from 'react';
import { activeDays, contributions, stats } from './year.ts';

export const ink = '#171715',
  paper = '#f7f4ea',
  orange = '#ff6428';
export const colours = ['#ffc639', orange, '#94b6ff', '#ff9cc8'];
export function Mark() {
  return (
    <svg aria-hidden="true" width="48" height="30" viewBox="0 0 48 30">
      {[15, 33].map((x) => (
        <g key={x}>
          <circle cx={x} cy="15" r="12.75" stroke="currentColor" strokeWidth="4" fill="none" />
          <circle cx={x} cy="15" r="2.65" fill="currentColor" />
        </g>
      ))}
    </svg>
  );
}
export function Spiral() {
  return (
    <svg className="spiral" viewBox="-100 -100 200 200" aria-hidden="true" fill="currentColor">
      {Array.from({ length: 36 }, (_, i) => (
        <path
          key={i}
          transform={'rotate(' + i * 10 + ')'}
          d="M 0 -100 A100 100 0 0 1 8.716 -99.62 Q 67 -48 9.96 .87 Q 63 -54 0 -100"
        />
      ))}
      <circle r="10" />
      <circle r="2.2" fill="var(--base,#ff6428)" />
    </svg>
  );
}
export function Record() {
  return (
    <div className="album" aria-hidden="true">
      <div className="disc" />
      <div className="cover">
        <div>
          <Mark /> Loopfolio / GitHub <b>01—A</b>
        </div>
        <Spiral />
        <strong>2025</strong>
        <div>
          Sample edition <b>365 days</b>
        </div>
      </div>
    </div>
  );
}

// The same print artwork appears in the story and on the downloadable sleeve.
function printArt(c: CanvasRenderingContext2D, side: number) {
  c.save();
  c.scale(side / 2, side / 2);
  for (let i = 0; i < 4; i++) {
    c.save();
    c.translate(i % 2, Math.floor(i / 2));
    c.fillStyle = colours[i];
    c.fillRect(0, 0, 1, 1);
    c.beginPath();
    c.rect(0, 0, 1, 1);
    c.clip();
    c.translate(i % 2 ? 0 : 1, i > 1 ? 0 : 1);
    c.strokeStyle = ink;
    c.lineWidth = 0.055;
    for (let j = 0; j < 13; j++) {
      c.beginPath();
      c.arc(0, 0, 0.19 + 0.096 * j, 0, 2 * Math.PI);
      c.stroke();
    }
    c.restore();
  }
  c.beginPath();
  c.arc(1, 1, 0.37, 0, 2 * Math.PI);
  c.fillStyle = ink;
  c.fill();
  c.beginPath();
  c.arc(1, 1, 0.044, 0, 2 * Math.PI);
  c.fillStyle = paper;
  c.fill();
  c.restore();
}
export function Ensemble() {
  return (
    <canvas
      width="960"
      height="960"
      aria-hidden="true"
      className="ensemble"
      ref={(node) => {
        if (node) printArt(node.getContext('2d')!, 960);
      }}
    />
  );
}
export async function makePoster() {
  await Promise.all([document.fonts.load('700 66px Panchang'), document.fonts.load('500 32px Switzer')]);
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const c = canvas.getContext('2d')!;
  c.fillStyle = paper;
  c.fillRect(0, 0, 1080, 1350);
  c.fillStyle = ink;
  c.font = '700 36px Panchang, sans-serif';
  c.fillText('loopfolio', 60, 82);
  c.textAlign = 'right';
  c.font = '27px monospace';
  c.fillText('SAMPLE EDITION  /  2025', 1020, 82);
  c.save();
  c.translate(60, 126);
  printArt(c, 960);
  c.restore();
  c.textAlign = 'left';
  c.font = '700 68px Panchang, sans-serif';
  c.fillText('The Ensemble', 60, 1195, 960);
  c.font = '500 34px Switzer, sans-serif';
  c.fillText(
    contributions.toLocaleString('en-US') +
      ' contributions  /  ' +
      activeDays +
      ' active days  /  ' +
      stats.length +
      ' kinds of work',
    60,
    1278,
    960,
  );
  return canvas.toDataURL('image/png');
}
