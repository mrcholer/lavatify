import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Heart, Link2, LoaderCircle, Play, Plus, Trash2, X } from '../lib/icons';
import type { AlbumCollection, Track, UserLibrary } from '../lib/music';
import { Artwork } from './artwork';
type Props={shelf:string;onShelf:(id?:string)=>void;profile:UserLibrary|null;dj:boolean;disabled:boolean;row:(track:Track,index:number)=>React.ReactNode;action:(data:Record<string,unknown>)=>Promise<boolean>;onSearch:()=>void};
export function MusicLibrary({shelf,onShelf,profile,dj,disabled,row,action,onSearch}:Props){
  const [url,setUrl]=useState(''),[reading,setReading]=useState(false),[error,setError]=useState('');
  const [review,setReview]=useState<{album:AlbumCollection;importId:string}|null>(null),[selected,setSelected]=useState<AlbumCollection|null>(null);
  useEffect(()=>{
    if(!shelf || shelf==='liked')return;
    let active=true;
    setReading(true);
    void fetch('/api/albums?id='+encodeURIComponent(shelf)).then(async response=>{
      const data=await response.json();
      if(!response.ok)throw Error(data.error||'Could not load the collection.');
      if(active)setSelected(data);
    }).catch(error=>{if(active)setError(error.message)}).finally(()=>{if(active)setReading(false)});
    return ()=>{active=false};
  },[shelf]);
  async function readAlbum(){if(reading)return;setReading(true);setError('');setReview(null);try{
    const response=await fetch('/api/albums',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url})});
    const data=await response.json();if(!response.ok)throw new Error(data.error||'Could not read the collection.');setReview(data);
  }catch(e){setError(e instanceof Error?e.message:'Could not read the collection.')}finally{setReading(false)}}
  if(!profile)return <div className="empty-state" role="status"><LoaderCircle className="spin"/><h2>Loading your library</h2><p>Syncing your Discord account.</p></div>;
  if(shelf && shelf!=='liked' && !selected)return <section>
    <button className="browse-back" onClick={()=>onShelf()}><ArrowLeft/>Back to library</button>
    {error?<p role="alert">{error}</p>:<p role="status">Loading collection…</p>}
  </section>;
  if(selected)return <section><button className="browse-back" onClick={()=>onShelf()}><ArrowLeft/>Back to library</button><div className="catalogue-hero"><Artwork track={selected} large/><div><p className="overline">Imported {selected.kind||'album'}</p><h2>{selected.title}</h2><p>{selected.artist} · {selected.tracks.length} songs</p><a className="catalogue-credit" href={selected.sourceUrl} target="_blank" rel="noreferrer">View original {selected.kind||'album'} ↗</a></div></div><div className="collection-actions"><button className="primary-button" disabled={disabled||!dj} onClick={()=>void action({type:'playAlbum',albumId:selected.id})}><Play/>Play {selected.kind||'album'}</button><button className="secondary-button" disabled={disabled} onClick={()=>void action({type:'addAlbum',albumId:selected.id})}><Plus/>Add {selected.kind||'album'} to queue</button></div>{selected.notice&&<p className="collection-hint" role="status">{selected.notice}</p>}{selected.tracks.map((t,i)=><div key={`${t.id}:${i}`}>{row(t,i)}</div>)}</section>;
  return <section className="music-library">
    {shelf!=='liked'&&<form className="album-import" onSubmit={e=>{e.preventDefault();void readAlbum()}}><div><h2>Import music</h2><p>Paste a public Spotify album or playlist, or a Deezer / Apple Music album. Review the songs before saving.</p></div><label className="search-field"><Link2/><input aria-label="Album or playlist link" type="url" placeholder="Spotify album or playlist URL" value={url} onChange={e=>setUrl(e.target.value)} required maxLength={500}/></label><button className="secondary-button" disabled={reading||!url.trim()} type="submit">{reading?<LoaderCircle className="spin"/>:<Plus/>}{reading?'Reading music…':'Read link'}</button></form>}
    {error&&<p className="library-error" role="alert">{error}</p>}
    {review&&<section className="album-review" aria-label="Review music import"><div className="section-heading"><h2>Review {review.album.kind||'album'}</h2><button className="icon-button" aria-label="Cancel music import" onClick={()=>setReview(null)}><X/></button></div><div className="import-heading"><Artwork track={review.album}/><div><strong>{review.album.title}</strong><p>{review.album.artist} · {review.album.tracks.length} songs · {review.album.provider}</p><a className="catalogue-credit" href={review.album.sourceUrl} target="_blank" rel="noreferrer">View original {review.album.kind||'album'} ↗</a></div></div>{review.album.notice&&<p className="collection-hint" role="status">{review.album.notice}</p>}<ol className="import-track-list">{review.album.tracks.map((t,i)=><li key={`${t.id}:${i}`}><span>{t.title}</span><small>{t.artist}</small></li>)}</ol><div className="collection-actions"><button className="primary-button" disabled={disabled} onClick={async()=>{if(await action({type:'saveAlbum',importId:review.importId})){setReview(null);setUrl('')}}}><Check/>Save {review.album.kind||'album'}</button><span className="muted">Imports song metadata. Full audio availability depends on the music node.</span></div></section>}
    <div className="section-heading"><h2>Liked songs <small>{profile.liked.length}</small></h2><button className="primary-button" disabled={disabled||!dj||!profile.liked.length} onClick={()=>void action({type:'playLiked'})}><Play/>Play all liked songs</button></div>
    {!!profile.liked.length&&<p className="collection-hint">Play all starts a new queue with every liked song. The room DJ controls playback.</p>}
    {profile.liked.map((t,i)=><div className="liked-row" key={t.id}>{row(t,i)}<button className="icon-button" disabled={disabled} aria-label={`Unlike ${t.title}`} onClick={()=>void action({type:'like',trackId:t.id,liked:false})}><Heart fill="currentColor"/></button></div>)}
    {!profile.liked.length&&<div className="empty-state"><Heart/><h2>Keep the good ones.</h2><p>Heart a song to save it to your Discord account.</p><button className="secondary-button" onClick={onSearch}>Find music</button></div>}
    <div className="section-heading"><h2>Albums & playlists <small>{profile.albums.length}</small></h2><span>Saved to your account</span></div><div className="catalogue-grid">{profile.albums.map(album=><div className="saved-album" key={album.id}><button className="catalogue-card" disabled={reading} onClick={()=>onShelf(album.id)} aria-label={`Open ${album.title} ${album.kind||'album'}`}><Artwork track={album} large/><strong>{album.title}</strong><span>{album.kind==='playlist'?'Playlist · ':''}{album.artist} · {album.trackCount} songs</span></button><button className="icon-button" aria-label={`Remove ${album.title} ${album.kind||'album'}`} disabled={disabled} onClick={()=>void action({type:'removeAlbum',albumId:album.id})}><Trash2/></button></div>)}</div>
    {!profile.albums.length&&<p className="muted">Your imported albums and playlists will appear here.</p>}
  </section>;
}
