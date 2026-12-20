import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Search } from '../lib/icons';

export function HeaderSearch({ onSearch }: { onSearch: (query: string) => void }) {
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      if (document.querySelector('dialog[open]') || (event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.closest('input, textarea, select')))) return;
      event.preventDefault();
      input.current?.focus();
    }
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, []);
  return <form className="header-search" role="search" aria-label="Find music" onSubmit={event => { event.preventDefault(); onSearch(query.trim()); }}>
    <Search aria-hidden="true" /><input ref={input} aria-keyshortcuts="/" aria-label="Search music for the room" placeholder="Songs, artists or albums" value={query} onChange={event => setQuery(event.target.value)} maxLength={100} autoComplete="off" type="search" />
    <kbd aria-hidden="true">/</kbd><button type="submit" aria-label="Search music"><ArrowUpRight /></button>
  </form>;
}
