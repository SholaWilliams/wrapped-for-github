// Loopfolio B01: the two-ring mark, the same drawing as the demo and the supplied SVG.
export function Mark() {
  return (
    <svg aria-hidden="true" width="48" height="30" viewBox="0 0 48 30">
      {[15, 33].map(x => (
        <g key={x}>
          <circle cx={x} cy="15" r="12.75" stroke="currentColor" strokeWidth="4" fill="none" />
          <circle cx={x} cy="15" r="2.65" fill="currentColor" />
        </g>
      ))}
    </svg>
  );
}
