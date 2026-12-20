import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, LoaderCircle, Search, Play, Plus, X } from '../lib/icons';
import { catalogueNames, type Album, type Artist, type MusicDetail, type MusicResults, type Track } from '../lib/music';
import { demoMatches } from '../lib/discovery';
import { Artwork } from './artwork';
import { ArtistHero } from './artist-hero';

type Selection = { kind: 'artist' | 'album'; id: string };
type Props = { demo: boolean; initialQuery?: string; initialSelection?: Selection | null; row: (track: Track, index: number) => React.ReactNode; onNavigate?: () => void; onAlbum?: (id:string,play:boolean)=>void; onPlayTrack?: (track:Track)=>void; onSaveAlbum?: (id:string)=>Promise<boolean>; savedAlbumUrls?:string[]; canPlay?:boolean; disabled?:boolean };
const empty: MusicResults = { tracks: [], artists: [], albums: [] };
const merge = <T extends {id:string}>(previous:T[], next:T[]) => [...new Map([...previous,...next].map(item=>[item.id,item])).values()];
export function MusicBrowser({ demo, initialQuery = '', initialSelection = null, row, onNavigate, onAlbum, onPlayTrack, onSaveAlbum, savedAlbumUrls=[], canPlay=false, disabled=false }: Props) {
  const [query, setQuery] = useState(initialQuery), [result, setResult] = useState<MusicResults>(empty);
  const [tab, setTab] = useState<'all' | 'songs' | 'artists' | 'albums'>('all');
  const [history, setHistory] = useState<Selection[]>(initialSelection ? [initialSelection] : []), [detail, setDetail] = useState<MusicDetail | null>(null);
  const [filter, setFilter] = useState(''), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [loadingMore,setLoadingMore]=useState(false),[pageError,setPageError]=useState(''),[expandedSongs,setExpandedSongs]=useState(false);
  const generation=useRef(0);
  const releasesRef=useRef<HTMLDivElement>(null);
  const selected = history.at(-1), kind = selected?.kind, id = selected?.id;
  const artistFilter=kind==='artist'?filter:'';
  function paramsFor(type?:Selection['kind'], entryId?:string) {
    return new URLSearchParams(type&&entryId?{kind:type,id:entryId,...(type==='artist'?{filter:artistFilter}:{})}:{q:query});
  }
  useEffect(() => {
    let active = true;
    const requestGeneration=++generation.current;setLoadingMore(false);setPageError('');setExpandedSongs(false);
    const timer = setTimeout(() => {
      setLoading(true); setError(''); if(!kind)setDetail(null);
      const params = new URLSearchParams(kind&&id?{kind,id,...(kind==='artist'?{filter:artistFilter}:{})}:{q:query});
      // Ignore stale responses instead of aborting a response while the framework
      // pipes it. Debounce and server caching keep catalogue requests inexpensive.
      const showSamples = () => setResult({
        ...empty, tracks: demoMatches(query), sources: [],
        notice: 'Online catalogues are unavailable. Searching the silent demo collection.',
      });
      void fetch(`/api/search?${params}`).then(async response => {
        const data = await response.json();
        if (!response.ok) {
          if (response.status === 503 && active && demo && !kind) return showSamples();
          throw new Error(data.error || 'Music search is unavailable.');
        }
        if (active) { if (kind) setDetail(data);
          else if (demo && data.unavailableSources?.length && !data.tracks.length && !data.albums.length && !data.artists.length) showSamples();
          else setResult(data); }
      }).catch(e => {
        if (!active) return;
        if (demo && !kind && e instanceof TypeError) showSamples();
        else setError(e instanceof Error ? e.message : 'Music search is unavailable.');
      }).finally(() => { if (active) setLoading(false); });
    }, kind && !artistFilter ? 0 : 350);
    return () => { active = false; generation.current=requestGeneration+1; clearTimeout(timer); };
  }, [query, kind, id, artistFilter, demo]);
  async function loadMore(section:'songs'|'artists'|'albums') {
    const current=selected?detail:result, cursor=section==='songs'?current?.nextTracksOffset:section==='artists'?current?.nextArtistsOffset:current?.nextAlbumsOffset;
    if(cursor===undefined||loadingMore||loading)return;
    const requestGeneration=generation.current;
    setLoadingMore(true);setPageError('');
    const params=paramsFor(kind,id);params.set(section==='songs'?'tracksOffset':section==='artists'?'artistsOffset':'albumsOffset',String(cursor));
    try{
      const response=await fetch(`/api/search?${params}`),data=await response.json();
      if(!response.ok)throw new Error(data.error||'Could not load more music.');
      if(requestGeneration!==generation.current)return;
      if(selected)setDetail(previous=>previous?section==='songs'?{...previous,tracks:merge(previous.tracks,data.tracks),nextTracksOffset:data.nextTracksOffset}:{...previous,albums:merge(previous.albums,data.albums),nextAlbumsOffset:data.nextAlbumsOffset}:previous);
      else setResult(previous=>section==='songs'?{...previous,tracks:merge(previous.tracks,data.tracks),nextTracksOffset:data.nextTracksOffset}:section==='artists'?{...previous,artists:merge(previous.artists,data.artists),nextArtistsOffset:data.nextArtistsOffset}:{...previous,albums:merge(previous.albums,data.albums),nextAlbumsOffset:data.nextAlbumsOffset});
    }catch(e){if(requestGeneration===generation.current)setPageError(e instanceof Error?e.message:'Could not load more music.');}
    finally{if(requestGeneration===generation.current)setLoadingMore(false);}
  }
  function open(kind: Selection['kind'], id: string) { setDetail(null);setHistory(h => [...h, { kind, id }]); setFilter(''); setLoading(true); onNavigate?.(); }
  function card(item: Artist | Album) {
    const isArtist = 'name' in item, title = isArtist ? item.name : item.title;
    return <button title={title} aria-label={`${title} ${isArtist ? 'Artist' : 'Album'}`} className={`catalogue-card ${isArtist ? 'artist-card' : ''}`} key={`${isArtist ? 'artist' : 'album'}:${item.id}`} onClick={() => open(isArtist ? 'artist' : 'album', item.id)}>
      <Artwork track={item} large round={isArtist} /><strong dir="auto">{title}</strong><span dir="auto">{isArtist ? 'Artist' : [item.trackCount?`${item.trackCount} songs`:item.year, item.artist || 'Album'].filter(Boolean).join(' · ')}</span>{item.provider&&<small className="catalogue-source">{catalogueNames[item.provider]}</small>}
    </button>;
  }
  const filteredTracks = (detail?.artist?detail.tracks:detail?.tracks.filter(t => `${t.title} ${t.artist}`.toLocaleLowerCase().includes(filter.toLocaleLowerCase()))) || [];
  const filteredAlbums = detail?.albums || [];
  const owner = detail?.album || detail?.artist;
  const unavailable=(selected?detail:result)?.unavailable;
  const page=selected?detail:result;
  const featured=result.featuredAlbums||[],regularAlbums=result.albums.filter(album=>!featured.some(item=>item.id===album.id||!!item.sourceUrl&&item.sourceUrl===album.sourceUrl));
  const saved=!!detail?.album?.sourceUrl&&savedAlbumUrls.includes(detail.album.sourceUrl);
  function searchFor(value:string) { setQuery(value); setTab('all'); setHistory([]); setFilter(''); setLoading(true); onNavigate?.(); }
  return <section className={`music-browser ${selected?'detail-view':''} ${kind==='artist'?'artist-view':''}`} aria-busy={loading}>
    <div className="browser-search"><div className="search-field global-search"><Search aria-hidden="true" /><input aria-label="Search songs, artists and albums" placeholder="Search songs, artists or albums" value={query} maxLength={100} onChange={e => searchFor(e.target.value)} />{loading ? <LoaderCircle className="spin" aria-label="Searching" /> : query&&<button className="icon-button" aria-label="Clear search" onClick={()=>searchFor('')}><X/></button>}</div>
      {!selected&&<div className="search-tabs" role="group" aria-label="Search filters">{(['all', 'songs', 'artists', 'albums'] as const).map(t => <button key={t} className={tab === t ? 'active' : ''} aria-pressed={tab === t} onClick={() => {setTab(t);onNavigate?.();}}>{t[0].toUpperCase() + t.slice(1)}</button>)}</div>}
    </div>
    {selected&&<button className="browse-back browser-back" onClick={() => { setDetail(null);setHistory(h => h.slice(0, -1)); setFilter(''); setLoading(true); onNavigate?.(); }}><ArrowLeft />{history.length > 1 ? 'Back to artist' : 'Back to search'}</button>}
    {!!unavailable?.length&&!loading&&<p className="muted" role="status">{unavailable.join(', ')} results are temporarily unavailable. Other results are still shown.</p>}
    {!!page?.unavailableSources?.length&&!loading&&<p className="muted" role="status">Some search results are temporarily unavailable. You can still browse the available music.</p>}
    {error ? <div className="empty-state" role="alert"><Search /><h2>Couldn’t load music</h2><p>{error}</p><button className="secondary-button" onClick={() => { setHistory([]); setQuery(''); }}>Browse popular music</button></div> : loading && !owner ? <div className="catalogue-loading" role="status"><LoaderCircle className="spin" /><span>Finding your music…</span><div className="skeleton-grid">{[1, 2, 3, 4].map(i => <div className="skeleton" key={i} />)}</div></div> : selected && owner ? <>
      {detail?.artist ? <ArtistHero artist={detail.artist} firstSong={detail.tracks[0]} songCount={detail.tracks.length} releaseCount={detail.albums.length} disabled={disabled||!canPlay||loading} onPlay={onPlayTrack} onReleases={()=>releasesRef.current?.scrollIntoView({block:'start'})}/> : <div className="catalogue-hero"><Artwork track={owner} large /><div><p className="overline">Album · {catalogueNames[owner.provider||'deezer']}</p><h2 dir="auto">{'title' in owner ? owner.title : owner.name}</h2>{detail?.album && (detail.album.artistId?<button className="text-link" onClick={() => open('artist', detail.album!.artistId!)}>{detail.album.artist}<ChevronRight /></button>:<p>{detail.album.artist}</p>)}<p>{detail?.album ? [detail.album.year,`${detail.tracks.length} songs`].filter(Boolean).join(' · ') : ''}</p>{owner.sourceUrl && <a className="catalogue-credit" href={owner.sourceUrl} target="_blank" rel="noreferrer">View on {catalogueNames[owner.provider||'deezer']} ↗</a>}</div></div>}
      {detail?.album&&onAlbum&&<div className="collection-actions"><button className="primary-button" disabled={disabled||!canPlay} onClick={()=>onAlbum(detail.album!.id,true)}><Play/>Play album</button><button className="secondary-button" disabled={disabled} onClick={()=>onAlbum(detail.album!.id,false)}><Plus/>Add album to queue</button>{id?.startsWith('featured:')&&onSaveAlbum&&<button className="secondary-button" disabled={disabled||saved} onClick={()=>void onSaveAlbum(id)}>{saved?<Check/>:<Plus/>}{saved?'Saved to library':'Save to library'}</button>}<span className="muted">Uses the full album, even when you filter its songs.</span></div>}
      <label className="search-field album-filter"><Search /><input aria-label={detail?.album ? 'Search this album only' : 'Search this artist’s music'} placeholder={detail?.album ? 'Find a song in this album' : 'Find a song or release by this artist'} value={filter} onChange={e => setFilter(e.target.value)} />{loading?<LoaderCircle className="spin"/>:<span>{detail?.album ? 'This album' : 'This artist'}</span>}</label>
      {detail?.artist ? <>
        <div className="section-heading"><h2>{filter?'Songs':'Popular songs'}</h2><span>{filteredTracks.length} songs loaded</span></div>
        {loading?<p className="muted" role="status">Searching this artist’s music…</p>:<>
          {filteredTracks.slice(0,filter||expandedSongs?undefined:10).map((t,i)=>row(t,i))}
          {!filteredTracks.length&&!unavailable?.includes('songs')&&<p className="muted">No songs match for this artist. Try another title.</p>}
          {!filter&&!expandedSongs&&filteredTracks.length>10?<button className="browse-back" onClick={()=>setExpandedSongs(true)}>Show all songs <ChevronRight/></button>:detail.nextTracksOffset!==undefined&&<button className="browse-back" disabled={loadingMore} onClick={()=>void loadMore('songs')}>{loadingMore?'Loading…':'Load more songs'}<ChevronRight/></button>}
          <div className="section-heading" ref={releasesRef}><h2>Albums & releases</h2><span>{filteredAlbums.length} loaded</span></div><div className="catalogue-grid">{filteredAlbums.map(card)}</div>
          {!filteredAlbums.length&&!unavailable?.includes('albums')&&<p className="muted">No releases match for this artist.</p>}
          {detail.nextAlbumsOffset!==undefined&&<button className="browse-back" disabled={loadingMore} onClick={()=>void loadMore('albums')}>{loadingMore?'Loading…':'Load more releases'}<ChevronRight/></button>}
        </>}
      </> : <><div className="section-heading"><h2>Songs</h2><span>{filteredTracks.length} / {detail?.tracks.length}</span></div>{filteredTracks.map((t,i)=>row(t,i))}{detail?.nextTracksOffset!==undefined&&<button className="browse-back" disabled={loadingMore} onClick={()=>void loadMore('songs')}>{loadingMore?'Loading…':'Load more songs'}<ChevronRight/></button>}{!filteredTracks.length && <div className="empty-state"><Search /><h2>No songs match in this album</h2><p>Try a different song title or clear the filter.</p></div>}</>}
    </> : <>
      {!query&&tab==='all'&&<section className="search-suggestions" aria-labelledby="search-suggestions-title"><h2 id="search-suggestions-title">Find your sound</h2><div>{[{label:'Lofi & focus',query:'Lofi Girl'},{label:'Pop',query:'pop'},{label:'Hip-hop',query:'hip hop'},{label:'Jazz',query:'jazz'},{label:'Electronic',query:'electronic'},{label:'Arabic',query:'arabic'}].map(pick=><button key={pick.query} onClick={()=>searchFor(pick.query)}>{pick.label}<ChevronRight aria-hidden="true"/></button>)}</div></section>}
      {(tab==='all'||tab==='albums')&&featured.length>0&&<><div className="section-heading"><h2>Featured albums</h2><span>{featured.length} albums</span></div><div className="catalogue-grid featured-albums">{featured.map(card)}</div></>}
      {(tab === 'all' || tab === 'songs') && result.tracks.length > 0 && <><div className="section-heading"><h2>{result.sources?.length === 0 ? 'Demo songs' : query ? 'Songs' : 'Popular right now'}</h2><span>{result.tracks.length} songs loaded</span></div>{result.tracks.slice(0, tab === 'all' ? 8 : undefined).map((t,i)=>row(t,i))}{tab === 'all' && result.tracks.length > 8 && <button className="browse-back" onClick={() => setTab('songs')}>Show all songs <ChevronRight /></button>}{tab==='songs'&&result.nextTracksOffset!==undefined&&<button className="browse-back" disabled={loadingMore} onClick={()=>void loadMore('songs')}>{loadingMore?'Loading…':'Load more songs'}<ChevronRight/></button>}</>}
      {(tab === 'all' || tab === 'artists') && result.artists.length > 0 && <><div className="section-heading"><h2>Artists</h2>{tab === 'all' && <button onClick={() => setTab('artists')}>Show all <ChevronRight /></button>}</div><div className="catalogue-grid">{result.artists.slice(0, tab === 'all' ? 4 : undefined).map(card)}</div>{tab==='artists'&&result.nextArtistsOffset!==undefined&&<button className="browse-back" disabled={loadingMore} onClick={()=>void loadMore('artists')}>{loadingMore?'Loading…':'Load more artists'}<ChevronRight/></button>}</>}
      {(tab === 'all' || tab === 'albums') && regularAlbums.length > 0 && <><div className="section-heading"><h2>Albums</h2>{tab==='all'&&<button onClick={()=>setTab('albums')}>Show all <ChevronRight/></button>}</div><div className="catalogue-grid">{regularAlbums.slice(0,tab==='all'?8:undefined).map(card)}</div>{tab==='albums'&&result.nextAlbumsOffset!==undefined&&<button className="browse-back" disabled={loadingMore} onClick={()=>void loadMore('albums')}>{loadingMore?'Loading…':'Load more albums'}<ChevronRight/></button>}</>}
      {!((tab === 'all' && (result.tracks.length || result.artists.length || result.albums.length || featured.length)) || (tab === 'songs' && result.tracks.length) || (tab === 'artists' && result.artists.length) || (tab === 'albums' && (result.albums.length || featured.length))) && <div className="empty-state"><Search /><h2>No {tab === 'all' ? 'music' : tab} found</h2><p>Try another song, artist or album name.</p></div>}
      {result.sources?.length !== 0 && <p className="catalogue-credit">Music metadata from {(result.sources||['deezer','apple']).map(s=>catalogueNames[s]).join(' and ')}. Audio availability depends on the connected music sources.</p>}
    </>}
    {pageError&&<p className="muted" role="alert">{pageError} Your loaded results are still available; try loading more again.</p>}
    {page?.notice&&!loading&&<p className="catalogue-credit">{page.notice}</p>}
  </section>;
}
