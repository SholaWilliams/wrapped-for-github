import { useId, useState } from 'react';
import '../styles/day.css';
import { drawCard } from '../lib/share-image.ts';
import type { ShareCard } from '../lib/share-image.ts';

/** "Save image" button. The private-names box is local state, so it is unchecked on every mount and never stored. */
export function SaveImage({ card }: { card: ShareCard }) {
  const id = useId();
  const [includePrivate, setIncludePrivate] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true); setStatus('');
    try {
      const blob = await drawCard(card, includePrivate);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = `${card.fileName}.png`;
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(`Saved ${card.fileName}.png`);
    } catch {
      setStatus('The image could not be saved.');
    } finally { setBusy(false); }
  }

  return (
    <div className="share-save">
      <button type="button" className="button" onClick={save} disabled={busy}>Save image</button>
      {card.repositories.some(r => r.private) && (
        <label className="share-check" htmlFor={id}>
          <input id={id} type="checkbox" checked={includePrivate} onChange={e => setIncludePrivate(e.target.checked)} />
          Include private repository names
        </label>
      )}
      <p className="note share-status" role="status" aria-live="polite">{status}</p>
    </div>
  );
}
