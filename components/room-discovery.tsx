import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { moods } from '../lib/discovery';
import { ChevronLeft, ChevronRight, AudioLines, Play, Plus } from '../lib/icons';
import { catalogue, type Album, type MusicResults, type RoomSnapshot, type Track } from '../lib/music';
import { sameSong, uniqueSongs } from '../lib/smart-search';
import { Artwork } from './artwork';

let cached: { data: MusicResults; until: number } | undefined;
let request: Promise<MusicResults> | undefined;
function discover() {
  if (cached && cached.until > Date.now()) return Promise.resolve(cached.data);
  return request ??= fetch('/api/search').then(async response=>{
    if(!response.ok)throw Error('Discovery unavailable');
    const data:MusicResults=await response.json();
    cached={data,until:Date.now()+300000};
    return data;
  }).finally(()=>{request=undefined});
}

export function MixArt({index}:{index:number}) {
  const mood=moods[index];
  return <span className="mix-art" style={{backgroundPosition:`${index%3*50}% ${Math.floor(index/3)*100}%`,'--mix':mood.color} as CSSProperties} aria-hidden="true">
    <AudioLines/><b>{mood.name}</b>
  </span>;
}

export function MixShelf({onSearch,grid=false}:{onSearch:(term:string)=>void;grid?:boolean}) {
  const shelf=useRef<HTMLDivElement>(null);
  const [edges,setEdges]=useState({start:true,end:false});
  useEffect(()=>{
    const el=shelf.current;
    if(!el || grid)return;
    function update(){
      if(el)setEdges({start:el.scrollLeft<2,end:el.scrollWidth-el.clientWidth-el.scrollLeft<2});
    }
    const observer=new ResizeObserver(update);
    observer.observe(el);
    el.addEventListener('scroll',update);
    return ()=>{observer.disconnect();el.removeEventListener('scroll',update)};
  },[grid]);
  function shift(direction:number) {
    const el=shelf.current;
    if(el)el.scrollBy({left:direction*el.clientWidth,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  }
  return <section className="mix-shelf">
    <div className="shelf-heading"><h2>{grid?'Browse by mood':'Discover mixes'}</h2>
      {!grid && !(edges.start&&edges.end) && <div>
        <button className="icon-button" aria-label="Previous mixes" disabled={edges.start} onClick={()=>shift(-1)}><ChevronLeft/></button>
        <button className="icon-button" aria-label="Next mixes" disabled={edges.end} onClick={()=>shift(1)}><ChevronRight/></button>
      </div>}
    </div>
    <div className={grid?'mix-grid':'mix-strip'} ref={shelf}>
      {moods.map((m,i)=><button key={m.query} className="mix-card" onClick={()=>onSearch(m.query)} aria-label={m.name+' · '+m.genre}>
        <MixArt index={i}/><strong>{m.name}</strong><small>{m.genre}</small>
      </button>)}
    </div>
  </section>;
}

type Props={
  room:RoomSnapshot; liked:Track[]; dj:boolean; disabled:boolean;
  onAlbum:(id:string)=>void; onSearch:(term:string)=>void; onSong:(track:Track)=>void;
};

export function RoomDiscovery({room,liked,dj,disabled,onAlbum,onSearch,onSong}:Props) {
  const [data,setData]=useState<MusicResults|undefined>(()=>cached?.data);
  const [tab,setTab]=useState<'All'|'Songs'|'Mixes'>('All');
  useEffect(()=>{
    let active=true;
    void discover().then(value=>{if(active)setData(value)}).catch(()=>{ /* Room picks are still usable offline. */ });
    return ()=>{active=false};
  },[]);
  const tracks=uniqueSongs([...(room.recent??[]),...liked,...room.queue.map(item=>item.track),
    ...(data?.tracks??[]),...(room.mode==='demo'?catalogue:[]),...(room.current?[room.current]:[])]);
  const albums:Album[]=data?.featuredAlbums?.length?data.featuredAlbums:data?.albums??[];
  const artists=[...new Map(tracks.map(track=>[track.artist,track])).values()].slice(0,6);
  return <section className="room-discovery" aria-label="Home">
    <div className="home-tabs" role="group" aria-label="Home filters">
      {(['All','Songs','Mixes'] as const).map(value=><button key={value} aria-pressed={tab===value} onClick={()=>setTab(value)}>{value}</button>)}
    </div>
    {tab!=='Mixes' && tracks.length>0 && <div className="quick-grid" aria-label="Quick picks">
      {tracks.slice(0,tab==='All'?6:24).map(track=><button key={track.id} disabled={disabled} onClick={()=>onSong(track)}
        title={track.title+' · '+track.artist} aria-label={`${dj?(room.playing&&sameSong(track,room.current)?'Pause':'Play'):'Request'} pick ${track.title}`}>
        <Artwork track={track}/><strong dir="auto">{track.title}</strong>
        {room.playing && sameSong(track,room.current)?<AudioLines className="active-song"/>:dj?<Play/>:<Plus/>}
      </button>)}
    </div>}
    {tab==='Songs'&&!tracks.length && <button className="secondary-button" onClick={()=>onSearch('')}>Find songs</button>}
    {tab!=='Songs'&&<MixShelf onSearch={onSearch} grid={tab==='Mixes'}/>}
    {tab==='All'&&albums.length>0&&<>
      <div className="shelf-heading"><h2>Albums to explore</h2><button onClick={()=>onSearch('')}>Browse all</button></div>
      <div className="album-shelf">{albums.slice(0,4).map(album=><button key={album.id} className="mix-card" onClick={()=>onAlbum(album.id)}>
        <Artwork track={album} large/><strong dir="auto">{album.title}</strong><small dir="auto">{album.artist}</small>
      </button>)}</div>
    </>}
    {tab==='All' && artists.length>0 && <>
      <div className="shelf-heading"><h2>Artists in rotation</h2></div>
      <div className="artist-shelf">{artists.map(track=><button key={track.artist} className="mix-card" onClick={()=>onSearch(track.artist)}>
        <Artwork track={track} large/><strong dir="auto">{track.artist}</strong><small>Artist</small>
      </button>)}</div>
    </>}
  </section>;
}
