import { createRoot } from 'react-dom/client';
import './style.css';

function Loopfolio() {
  const path = window.location.pathname;
  return (
    <>
      <header>
        <a href="/" className="wordmark" aria-label="Loopfolio home">loopfolio</a>
      </header>
      <main>
        {path === '/' ? (
          <>
            <h1>Your year in code.</h1>
            <a href="/app" className="action">Open app</a>
          </>
        ) : path === '/app' || path === '/app/' ? (
          <>
            <h1>Loopfolio app</h1>
            <p>This local preview has no account connection.</p>
            <a href="/" className="action">Back to home</a>
          </>
        ) : (
          <>
            <h1>Page not found</h1>
            <a href="/" className="action">Back to home</a>
          </>
        )}
      </main>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<Loopfolio />);
