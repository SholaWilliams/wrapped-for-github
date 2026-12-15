// Loopfolio B01: the pages that remain placeholders or are not found. The public entrance lives in src/public (B02).
import { Icon } from '../ui/Icon.tsx';
import { Link } from './router.tsx';

const notes: Record<string, [string, string]> = {
  '/soundtrack': ['Soundtrack', 'Credits and cleared previews appear here once playback is built.']
};

export function Placeholder({ path }: { path: string }) {
  const [title, body] = notes[path];
  return (
    <section className="page">
      <h1 data-heading tabIndex={-1}>{title}</h1>
      <p className="lede">{body}</p>
      <Link href="/" className="pill pill-quiet"><Icon name="back" /> Back to home</Link>
    </section>
  );
}

export function NotFound() {
  return (
    <section className="page">
      <h1 data-heading tabIndex={-1}>Page not found</h1>
      <p className="lede">There is nothing at this address.</p>
      <Link href="/" className="pill pill-quiet"><Icon name="back" /> Back to home</Link>
    </section>
  );
}
