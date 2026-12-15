// Loopfolio B01: the five public pages, kept to a heading and one honest line. Their real content is B02 and B03.
import { Icon } from '../ui/Icon.tsx';
import { Link } from './router.tsx';

export function Home() {
  return (
    <section className="page home">
      <p className="eyebrow"><span className="square" aria-hidden="true" />A sample year</p>
      <h1 data-heading tabIndex={-1}>Your year in code. Press play.</h1>
      <p className="lede">Loopfolio turns a year of GitHub activity into a record you can play, explore and keep. The sample year is fictional.</p>
      <div className="actions">
        <Link href="/demo" className="pill">Try the sample <Icon name="next" /></Link>
        <Link href="/app" className="pill pill-quiet">Open app</Link>
      </div>
    </section>
  );
}

const notes: Record<string, [string, string]> = {
  '/demo': ['The sample', 'The fictional year for Ayo arrives in a later step. Until then this page is a placeholder.'],
  '/how-it-works': ['How it works', 'What is measured, and how a number becomes a moment. Written in a later step.'],
  '/soundtrack': ['Soundtrack', 'Credits and cleared previews appear here once playback is built.'],
  '/privacy': ['Privacy', 'The data journey, revoking access and erasing local data are explained here in a later step.']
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
