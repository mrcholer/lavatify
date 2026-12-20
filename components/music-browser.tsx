import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, History, ChevronRight, LoaderCircle, Search, Pause, Play, Plus } from '../lib/icons';
import { catalogueNames, type Album, type Artist, type MusicDetail, type MusicResults, type Track } from '../lib/music';
import { demoMatches, moodFor } from '../lib/discovery';
import { correctionFor, ranked, sameSong, topResult, uniqueSongs } from '../lib/smart-search';
import { MixShelf } from './room-discovery';
import { Artwork } from './artwork';
import { ArtistHero } from './artist-hero';

type Selection = { kind: 'artist' | 'album'; id: string };
export type SearchTab = 'all' | 'songs' | 'artists' | 'albums' | 'liked';
type Props = { tab:SearchTab; setTab:(value:SearchTab)=>void; playing:Track|null; demo: boolean; query:string; local:Track[]; liked:Track[]; recent:string[]; clearHistory:()=>void;
  onSearch:(value:string)=>void; onRequest:(track:Track)=>void; onSelect:()=>void; initialSelection?: Selection | null; row: (track: Track, index: number) => React.ReactNode; onNavigate?: () => void; onAlbum?: (id:string,play:boolean)=>void; onPlayTrack?: (track:Track)=>void; onSaveAlbum?: (id:string)=>Promise<boolean>; savedAlbumUrls?:string[]; canPlay?:boolean; disabled?:boolean };
