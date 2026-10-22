import { useState } from 'react';
import { ArrowUpRight, Search } from '../lib/icons';

export function HeaderSearch({ onSearch }: { onSearch: (query: string) => void }) {
  const [query, setQuery] = useState('');
  return <form className="header-search" role="search" aria-label="Find music" onSubmit={event => { event.preventDefault(); onSearch(query.trim()); }}>
    <Search aria-hidden="true" /><input aria-label="Search music for the room" placeholder="Songs, artists or albums" value={query} onChange={event => setQuery(event.target.value)} maxLength={100} autoComplete="off" type="search" />
    <button type="submit" aria-label="Search music"><ArrowUpRight /></button>
  </form>;
}
