import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { api } from '../lib/api.ts';
import { navigate } from '../lib/router.tsx';
import { search } from '../lib/search.ts';
import type { SearchRepo } from '../lib/search.ts';
import '../styles/explore-b.css';

type Source = { years: number[]; repos: SearchRepo[]; frameworks: string[]; complete: boolean };

async function load(): Promise<Source> {
  const [years, repositories, composition] = await Promise.all([
    api.years().catch(() => null), api.repositories().catch(() => null), api.compositionAllTime().catch(() => null)
  ]);
  const byId = new Map<number, SearchRepo>();
  for (const r of [...(repositories?.mostActive ?? []), ...(repositories?.longestHistory ?? [])]) byId.set(r.id, { id: r.id, fullName: r.fullName, visibility: r.visibility });
  return {
    years: years ?? [], repos: [...byId.values()], frameworks: composition?.frameworks.map(f => f.name) ?? [],
    complete: Boolean(years && repositories && composition)
  };
}

const SearchIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21" />
  </svg>
);

export default function Search() {
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [isOpen, setOpen] = useState(false);
  const [source, setSource] = useState<Source | null>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const open = () => {
    if (dialog.current && !dialog.current.open) { dialog.current.showModal(); setOpen(true); }
  };

  // "/" opens the popover from anywhere except form fields.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable]') || dialog.current?.open) return;
      event.preventDefault();
      open();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  // Names load when the popover first opens. An incomplete load is tried again on the next open.
  useEffect(() => {
    if (isOpen && !source) load().then(setSource);
  }, [isOpen, source]);

  const results = useMemo(() => source ? search(query, source.years, source.repos, source.frameworks) : [], [source, query]);
  useEffect(() => setActive(0), [results]);
  useEffect(() => { document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' }); }, [active, id]);

  const go = (href: string) => {
    dialog.current?.close();
    navigate(href);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!results.length) return;
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((active + 1) % results.length); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((active + results.length - 1) % results.length); }
    else if (event.key === 'Enter') { event.preventDefault(); go(results[active].href); }
  };

  const status = !query.trim() ? 'Type a repository, a date such as 31 March 2024, or a framework.'
    : !source ? 'Loading names.' : results.length ? `${results.length} ${results.length === 1 ? 'result' : 'results'}.` : 'No matches.';

  return (
    <>
      <button ref={button} type="button" className="xb-search-button" onClick={open} aria-haspopup="dialog">
        <SearchIcon /><span className="xb-search-label">Search</span>
      </button>
      <dialog ref={dialog} className="xb-search" aria-label="Search"
        onClose={() => {
          setOpen(false); setQuery('');
          if (source && !source.complete) setSource(null);
          button.current?.focus();
        }}
        onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); dialog.current?.close(); } }}
        onClick={event => { if (event.target === dialog.current) dialog.current?.close(); }}>
        <div className="xb-search-box">
          <label htmlFor={`${id}-input`} className="xb-search-title">Search repositories, dates and frameworks</label>
          <input ref={input} id={`${id}-input`} type="search" role="combobox" autoComplete="off" spellCheck={false} autoFocus
            aria-expanded={results.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list"
            aria-activedescendant={results.length ? `${id}-${active}` : undefined}
            value={query} onChange={event => setQuery(event.target.value)} onKeyDown={onKeyDown} />
          <p className="note" role="status">{status}{source && !source.complete && ' Some names could not be loaded.'}</p>
          <ul id={`${id}-list`} role="listbox" aria-label="Results" className="xb-search-list" hidden={!results.length}>
            {results.map((hit, i) => (
              <li key={hit.href + hit.label} id={`${id}-${i}`} role="option" aria-selected={i === active}
                onMouseMove={() => i !== active && setActive(i)} onClick={() => go(hit.href)}>
                <span className="xb-hit-label">{hit.label}</span><span className="note">{hit.detail}</span>
              </li>
            ))}
          </ul>
          <p className="note">Press <kbd>/</kbd> on any page to open search. Press Escape to close.</p>
        </div>
      </dialog>
    </>
  );
}
