import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type TouchEvent } from 'react';
import { ChevronDown, Expand, Heart, ListMusic, LoaderCircle, Pause, Play, Repeat2, Shuffle, SkipBack, SkipForward, Volume2, VolumeX } from '../lib/icons';
import { formatTime, type RoomSnapshot } from '../lib/music';
import { Artwork } from './artwork';

type Props = {
  room: RoomSnapshot | null;
  pending: boolean;
  connected: boolean;
  dj: boolean;
  liked: boolean;
  canLike: boolean;
  onLike: () => void;
  action: (data: Record<string,unknown>) => Promise<boolean>;
  queueOpen: boolean;
  onQueue: () => void;
  themePicker: ReactNode;
  message: string;
};

const rangeKeys = ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End'];

function Seek({room, disabled, action}: Pick<Props,'room'|'action'> & { disabled:boolean }) {
  const [draft,setDraft] = useState<number|null>(null);
  const [hover,setHover] = useState<number|null>(null);
  const position = draft ?? room?.position ?? 0;
  const duration = room?.current?.duration || 0;
  async function seek(value: number) {
    await action({type:'seek',position:value});
    setDraft(null);
  }
  return <div className="timeline" style={{'--elapsed': Math.min(100,position*100/(duration||1))+'%'} as CSSProperties}>
    <span>{formatTime(position)}</span>
    <div className="scrubber">
      {hover !== null && <output aria-hidden="true" style={{left: hover*100+'%'}}>{formatTime(duration*hover)}</output>}
      <input type="range" min="0" max={duration||1} step="1000" aria-label="Seek" value={position} aria-valuetext={formatTime(position)}
        disabled={disabled || !duration} onChange={e=>setDraft(e.currentTarget.valueAsNumber)}
        onPointerMove={e=>{
          const box = e.currentTarget.getBoundingClientRect();
          setHover(Math.max(0,Math.min(1,(e.clientX-box.left)/box.width)));
        }}
        onPointerLeave={()=>setHover(null)} onPointerCancel={()=>{setDraft(null);setHover(null)}}
        onPointerUp={e=>{setHover(null);void seek(e.currentTarget.valueAsNumber)}}
        onKeyUp={e=>{if(rangeKeys.includes(e.key))void seek(e.currentTarget.valueAsNumber)}}
        onBlur={()=>setDraft(null)}/>
    </div>
    <span>{formatTime(duration)}</span>
  </div>;
}

