import { Link } from '../lib/router.tsx';

// No API call here: this page also renders when the API answers 400 or 404.
export default function NotFound() {
  return (
    <section className="page-message">
      <h1>Nothing here</h1>
      <p>This address does not match a page or a year in the archive.</p>
      <p className="links"><Link href="/">Back to the archive</Link> <Link href="/explore">Open the latest year</Link></p>
    </section>
  );
}
