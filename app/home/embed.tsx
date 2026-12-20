import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLudicordSession } from 'ludicord/auth';
import { useWS } from 'ludicord/ws/client';
import { AudioLines, Check, Headphones, Heart, House, Library, Pin, ListMusic, LoaderCircle, Pause, Play, Plus, Repeat2, Search, Shuffle, SkipForward, Users, Volume2, X } from '../../lib/icons';
import { catalogueNames, formatTime, skipThreshold, type RoomSnapshot, type Track, type UserLibrary } from '../../lib/music';
import { sameSong } from '../../lib/smart-search';
import { Artwork } from '../../components/artwork';
import { MusicBrowser, type SearchTab } from '../../components/music-browser';
import { publishNowPlaying } from '../../lib/now-playing';
import { MusicLibrary } from '../../components/music-library';
import { BotStatus } from '../../components/bot-status';
import { PlaybackBot } from '../../components/playback-bot';
import { RoomQueue } from '../../components/room-queue';
import { RoomDiscovery } from '../../components/room-discovery';
import { HomeWelcome } from '../../components/home-welcome';
import { HeaderSearch, useRecentSearches } from '../../components/header-search';
import { Player } from '../../components/player';
import { useRoomTheme } from '../../components/room-theme';

type Notice = { text: string; label?: string; command?: Record<string,unknown> };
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
 const [searchTab,setSearchTab]=useState<SearchTab>('all');
 const [browseSelection,setBrowseSelection]=useState<{kind:'artist'|'album';id:string}|null>(null);
 const {style,picker}=useRoomTheme(room?.current??null);
 const [notice,setNotice]=useState<Notice|null>(null);
 useEffect(()=>{
   if(!notice)return;
   const timer=setTimeout(()=>setNotice(null), notice.command?10000:3000);
   return ()=>clearTimeout(timer);
 },[notice]);
 useEffect(()=>{const off=ws.on('snapshot',data=>{if(data&&typeof data==='object'&&'queue' in data)setRoom(data as RoomSnapshot)});const offProfile=ws.on('profile',data=>{if(data&&typeof data==='object'&&'liked' in data)setProfile(data as UserLibrary)});const offError=ws.on('problem',data=>setMessage(typeof data==='string'?data:'Could not complete the action.'));return()=>{off();offProfile();offError()}},[ws]);
 useEffect(()=>{if(ws.status==='open')ws.emit('sync')},[ws,ws.status]);
 useLayoutEffect(()=>{mainRef.current?.scrollTo({top:0});if(view==='search'&&focusSearch.current){document.getElementById('music-search')?.focus({preventScroll:true});focusSearch.current=false}},[view,browseSelection,query]);
 useEffect(()=>{const dialog=roomDialogRef.current;if(!dialog)return;if(showPeople&&!dialog.open)dialog.showModal();else if(!showPeople&&dialog.open)dialog.close()},[showPeople]);
 const userId=session?.user.id;
 const liked=profile?.liked||[];
 const {recent,remember,clear}=useRecentSearches(userId);
 const [shelf,setShelf]=useState('');
 function library(id=''){
   setShelf(id);
   setView('library');
   resetScroll();
 }
 function playSong(track:Track) {
   if(!dj)return request(track);
   if(view==='search')remember(query);
   if(sameSong(track,room?.current))return void action({type:'play'});
   const queued=room?.queue.find(item=>sameSong(track,item.track));
   if(queued)void action({type:'playQueued',id:queued.id});
   else void action({type:'playTrack',trackId:track.id});
 }
 const dj=!!room && room.dj===session?.user.id,connected=ws.status==='open';
 const actionPending=useRef(false);
 const action=useCallback(async(data:Record<string,unknown>)=>{
  if(!connected||actionPending.current)return false;
  actionPending.current=true;setPending(true);setMessage('');
  // Next can try several full recordings. Keep controls locked until its
  // acknowledgement, rather than allowing a second click during fallback.
  const loading=['play','next','vote','playQueued','requeue','playTrack','playAlbum','playLiked','add','addAlbum'].includes(String(data.type));
  try{await ws.emitWithAck('action',data,{timeout:loading||data.type==='migrateLikes'?120000:40000});
   if(data.type==='remove'){
     setNotice({text:'Removed from queue',label:'Undo',command:{type:'undoRemove',id:data.id}});
   }else{
     const confirmations:Record<string,string>={
       playNext:'Playing next',add:'Song requested',requeue:'Song requested',
       undoRemove:'Request restored',move:'Queue updated',up:'Queue updated'
     };
     const text=confirmations[String(data.type)];
     if(text)setNotice(current=>current?.command?.type==='undoRemove'?current:{text});
     if(['playAlbum','playLiked'].includes(String(data.type)))setNotice(null);
   }
   return true;
  }
  catch{setMessage(m=>m||'The action did not complete. Check the room connection and try again.');return false}
  finally{actionPending.current=false;setPending(false)}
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
 function search(term='', submitted=true){
   if(view!=='search' || !term || (submitted && term!==query))setSearchTab('all');
   if(submitted && term)remember(term);
   focusSearch.current=!term;
   if(!term)document.getElementById('music-search')?.focus({preventScroll:true});
   resetScroll();
   setBrowseSelection(null);
   setQuery(term);
   setView('search');
 }
 function browse(kind:'artist'|'album',id:string){
   if(view==='search')remember(query);
   else {setSearchTab('all');setQuery('')}
   setBrowseSelection({kind,id});
   setView('search');
 }
 function like(){if(room?.current)void action({type:'like',trackId:room.current.id,liked:!liked.some(t=>t.id===room.current?.id)})}
 function request(track:Track,type:'add'|'requeue'='add'){
   if(view==='search')remember(query);
   const command={type,trackId:track.id};
   const current = sameSong(track,room?.current);
   if(current || room?.queue.some(item=>sameSong(track,item.track))){
     setNotice({text:(current?'Already playing':'Already queued')+' · '+track.title,label:'Add anyway',command});
   }else void action(command);
 }
 const volume=room?.muted?0:room?.volume||0;
 const title={room:'Listening room',search:'Search',queue:'Queue',library:'Your library'}[view];
 function trackRow(track:Track,index:number){
   const play=()=>playSong(track);
   const pause=dj && room?.playing && sameSong(track,room.current);
   return <div className={`track-row ${sameSong(track,room?.current)?'is-playing':''}`} key={track.id}>
     <button className="track-number" disabled={!connected||pending} aria-label={`${dj?pause?'Pause':'Play':'Request'} ${track.title}`} onClick={play}><span>{index+1}</span>{pause?<Pause/>:<Play/>}</button>
     <Artwork track={track}/>
     <div className="track-name">
       <button className="track-title" disabled={!connected||pending} onClick={play} title={dj?(pause?'Pause':'Play now'):'Request for the room'}><strong dir="auto">{track.title}</strong></button>
       <div className="track-credit" dir="auto">
         {track.artistId?<button className="artist-link" onClick={()=>browse('artist',track.artistId!)}>{track.artist}</button>:<span>{track.artist}</span>}
         {track.provider&&track.sourceUrl&&<a className="song-source" href={track.sourceUrl} target="_blank" rel="noreferrer" title={`View on ${catalogueNames[track.provider]}`}>{catalogueNames[track.provider]} ↗</a>}
       </div>
     </div>
     {track.albumId&&<button className="track-album" onClick={()=>browse('album',track.albumId!)}>{track.album}</button>}
     <span className="track-time">{formatTime(track.duration)}</span>
     <button className="icon-button" disabled={!connected||pending} onClick={()=>request(track)} aria-label={`Add ${track.title} to queue`} title="Add to queue"><Plus/></button>
   </div>;
 }
 return <div className="app-shell" style={style} data-view={view}>
  <header className="topbar">
    <a className="brand" href="#/home" onClick={()=>setView('room')}><AudioLines/><span>Lavatify</span></a>
    <HeaderSearch active={view==='search'} query={view==='search'?query:''} onSearch={term=>search(term,false)} onSubmit={search}/>
    <PlaybackBot room={room} connected={connected}/>
    <button className="listeners-button" onClick={openRoom} aria-label="Open room details" title="Listeners and room settings" aria-expanded={showPeople} aria-controls="room-dialog">
      <span className="listener-avatars" aria-hidden="true">{room?.listeners.slice(0,3).map(person=><Avatar key={person.id} {...person}/>)}</span>
      <Users/><span>Room</span>{room?.listeners.length||0}
    </button>
  </header>
  <aside className="sidebar">
    <nav aria-label="Music navigation">{([
      {key:'room',label:'Listening room',short:'Home',Icon:House},
      {key:'search',label:'Search',short:'Search',Icon:Search},
      {key:'queue',label:'Queue',short:'Queue',Icon:ListMusic},
      {key:'library',label:'Your library',short:'Library',Icon:Library}
    ] as const).map(({key,label,short,Icon})=>
      <button className={view===key?'active':''} key={key} aria-label={label} aria-current={view===key?'page':undefined} title={label}
        onClick={()=>{if(key==='search')search();else if(key==='library')library();else {setView(key);resetScroll()}}}>
        <Icon/><span className="nav-label" aria-hidden="true">{key==='room'?'Home':label}</span>
        <span className="nav-short" aria-hidden="true">{short}</span>{key==='queue'&&<small>{room?.queue.length||0}</small>}
      </button>)}
    </nav>
    <div className="library-links">
      <button onClick={()=>library('liked')}><span className="liked-art"><Heart fill="currentColor"/></span>
        <span><strong>Liked Songs</strong><small><Pin/> {liked.length} {liked.length===1?'song':'songs'}</small></span></button>
      {profile?.albums.map(album=><button key={album.id} onClick={()=>library(album.id)}><Artwork track={album}/>
        <span><strong>{album.title}</strong><small>{album.artist}</small></span></button>)}
      <button onClick={()=>library()}><span className="import-art"><Plus/></span><span><strong>Import music</strong><small>Album or playlist</small></span></button>
    </div>
    <div className="sidebar-label">Listening together</div>
    <button className="channel-card" onClick={openRoom}><Headphones/><div><strong>{room?.name||'Opening room'}</strong><span>{connected?'Connected':'Reconnecting'}</span></div></button>
    <div className="sidebar-bottom"><Avatar name={session?.user.displayName||'You'} avatar={session?.user.avatar||null} id={session?.user.id||''}/>
      <div><strong>{session?.user.displayName||'Connecting'}</strong><span>{dj?'Room DJ':'Listener'}</span></div><i className={connected?'online':''}/></div>
  </aside>
  <div className="content-shell">
  <main ref={mainRef} tabIndex={-1} id="music-content" aria-label={title}>{message&&<div className="message" role="alert"><span>{message}</span><button className="icon-button" onClick={()=>setMessage('')} aria-label="Dismiss message"><X/></button></div>}
  {!room?<div className="empty-state"><LoaderCircle className="spin"/><h1>Opening your listening room</h1><p>Connecting your Discord identity and shared queue.</p>{!connected&&<button className="secondary-button" onClick={()=>ws.reconnect()}>Reconnect</button>}</div>:<>
   {view!=='room'&&view!=='search'&&<div className="page-heading"><h1>{title}</h1><p>{view==='queue'?(dj?'Drag a number or focus it and use the arrow keys to reorder.':'Requests from everyone in the room.'):view==='library'?'Your liked songs, imported albums, playlists and saved preferences.':'Find songs, artists and albums.'}</p></div>}
   <BotStatus room={room} disabled={!connected||pending} onRetry={()=>{setMessage('');ws.emit('sync')}}/>
   {view==='search'?<MusicBrowser demo={room.mode==='demo'} key={`${query}:${browseSelection?.kind}:${browseSelection?.id}`} query={query} initialSelection={browseSelection}
     tab={searchTab} setTab={setSearchTab} playing={room.playing?room.current:null}
     liked={liked} local={[...liked,...room.queue.map(item=>item.track),...(room.recent??[]),...(room.current?[room.current]:[])]}
     recent={recent} clearHistory={clear} onSearch={search} onSelect={()=>remember(query)} onRequest={request} row={trackRow} onNavigate={resetScroll} onPlayTrack={playSong} canPlay={dj} disabled={!connected||pending} onAlbum={(albumId,play)=>void action({type:play?'playAlbum':'addAlbum',albumId})} onSaveAlbum={albumId=>action({type:'saveFeatured',albumId})} savedAlbumUrls={profile?.albums.map(album=>album.sourceUrl)}/>:view==='library'?<MusicLibrary key={shelf} shelf={shelf} onShelf={library} profile={profile} dj={dj} disabled={!connected||pending} row={trackRow} action={action} onSearch={()=>search()}/>:
     <div className={view==='room'?'home-grid':'queue-page'}>
       {view==='room'&&<RoomDiscovery room={room} liked={liked} dj={dj} disabled={!connected||pending}
         onSong={playSong} onAlbum={id=>browse('album',id)} onSearch={search}/>}
       <div className={view==='room'?'playing-panel':''}>
       {view==='room'&&<HomeWelcome room={room} dj={dj} disabled={!connected||pending}
         onPlay={()=>void action({type:'play'})} onSearch={()=>search()} onRoom={openRoom}/>}
       <RoomQueue key={view} preview={view==='room'} queue={room.queue} dj={dj} disabled={!connected||pending}
         action={action} request={request} onArtist={id=>browse('artist',id)}
         recent={(room.recent??[]).filter(track=>track.id!==room.current?.id)}
         onQueue={()=>setView('queue')} onSearch={()=>search()}/>
       </div>
     </div>}
  </>}</main>
  {notice&&<div className="queue-toast" role="status">
    <span title={notice.text}>{notice.text}</span>
    {notice.command&&<button disabled={!connected||pending} onClick={()=>{
      setNotice(null);
      if(notice.command)void action(notice.command);
    }}>{notice.label}</button>}
    <button className="icon-button" aria-label="Dismiss notification" onClick={()=>setNotice(null)}><X/></button>
  </div>}
  </div>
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
     <div className="room-playback-options"><h3>Playback settings</h3><p>{dj?'You control playback as the room DJ.':'The room DJ controls playback.'}</p>{picker}<label className="volume-setting"><span><Volume2/>Room volume <strong>{volume}%</strong></span><input key={`dialog:${volume}`} aria-label="Room volume in settings" type="range" min="0" max="100" defaultValue={volume} disabled={!dj||pending} onPointerUp={e=>void action({type:'volume',volume:Number(e.currentTarget.value)})} onKeyUp={e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(e.key))void action({type:'volume',volume:Number(e.currentTarget.value)})}}/></label><div className="playback-toggles"><button className={`secondary-button ${room?.shuffle?'selected':''}`} disabled={!dj||pending} aria-pressed={room?.shuffle||false} onClick={()=>void action({type:'shuffle'})}><Shuffle/>Shuffle</button><button className={`secondary-button ${room?.repeat?'selected':''}`} disabled={!dj||pending} aria-pressed={room?.repeat||false} onClick={()=>void action({type:'repeat'})}><Repeat2/>Repeat</button></div></div>
    </section>
    <section id="room-panel-activity" className="room-tab-panel" role="tabpanel" aria-labelledby="room-tab-activity" tabIndex={0} hidden={roomTab!=='activity'}><h3>Recent activity</h3><ol className="room-activity">{room?.activity.map((entry,index)=><li key={`${index}:${entry}`}><i aria-hidden="true"/><p>{entry}</p></li>)}</ol>{!room?.activity.length&&<p className="muted">Room activity will appear here.</p>}</section>
   </div>
  </dialog>
  <Player room={room} dj={dj} pending={pending} connected={connected}
    liked={liked.some(t=>t.id===room?.current?.id)} canLike={!!profile} onLike={like}
    action={action} queueOpen={view==='queue'} onQueue={()=>setView('queue')}
    themePicker={picker} message={message}/>
 </div>
}
