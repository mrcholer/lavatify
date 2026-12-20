import { useEffect, useRef, useState } from 'react';
import { Search, X } from '../lib/icons';
import { rememberSearch } from '../lib/smart-search';

export function useRecentSearches(userId?:string) {
  const key=userId ? 'lavatify:search:'+userId : '';
  const [history,setHistory]=useState<{key:string;terms:string[]}>({key:'',terms:[]});
  useEffect(()=>{
    if (!key) return;
    let terms:string[]=[];
    try {
      const stored=JSON.parse(localStorage.getItem(key)||'[]');
      if(Array.isArray(stored)) terms=stored.filter(value=>typeof value==='string' && value.length<=100).slice(0,8);
    } catch { /* Discord can disable storage. Keep an in-memory list. */ }
    setHistory({key,terms});
  },[key]);
  const recent=history.key===key ? history.terms : [];
  function write(terms:string[]) {
    if (!key) return;
    setHistory({key,terms});
    try {
      if(terms.length) localStorage.setItem(key,JSON.stringify(terms));
      else localStorage.removeItem(key);
    } catch { /* In-memory history still works. */ }
  }
  return {recent,remember:(term:string)=>write(rememberSearch(recent,term)),clear:()=>write([])};
}

type Props = {query:string; active:boolean; onSearch:(query:string)=>void; onSubmit:(query:string)=>void};
export function HeaderSearch({query,active,onSearch,onSubmit}:Props) {
  const input=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    function shortcut(event:KeyboardEvent) {
      const command=(event.metaKey || event.ctrlKey) && event.key.toLowerCase()==='k';
      if(!command && (event.key!=='/' || event.metaKey || event.ctrlKey))return;
      if(event.altKey || event.defaultPrevented || document.querySelector('dialog[open]'))return;
      if(!command && event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.closest('input, textarea, select')))return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    }
    document.addEventListener('keydown',shortcut);
    return ()=>document.removeEventListener('keydown',shortcut);
  },[]);
  return <form className="header-search" role="search" aria-label="Find music" onSubmit={e=>{e.preventDefault();onSubmit(query)}}>
    <button type="submit" aria-label="Search music"><Search/></button>
    <input id="music-search" ref={input} aria-keyshortcuts="/ Control+k Meta+k"
      aria-label={active?'Search songs, artists and albums':'Search music for the room'}
      placeholder="What do you want to play?" autoComplete="off" maxLength={100}
      value={query} onChange={e=>onSearch(e.target.value)}
      onKeyDown={e=>{
        if (e.key==='Escape') {
          if (query) onSearch(''); else e.currentTarget.blur();
        }
        if(e.key==='ArrowDown') {
          const match=document.querySelector<HTMLElement>('.top-result button:enabled,.music-browser .track-title:enabled,.recent-terms > div:last-child button,.music-browser .catalogue-card');
          if(match) {e.preventDefault();match.focus();}
        }
      }}/>
    {query?<button type="button" aria-label="Clear search" onClick={()=>{onSearch('');input.current?.focus()}}><X/></button>:<kbd aria-hidden="true">/</kbd>}
  </form>;
}
