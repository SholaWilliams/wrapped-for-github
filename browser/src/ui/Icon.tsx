// Loopfolio B01: the few icons the shell needs. Stroke icons in the style of the demo.
const paths = {
  menu: 'M3 7H21M3 17H21',
  close: 'M5 5L19 19M19 5L5 19',
  prev: 'M15 5L8 12L15 19',
  next: 'M9 5L16 12L9 19',
  out: 'M7 17L17 7M8 7H17V16',
  back: 'M19 12H5M11 5L4 12L11 19',
  arrow: 'M3 12H21M13 4L21 12L13 20',
  down: 'M12 3V21M4 13L12 21L20 13'
} as const;

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[name]} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}