export function Player({room, pending, connected, dj, liked, canLike, onLike, action, queueOpen, onQueue, themePicker, message}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const start = useRef<{x:number;y:number}|null>(null);
  const track = room?.current;
  const volume = room?.muted ? 0 : room?.volume ?? 0;
  const disabled = !connected || pending || !dj;
  const busy = room?.playbackStatus==='loading' || room?.playbackStatus==='connecting';
  const canToggle = !disabled && !busy && !!(track || room?.queue.length);
  const [expanded,setExpanded] = useState(false);
  function open() { if (room) setExpanded(true); }
  useEffect(()=>{
    if(expanded && dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      dialog.current.querySelector('header')?.focus();
    }
  },[expanded]);
  function close() { dialog.current?.close(); }
  function beginSwipe(e: TouchEvent) {
    const t = e.touches[0];
    start.current = e.touches.length===1 ? {x:t.clientX,y:t.clientY} : null;
  }
  function endSwipe(e: TouchEvent, down: boolean) {
    if (!start.current) return;
    const t = e.changedTouches[0], dx=t.clientX-start.current.x, dy=t.clientY-start.current.y;
    start.current = null;
    if (Math.abs(dy)>Math.abs(dx)*1.5 && (down ? dy : -dy)>48) {
      if (down) close(); else open();
    }
  }
  useEffect(()=>{
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.code!=='Space' || !canToggle) return;
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest('input,textarea,select,button,a,[role="button"]'))) return;
      if (document.querySelector('dialog[open]') && !dialog.current?.open) return;
      e.preventDefault();
      void action({type:'play'});
    }
    document.addEventListener('keydown',key);
    return ()=>document.removeEventListener('keydown',key);
  },[action,canToggle]);

  const like = <button className={`icon-button ${liked?'selected':''}`} onClick={onLike} disabled={!track||!canLike||pending||!connected} aria-label="Like track" aria-pressed={liked}><Heart/></button>;
  const transport = <div className="transport">
    <button className={`icon-button ${room?.shuffle?'selected':''}`} disabled={disabled} onClick={()=>void action({type:'shuffle'})} aria-label="Shuffle" aria-pressed={room?.shuffle||false}><Shuffle/></button>
    <button className="icon-button" disabled={disabled||!track} onClick={()=>void action({type:'seek',position:0})} aria-label="Restart track"><SkipBack/></button>
    <button className="play-button" disabled={!canToggle} onClick={()=>void action({type:'play'})} aria-label={room?.playing?'Pause':'Play'}>{busy?<LoaderCircle className="spin"/>:room?.playing?<Pause/>:<Play/>}</button>
    <button className="icon-button" disabled={disabled||busy||!track} onClick={()=>void action({type:'next'})} aria-label="Next track"><SkipForward/></button>
    <button className={`icon-button ${room?.repeat?'selected':''}`} disabled={disabled} onClick={()=>void action({type:'repeat'})} aria-label="Repeat" aria-pressed={room?.repeat||false}><Repeat2/></button>
  </div>;
  const seek = <Seek key={track?.id} room={room} action={action} disabled={disabled}/>;
  const volumeControl = <div className="player-volume">
    <button className="icon-button" disabled={disabled} title={volume?'Mute room':'Unmute room'} aria-label={volume?'Mute room':'Unmute room'} onClick={()=>{
      void action(room?.volume ? {type:'mute',muted:!room.muted} : {type:'volume',volume:65});
    }}>{volume?<Volume2/>:<VolumeX/>}</button>
    <input key={volume} aria-label="Room volume" type="range" min="0" max="100" defaultValue={volume} disabled={disabled}
      onPointerUp={e=>void action({type:'volume',volume:e.currentTarget.valueAsNumber})}
      onKeyUp={e=>{if(rangeKeys.includes(e.key))void action({type:'volume',volume:e.currentTarget.valueAsNumber})}}/>
  </div>;

  return <>
    <footer className="player">
      <div className="player-track">
        <button className="player-open" onClick={open} aria-label="Expand player" title="Now playing" aria-haspopup="dialog" disabled={!room} onTouchStart={beginSwipe} onTouchEnd={e=>endSwipe(e,false)}>
          <Artwork track={track||null}/>
          <div className="player-track-copy"><strong>{track?.title||'Nothing playing yet'}</strong><span>{track?.artist||'Add a track to the queue'}</span></div>
          <Expand/>
        </button>
        {like}
      </div>
      <div className="player-center">{transport}{seek}</div>
      <div className="player-output"><button className={`icon-button ${queueOpen?'selected':''}`} aria-label="Open queue" onClick={onQueue}><ListMusic/></button>{volumeControl}</div>
    </footer>
    <dialog ref={dialog} className="full-player" aria-label="Now playing" onClose={()=>setExpanded(false)}>
      {expanded && <>
        <header tabIndex={-1}>
          <button className="icon-button" aria-label="Collapse player" onClick={close}><ChevronDown/></button>
          <span>{room?.mode==='demo'?'Silent demo':room?.name}</span>
          {themePicker}
        </header>
        <div className="full-stage">
          <div className="record-sleeve" onTouchStart={beginSwipe} onTouchEnd={e=>endSwipe(e,true)}>
            <div className={room?.playing?'vinyl spinning':'vinyl'} aria-hidden="true"/>
            <Artwork key={track?.id} track={track||null} large/>
          </div>
          <div className="full-controls">
            <div className="full-status"><span className={room?.playing?'meter active':'meter'} aria-hidden="true"><i/><i/><i/><i/><i/></span>
              {!connected?'Reconnecting':busy?'Loading':room?.playbackStatus==='error'?'Playback error':room?.playing?'Now playing':track?'Paused':'Room idle'}
            </div>
            <div className="full-title"><h2 dir="auto">{track?.title||'Nothing playing yet'}</h2>{like}</div>
            <p dir="auto">{track?.artist||'Add a song to your queue'}</p>
            {seek}{transport}
            <div className="full-tools">{dj ? volumeControl : <span>Listener · DJ controls playback</span>}
              <button className="secondary-button" onClick={()=>{close();onQueue()}}><ListMusic/>Queue · {room?.queue.length||0}</button>
            </div>
            {(message || room?.playbackStatus==='error') && <p role="alert">{message||room?.backend}</p>}
          </div>
        </div>
      </>}
    </dialog>
  </>;
}