const empty: MusicResults = { tracks: [], artists: [], albums: [] };
const merge = <T extends {id:string}>(previous:T[], next:T[]) => [...new Map([...previous,...next].map(item=>[item.id,item])).values()];
export function MusicBrowser({ tab, setTab, playing, demo, query, local, liked, recent, clearHistory, onSearch, onRequest, onSelect, initialSelection = null, row, onNavigate, onAlbum, onPlayTrack, onSaveAlbum, savedAlbumUrls=[], canPlay=false, disabled=false }: Props) {
  const [remote, setResult] = useState<MusicResults>(empty);
  const term=query.trim();
  const lookup=moodFor(term)?.query??term;
  const [retry,setRetry]=useState(0);
  const [history, setHistory] = useState<Selection[]>(initialSelection ? [initialSelection] : []), [detail, setDetail] = useState<MusicDetail | null>(null);
  const [filter, setFilter] = useState(''), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [loadingMore,setLoadingMore]=useState(false),[pageError,setPageError]=useState(''),[expandedSongs,setExpandedSongs]=useState(false);
  const generation=useRef(0);
  const releasesRef=useRef<HTMLDivElement>(null);
  const selected = history.at(-1), kind = selected?.kind, id = selected?.id;
  const likedOnly=tab==='liked'&&!selected;
  const artistFilter=kind==='artist'?filter:'';
  function paramsFor(type?:Selection['kind'], entryId?:string) {
    return new URLSearchParams(type&&entryId?{kind:type,id:entryId,...(type==='artist'?{filter:artistFilter}:{})}:{q:lookup});
  }
  useEffect(() => {
    if (likedOnly) { setLoading(false); setPageError(''); return; }
    let active = true;
    const requestGeneration=++generation.current;setLoadingMore(false);setPageError('');setExpandedSongs(false);
    const timer = setTimeout(() => {
      setLoading(true); setError(''); if(!kind)setDetail(null);
      const params = new URLSearchParams(kind&&id?{kind,id,...(kind==='artist'?{filter:artistFilter}:{})}:{q:lookup});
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
    }, (kind && !artistFilter) || !term ? 0 : 220);
    return () => { active = false; generation.current=requestGeneration+1; clearTimeout(timer); };
  }, [query, lookup, term, kind, id, artistFilter, demo, retry, likedOnly]);
  async function loadMore(section:'songs'|'artists'|'albums') {
    const current=selected?detail:remote, cursor=section==='songs'?current?.nextTracksOffset:section==='artists'?current?.nextArtistsOffset:current?.nextAlbumsOffset;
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
  function open(kind: Selection['kind'], id: string) { onSelect(); setDetail(null);setHistory(h => [...h, { kind, id }]); setFilter(''); setLoading(true); onNavigate?.(); }
  function card(item: Artist | Album) {
    const isArtist = 'name' in item, title = isArtist ? item.name : item.title;
    return <button title={title} aria-label={`${title} ${isArtist ? 'Artist' : 'Album'}`} className={`catalogue-card ${isArtist ? 'artist-card' : ''}`} key={`${isArtist ? 'artist' : 'album'}:${item.id}`} onClick={() => open(isArtist ? 'artist' : 'album', item.id)}>
      <Artwork track={item} large round={isArtist} /><strong dir="auto">{title}</strong><span dir="auto">{isArtist ? 'Artist' : [item.trackCount?`${item.trackCount} songs`:item.year, item.artist || 'Album'].filter(Boolean).join(' · ')}</span>{item.provider&&<small className="catalogue-source">{catalogueNames[item.provider]}</small>}
    </button>;
  }
  const filteredTracks = (detail?.artist?detail.tracks:detail?.tracks.filter(t => `${t.title} ${t.artist}`.toLocaleLowerCase().includes(filter.toLocaleLowerCase()))) || [];
  const filteredAlbums = detail?.albums || [];
  const owner = detail?.album || detail?.artist;
  const localHits=term && !likedOnly && !selected?ranked(term,uniqueSongs(local),true):[];
  const likedHits=likedOnly?ranked(term,liked,true):[];
  const result:MusicResults={
    ...remote,
    tracks:ranked(term,uniqueSongs([...remote.tracks,...localHits])),
    artists:ranked(term,remote.artists),
    albums:ranked(term,remote.albums),
  };
  const page=selected?detail:result;
  const unavailable=page?.unavailable;
  const featured=result.featuredAlbums||[],regularAlbums=result.albums.filter(album=>!featured.some(item=>item.id===album.id||!!item.sourceUrl&&item.sourceUrl===album.sourceUrl));
  const saved=!!detail?.album?.sourceUrl&&savedAlbumUrls.includes(detail.album.sourceUrl);
  const top=term && !selected && tab==='all' ? topResult(term,result) : undefined;
  const correction=top && !loading ? correctionFor(term,result) : undefined;
  const showSongs=(tab==='all'||tab==='songs') && result.tracks.length>0;
  function spotlight(item:Artist|Album|Track){
    const artist='name' in item, song='duration' in item;
    const pause=song && canPlay && sameSong(item,playing);
    const title=artist?item.name:item.title;
    const kind=artist?'Artist':song?'Song':'Album';
    return <section className="top-result">
      <h2>Top result</h2>
      <button disabled={song&&disabled} onClick={()=>song?(canPlay?onPlayTrack?.(item):onRequest(item)):open(artist?'artist':'album',item.id)}
        aria-label={`${song?canPlay?pause?'Pause':'Play':'Request':'Open'} top result ${title}`}>
        <Artwork track={item} round={artist}/>
        <strong dir="auto">{title}</strong>
        <span>{kind}{!artist&&' · '+item.artist}</span>
        <i>{song?(canPlay?(pause?<Pause/>:<Play/>):<Plus/>):<ChevronRight/>}</i>
      </button>
    </section>;
  }
  return <section className={`music-browser ${selected?'detail-view':''} ${kind==='artist'?'artist-view':''}`} aria-busy={loading}>
    {!selected&&<div className="browser-search">
      <div className="search-tabs" role="group" aria-label="Search filters">{(['all','songs','artists','albums','liked'] as const).map(t=>
        <button key={t} className={tab===t?'active':''} aria-pressed={tab===t} onClick={()=>{setTab(t);onNavigate?.()}}>{t[0].toUpperCase()+t.slice(1)}</button>)}
      </div>
    </div>}
    {!selected && tab==='all' && !term && <>
      {recent.length>0&&<section className="recent-terms">
        <div className="shelf-heading"><h2>Recent searches</h2><button onClick={clearHistory}>Clear history</button></div>
        <div>{recent.map(label=><button key={label} onClick={()=>onSearch(label)}><History/>{label}</button>)}</div>
      </section>}
      <MixShelf grid onSearch={onSearch}/>
    </>}
    {selected&&<button className="browse-back browser-back" onClick={() => { setDetail(null);setHistory(h => h.slice(0, -1)); setFilter(''); setLoading(true); onNavigate?.(); }}><ArrowLeft />{history.length > 1 ? 'Back to artist' : 'Back to search'}</button>}
    {likedOnly?<section>
      <div className="section-heading"><h2>Liked Songs</h2><span>{likedHits.length} songs</span></div>
      {likedHits.map((track,i)=>row(track,i))}
      {!likedHits.length&&<p className="muted">{term?'No liked songs match this search.':'Like a song to find it here.'}</p>}
    </section>:<>
    {!!unavailable?.length&&!loading&&<p className="muted" role="status">{unavailable.join(', ')} results are temporarily unavailable. Other results are still shown.</p>}
    {!!page?.unavailableSources?.length&&!loading&&<p className="muted" role="status">Some search results are temporarily unavailable. You can still browse the available music.</p>}
    {error && !selected && localHits.length>0 && <p className="muted" role="status">Catalogue offline. Showing matches from your room and library. <button className="text-link" onClick={()=>setRetry(n=>n+1)}>Retry</button></p>}
    {error && (selected||!localHits.length) ? <div className="empty-state" role="alert"><Search /><h2>Couldn’t load music</h2><p>{error}</p><button className="secondary-button" onClick={()=>setRetry(n=>n+1)}>Retry search</button></div> : loading && !owner ? <>
      {!selected && (tab==='all'||tab==='songs') && localHits.length>0 && <section className="instant-results">
        <div className="section-heading"><h2>In your room & library</h2></div>
        {localHits.slice(0,5).map((t,i)=>row(t,i))}
      </section>}
      <div className="catalogue-loading" role="status"><LoaderCircle className="spin" /><span>Finding your music…</span><div className="skeleton-grid">{[1, 2, 3, 4].map(i => <div className="skeleton" key={i} />)}</div></div></> : selected && owner ? <>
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
      {correction&&<p className="search-correction">Did you mean <button onClick={()=>onSearch(correction)}>{correction}</button>?</p>}
      {(top||showSongs)&&<div className={top&&showSongs?'results-pair':'results-list'}>
        {top&&spotlight(top)}
        {showSongs&&<section className="song-results">
          <div className="section-heading"><h2>{result.sources?.length===0?'Demo songs':term?'Songs':'Popular right now'}</h2>
            {tab==='all'&&(result.tracks.length>4||result.nextTracksOffset!==undefined)&&<button onClick={()=>{setTab('songs');onNavigate?.()}}>Show all songs <ChevronRight/></button>}
          </div>
          {result.tracks.slice(0,tab==='all'?(term?4:8):undefined).map((t,i)=>row(t,i))}
          {tab==='songs'&&result.nextTracksOffset!==undefined&&<button className="browse-back" disabled={loadingMore} onClick={()=>void loadMore('songs')}>{loadingMore?'Loading…':'Load more songs'}<ChevronRight/></button>}
        </section>}
      </div>}
      {(tab==='all'||tab==='albums')&&featured.length>0&&<><div className="section-heading"><h2>Featured albums</h2><span>{featured.length} albums</span></div><div className="catalogue-grid featured-albums">{featured.map(card)}</div></>}
      {(tab === 'all' || tab === 'artists') && result.artists.length > 0 && <><div className="section-heading"><h2>Artists</h2>{tab === 'all' && <button onClick={() => setTab('artists')}>Show all <ChevronRight /></button>}</div><div className="catalogue-grid">{result.artists.slice(0, tab === 'all' ? 4 : undefined).map(card)}</div>{tab==='artists'&&result.nextArtistsOffset!==undefined&&<button className="browse-back" disabled={loadingMore} onClick={()=>void loadMore('artists')}>{loadingMore?'Loading…':'Load more artists'}<ChevronRight/></button>}</>}
      {(tab === 'all' || tab === 'albums') && regularAlbums.length > 0 && <><div className="section-heading"><h2>Albums</h2>{tab==='all'&&<button onClick={()=>setTab('albums')}>Show all <ChevronRight/></button>}</div><div className="catalogue-grid">{regularAlbums.slice(0,tab==='all'?8:undefined).map(card)}</div>{tab==='albums'&&result.nextAlbumsOffset!==undefined&&<button className="browse-back" disabled={loadingMore} onClick={()=>void loadMore('albums')}>{loadingMore?'Loading…':'Load more albums'}<ChevronRight/></button>}</>}
      {(term||tab!=='all')&&!((tab === 'all' && (result.tracks.length || result.artists.length || result.albums.length || featured.length)) || (tab === 'songs' && result.tracks.length) || (tab === 'artists' && result.artists.length) || (tab === 'albums' && (result.albums.length || featured.length))) && <div className="empty-state"><Search /><h2>No {tab === 'all' ? 'music' : tab} found</h2><p>Try another song, artist or album name.</p></div>}
      {!error&&result.sources?.length !== 0 && <p className="catalogue-credit">Music metadata from {(result.sources||['deezer','apple']).map(s=>catalogueNames[s]).join(' and ')}. Audio availability depends on the connected music sources.</p>}
    </>}
    </>}
    {pageError&&<p className="muted" role="alert">{pageError} Your loaded results are still available; try loading more again.</p>}
    {!likedOnly&&page?.notice&&!loading&&<p className="catalogue-credit">{page.notice}</p>}
  </section>;
}
