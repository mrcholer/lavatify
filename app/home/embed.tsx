import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLudicordSession } from 'ludicord/auth';
import { useWS } from 'ludicord/ws/client';
import { ArrowUp, Check, Headphones, Heart, ListMusic, LoaderCircle, Music2, Pause, Play, Plus, Radio, Repeat2, Search, Shuffle, SkipBack, SkipForward, Users, Volume2, X } from '../../lib/icons';
import { catalogueNames, formatTime, skipThreshold, type RoomSnapshot, type Track, type UserLibrary } from '../../lib/music';
import { Artwork } from '../../components/artwork';
import { MusicBrowser } from '../../components/music-browser';
import { publishNowPlaying } from '../../lib/now-playing';
import { MusicLibrary } from '../../components/music-library';
import { BotStatus } from '../../components/bot-status';
import { PlaybackBot } from '../../components/playback-bot';
import { RoomQueue } from '../../components/room-queue';
import { RoomDiscovery } from '../../components/room-discovery';
import { HomeWelcome } from '../../components/home-welcome';
import { HeaderSearch } from '../../components/header-search';
type View='room'|'search'|'queue'|'library';
type RoomTab='people'|'playback'|'activity';
const roomTabs=[{key:'people',label:'People'},{key:'playback',label:'Playback'},{key:'activity',label:'Activity'}] as const;
function Avatar({name,avatar,id}:{name:string;avatar:string|null;id:string}){const url=avatar?.startsWith('https://')?avatar:avatar&&/^\d+$/.test(id)?`https://cdn.discordapp.com/avatars/${id}/${avatar}.png?size=64`:null;return <span className="avatar">{url?<img src={url} alt=""/>:name.slice(0,2).toUpperCase()}</span>}
export default function embed(){
 const session=useLudicordSession(),ws=useWS('/ws/music');
 const mainRef=useRef<HTMLElement>(null), roomDialogRef=useRef<HTMLDialogElement>(null), focusSearch=useRef(false);
 function resetScroll(){mainRef.current?.scrollTo({top:0})}
 const [room,setRoom]=useState<RoomSnapshot|null>(null),[view,setView]=useState<View>('room'),[query,setQuery]=useState(''),[message,setMessage]=useState(''),[pending,setPending]=useState(false),[profile,setProfile]=useState<UserLibrary|null>(null),[showPeople,setShowPeople]=useState(false);
 const [roomTab,setRoomTab]=useState<RoomTab>('people');
 function openRoom(){setRoomTab('people');setShowPeople(true)}
 const [browseSelection,setBrowseSelection]=useState<{kind:'artist'|'album';id:string}|null>(null),[seekDraft,setSeekDraft]=useState<number|null>(null);
 useEffect(()=>{const off=ws.on('snapshot',data=>{if(data&&typeof data==='object'&&'queue' in data)setRoom(data as RoomSnapshot)});const offProfile=ws.on('profile',data=>{if(data&&typeof data==='object'&&'liked' in data)setProfile(data as UserLibrary)});const offError=ws.on('problem',data=>setMessage(typeof data==='string'?data:'Could not complete the action.'));return()=>{off();offProfile();offError()}},[ws]);
 useEffect(()=>{if(ws.status==='open')ws.emit('sync')},[ws,ws.status]);
 useLayoutEffect(()=>{mainRef.current?.scrollTo({top:0});if(view==='search'&&focusSearch.current){mainRef.current?.querySelector<HTMLInputElement>('.global-search input')?.focus({preventScroll:true});focusSearch.current=false}},[view,browseSelection]);
 useEffect(()=>{const dialog=roomDialogRef.current;if(!dialog)return;if(showPeople&&!dialog.open)dialog.showModal();else if(!showPeople&&dialog.open)dialog.close()},[showPeople]);
 const userId=session?.user.id;
 const liked=profile?.liked||[];
 const dj=!!room && room.dj===session?.user.id,connected=ws.status==='open';
 const actionPending=useRef(false);
 const action=useCallback(async(data:Record<string,unknown>)=>{
  if(!connected||actionPending.current)return false;
  actionPending.current=true;setPending(true);setMessage('');
  // Next can try several full recordings. Keep controls locked until its
  // acknowledgement, rather than allowing a second click during fallback.
  const loading=['play','next','vote','playTrack','playAlbum','playLiked','add','addAlbum'].includes(String(data.type));
  try{await ws.emitWithAck('action',data,{timeout:loading||data.type==='migrateLikes'?120000:40000});return true}
  catch{setMessage(m=>m||'The action did not complete. Check the room connection and try again.');return false}
  finally{actionPending.current=false;setPending(false);setSeekDraft(null)}
 },[connected,ws]);
 const migrationAttempt=useRef<string|null>(null);
 useEffect(()=>{
   if(!userId||!profile||!connected||pending||migrationAttempt.current===userId)return;
   migrationAttempt.current=userId;
   try{
     const key=`lavatify:likes:${userId}`,saved=JSON.parse(localStorage.getItem(key)||'[]');
     const trackIds=Array.isArray(saved)?saved.filter(t=>t&&typeof t.id==='string').map(t=>t.id):[];
     if(trackIds.length)void action({type:'migrateLikes',trackIds}).then(ok=>{if(ok)try{localStorage.removeItem(key)}catch{/* Account copy is already durable. */}});
   }catch{setMessage('Local likes could not be migrated. Your account library is still available.');}
 },[userId,profile,connected,pending,action]);
 useEffect(()=>{publishNowPlaying({room,connected,pending,dj,message,action})},[room,connected,pending,dj,message,action]);
 useEffect(()=>()=>publishNowPlaying(null),[]);
 function search(term=''){
   focusSearch.current=true;
   setBrowseSelection(null);
   setQuery(term);
   setView('search');
 }
 function browse(kind:'artist'|'album',id:string){setBrowseSelection({kind,id});setView('search')}
 function like(){if(room?.current)void action({type:'like',trackId:room.current.id,liked:!liked.some(t=>t.id===room.current?.id)})}
 const position = seekDraft ?? room?.position ?? 0;
 const elapsed = Math.min(100, 100 * position / (room?.current?.duration || 1));
 const title={room:'Listening room',search:'Search',queue:'Queue',library:'Your library'}[view];
 function trackRow(track:Track,index:number,requestedBy?:string,id?:string){return <div className={`track-row ${id?'queue-track-row':''} ${room?.current?.id===track.id?'is-playing':''}`} key={id||track.id}><button className="track-number" disabled={!connected||pending||!!id&&!dj} aria-label={`${dj?'Play':'Request'} ${track.title}`} onClick={()=>void action({type:dj?'playTrack':'add',trackId:track.id})}><span>{index+1}</span><Play/></button><Artwork track={track}/><div className="track-name"><button className="track-title" disabled={!connected||pending||!!id&&!dj} onClick={()=>void action({type:dj?'playTrack':'add',trackId:track.id})} title={dj?'Play now':'Request for the room'}><strong dir="auto">{track.title}</strong></button><div className="track-credit" dir="auto">{track.artistId?<button className="artist-link" onClick={()=>browse('artist',track.artistId!)}>{track.artist}</button>:<span>{track.artist}</span>}{!requestedBy&&track.provider&&track.sourceUrl&&<a className="song-source" href={track.sourceUrl} target="_blank" rel="noreferrer" title={`View on ${catalogueNames[track.provider]}`}>{catalogueNames[track.provider]} ↗</a>}</div></div>{!requestedBy&&track.albumId&&<button className="track-album" onClick={()=>browse('album',track.albumId!)}>{track.album}</button>}{requestedBy&&<span className="requested-by">{requestedBy}</span>}<span className="track-time">{formatTime(track.duration)}</span>{id?<div className="row-actions">{dj&&<><button className="icon-button" disabled={pending||index===0} onClick={()=>void action({type:'up',id})} aria-label={`Move ${track.title} up`}><ArrowUp/></button><button className="icon-button" disabled={pending} onClick={()=>void action({type:'remove',id})} aria-label={`Remove ${track.title}`}><X/></button></>}</div>:<button className="icon-button" disabled={!connected||pending} onClick={()=>void action({type:'add',trackId:track.id})} aria-label={`Add ${track.title} to queue`} title="Add to queue"><Plus/></button>}</div>}
 return <div className="app-shell">
  <header className="topbar"><a className="mobile-brand" href="#/home" onClick={()=>setView('room')}>Lavatify</a><PlaybackBot room={room} connected={connected}/>{view!=='search'&&<HeaderSearch onSearch={search}/>}<button className="listeners-button" onClick={openRoom} aria-label="Open room details" title="Listeners and room settings" aria-expanded={showPeople} aria-controls="room-dialog"><span className="listener-avatars" aria-hidden="true">{room?.listeners.slice(0,3).map(person=><Avatar key={person.id} {...person}/>)}</span><Users/><span>Room</span>{room?.listeners.length||0}</button></header>
  <aside className="sidebar"><a className="brand" href="#/home" onClick={()=>setView('room')}><span className="brand-mark" aria-hidden="true"><i/><i/><i/><i/><i/></span><span className="brand-name">Lavatify</span></a><div className="sidebar-label">Menu</div><nav aria-label="Music navigation">{([{key:'room',label:'Listening room',short:'Room',Icon:Radio},{key:'search',label:'Search',short:'Search',Icon:Search},{key:'queue',label:'Queue',short:'Queue',Icon:ListMusic},{key:'library',label:'Your library',short:'Library',Icon:Heart}] as const).map(({key,label,short,Icon})=><button className={view===key?'active':''} key={key} aria-label={label} aria-current={view===key?'page':undefined} title={label} onClick={()=>{setView(key);if(key==='search')setBrowseSelection(null)}}><Icon/><span className="nav-label" aria-hidden="true">{label}</span><span className="nav-short" aria-hidden="true">{short}</span>{key==='queue'&&<small>{room?.queue.length||0}</small>}</button>)}</nav><div className="sidebar-label">Voice channel</div><div className="channel-card"><Headphones/><div><strong>{room?.name||'Opening room'}</strong><span>{connected?'Connected':'Reconnecting'}</span></div></div><div className="sidebar-bottom"><Avatar name={session?.user.displayName||'You'} avatar={session?.user.avatar||null} id={session?.user.id||''}/><div><strong>{session?.user.displayName||'Connecting'}</strong><span>{dj?'Room DJ':'Listener'}</span></div><i className={connected?'online':''}/></div></aside>
  <div className="content-shell">
  <main ref={mainRef} tabIndex={-1} id="music-content" aria-label={title}>{message&&<div className="message" role="alert"><span>{message}</span><button className="icon-button" onClick={()=>setMessage('')} aria-label="Dismiss message"><X/></button></div>}
  {!room?<div className="empty-state"><LoaderCircle className="spin"/><h1>Opening your listening room</h1><p>Connecting your Discord identity and shared queue.</p>{!connected&&<button className="secondary-button" onClick={()=>ws.reconnect()}>Reconnect</button>}</div>:<>
   {view!=='room'&&<div className="page-heading"><h1>{title}</h1><p>{view==='queue'?'Requests from everyone, played in order.':view==='library'?'Your liked songs, imported albums, playlists and saved preferences.':'Find songs, artists and albums.'}</p></div>}
   <BotStatus room={room} disabled={!connected||pending} onRetry={()=>{setMessage('');ws.emit('sync')}}/>
   {view==='room'&&<HomeWelcome room={room} dj={dj} disabled={!connected||pending}
     onPlay={()=>void action({type:'play'})} onSearch={()=>search()} onLibrary={()=>setView('library')} onRoom={openRoom}/>}
   {view==='search'?<MusicBrowser demo={room.mode==='demo'} key={`${query}:${browseSelection?.kind}:${browseSelection?.id}`} initialQuery={query} initialSelection={browseSelection} row={trackRow} onNavigate={resetScroll} onPlayTrack={track=>void action({type:'playTrack',trackId:track.id})} canPlay={dj} disabled={!connected||pending} onAlbum={(albumId,play)=>void action({type:play?'playAlbum':'addAlbum',albumId})} onSaveAlbum={albumId=>action({type:'saveFeatured',albumId})} savedAlbumUrls={profile?.albums.map(album=>album.sourceUrl)}/>:view==='library'?<MusicLibrary profile={profile} dj={dj} disabled={!connected||pending} row={trackRow} action={action} onSearch={()=>search()}/>:
     <div className={view==='room'?'room-columns':'queue-page'}>
       <RoomQueue key={view} preview={view==='room'} queue={room.queue} row={trackRow}
         onQueue={()=>setView('queue')} onSearch={()=>search()}/>
       {view==='room'&&<RoomDiscovery onAlbum={id=>browse('album',id)} onSearch={search}/>}
     </div>}
  </>}</main></div>
  <dialog ref={roomDialogRef} id="room-dialog" className="room-dialog" aria-labelledby="room-dialog-title" onClose={()=>setShowPeople(false)} onCancel={()=>setShowPeople(false)} onClick={e=>{if(e.target===e.currentTarget)setShowPeople(false)}}>
   <div className="room-dialog-heading"><div><h2 id="room-dialog-title">Your room</h2><p>{room?.name||'Listening room'}</p></div><button className="icon-button close-people" autoFocus onClick={()=>setShowPeople(false)} aria-label="Close listeners"><X/></button></div>
   <div className="room-tabs" role="tablist" aria-label="Room details">{roomTabs.map(({key,label},index)=><button key={key} id={`room-tab-${key}`} type="button" role="tab" aria-selected={roomTab===key} aria-controls={`room-panel-${key}`} tabIndex={roomTab===key?0:-1} onClick={()=>setRoomTab(key)} onKeyDown={event=>{const next=event.key==='ArrowRight'?(index+1)%roomTabs.length:event.key==='ArrowLeft'?(index+roomTabs.length-1)%roomTabs.length:event.key==='Home'?0:event.key==='End'?roomTabs.length-1:null;if(next===null)return;event.preventDefault();setRoomTab(roomTabs[next].key);event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()}}>{label}</button>)}</div>
   <div className="room-panel">
    <section id="room-panel-people" className="room-tab-panel" role="tabpanel" aria-labelledby="room-tab-people" tabIndex={0} hidden={roomTab!=='people'}>
     <div className="room-section-heading"><h3>Listeners</h3><span>{room?.listeners.length||0}</span></div>
     <div className="people-list">{room?.listeners.map(person=><div className="person" key={person.id}><Avatar {...person}/><div><strong>{person.name}{person.id===session?.user.id?' (you)':''}</strong><span>{room.mode==='demo'?'In this local room':'In voice channel'}</span></div>{person.id===room.dj&&<span className="dj-badge">DJ</span>}</div>)}</div>
     <div className="vote-card"><h3>Skip this song</h3><p>Vote with the room to skip the current track.</p><button className="secondary-button" disabled={!room?.current||pending||!connected||room?.votes.includes(session?.user.id||'')} onClick={()=>void action({type:'vote'})}>{room?.votes.includes(session?.user.id||'')?<Check/>:<SkipForward/>}Vote to skip <span>{room?.votes.length||0}/{skipThreshold(room?.listeners.length||1)}</span></button></div>
    </section>
    <section id="room-panel-playback" className="room-tab-panel" role="tabpanel" aria-labelledby="room-tab-playback" tabIndex={0} hidden={roomTab!=='playback'}>
     <div className="room-playback-options"><h3>Playback settings</h3><p>{dj?'You control playback as the room DJ.':'The room DJ controls playback.'}</p><label className="volume-setting"><span><Volume2/>Room volume <strong>{room?.volume||0}%</strong></span><input key={`dialog:${room?.volume}`} aria-label="Room volume in settings" type="range" min="0" max="100" defaultValue={room?.volume||0} disabled={!dj||pending} onPointerUp={e=>void action({type:'volume',volume:Number(e.currentTarget.value)})} onKeyUp={e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(e.key))void action({type:'volume',volume:Number(e.currentTarget.value)})}}/></label><div className="playback-toggles"><button className={`secondary-button ${room?.shuffle?'selected':''}`} disabled={!dj||pending} aria-pressed={room?.shuffle||false} onClick={()=>void action({type:'shuffle'})}><Shuffle/>Shuffle</button><button className={`secondary-button ${room?.repeat?'selected':''}`} disabled={!dj||pending} aria-pressed={room?.repeat||false} onClick={()=>void action({type:'repeat'})}><Repeat2/>Repeat</button></div></div>
    </section>
    <section id="room-panel-activity" className="room-tab-panel" role="tabpanel" aria-labelledby="room-tab-activity" tabIndex={0} hidden={roomTab!=='activity'}><h3>Recent activity</h3><ol className="room-activity">{room?.activity.map((entry,index)=><li key={`${index}:${entry}`}><i aria-hidden="true"/><p>{entry}</p></li>)}</ol>{!room?.activity.length&&<p className="muted">Room activity will appear here.</p>}</section>
   </div>
  </dialog>
  <footer className="player"><div className="player-track"><Artwork track={room?.current||null}/><div className="player-track-copy"><strong>{room?.current?.title||'Nothing playing yet'}</strong><span>{room?.current?.artist||'Add a track to the queue'}</span></div><button className={`icon-button ${liked.some(t=>t.id===room?.current?.id)?'selected':''}`} onClick={like} disabled={!room?.current||!profile||pending||!connected} aria-label="Like track" aria-pressed={liked.some(t=>t.id===room?.current?.id)}><Heart/></button></div><div className="player-center"><div className="transport"><button className={`icon-button ${room?.shuffle?'selected':''}`} disabled={!dj||pending} onClick={()=>void action({type:'shuffle'})} aria-label="Shuffle" aria-pressed={room?.shuffle||false}><Shuffle/></button><button className="icon-button" disabled={!dj||pending||!room?.current} onClick={()=>void action({type:'seek',position:0})} aria-label="Restart track"><SkipBack/></button><button className="play-button" disabled={!dj||pending||!connected||(!room?.current&&!room?.queue.length)} onClick={()=>void action({type:'play'})} aria-label={room?.playing?'Pause':'Play'}>{pending||room?.playbackStatus==='loading'?<LoaderCircle className="spin"/>:room?.playing?<Pause/>:<Play/>}</button><button className="icon-button" disabled={!dj||pending||!room?.current} onClick={()=>void action({type:'next'})} aria-label="Next track"><SkipForward/></button><button className={`icon-button ${room?.repeat?'selected':''}`} disabled={!dj||pending} onClick={()=>void action({type:'repeat'})} aria-label="Repeat" aria-pressed={room?.repeat||false}><Repeat2/></button></div><div className="timeline" style={{ '--elapsed': elapsed + '%' } as CSSProperties}><span>{formatTime(position)}</span><input type="range" aria-label="Seek" min="0" max={room?.current?.duration||1} value={position} aria-valuetext={formatTime(position)} onPointerCancel={()=>setSeekDraft(null)} onChange={e=>setSeekDraft(Number(e.target.value))} disabled={!dj||!room?.current||pending} onPointerUp={e=>void action({type:'seek',position:Number(e.currentTarget.value)})} onKeyUp={e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(e.key))void action({type:'seek',position:Number(e.currentTarget.value)})}}/><span>{formatTime(room?.current?.duration||0)}</span></div></div><div className="player-output"><button className={`icon-button ${view==='queue'?'selected':''}`} aria-label="Open queue" onClick={()=>setView('queue')}><ListMusic/></button><div className="player-volume"><Volume2/><input key={room?.volume} aria-label="Room volume" type="range" min="0" max="100" defaultValue={room?.volume||0} disabled={!dj||pending} onPointerUp={e=>void action({type:'volume',volume:Number(e.currentTarget.value)})} onKeyUp={e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(e.key))void action({type:'volume',volume:Number(e.currentTarget.value)})}}/></div></div></footer>
 </div>
}
