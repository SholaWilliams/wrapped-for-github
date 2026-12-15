// Loopfolio B02: the linked mark sleeve and vinyl, ported from demo/art.tsx with page-scoped class names.
import { Mark } from '../ui/Mark.tsx';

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
      <circle r="2.2" fill="var(--base, #ff6428)" />
    </svg>
  );
}

export function Record() {
  return (
    <div className="record-art" role="img" aria-label="Fictional 2025 sample record: orange sleeve with spiral artwork and a black vinyl disc">
      <div className="record-disc" aria-hidden="true" />
      <div className="record-cover" aria-hidden="true">
        <div className="record-top"><Mark /><span>Loopfolio / GitHub</span><b>01—A</b></div>
        <Spiral />
        <strong>2025</strong>
        <div className="record-bottom"><span>Sample edition</span><b>365 days</b></div>
      </div>
    </div>
  );
}
