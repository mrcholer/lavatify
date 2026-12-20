import { useState, type PointerEvent } from 'react';
import { ArrowUp, ChevronRight, GripVertical, History, ListMusic, ListStart, Plus, Search, X } from '../lib/icons';
import { formatTime, type QueueItem, type Track } from '../lib/music';
import { Artwork } from './artwork';

type Props = {
  queue: QueueItem[];
  recent: Track[];
  preview: boolean;
  dj: boolean;
  disabled: boolean;
  onQueue: () => void;
  onSearch: () => void;
  onArtist: (id: string) => void;
  action: (data: Record<string, unknown>) => Promise<boolean>;
  request: (track: Track, source: 'requeue') => void;
};

export function RoomQueue({ queue, recent, preview, dj, disabled, onQueue, onSearch, onArtist, action, request }: Props) {
  const [filter, setFilter] = useState('');
  const [drag, setDrag] = useState<{ id: string; target?: string } | null>(null);
  const term = filter.trim().toLowerCase();
  const duration = queue.reduce((total, item) => total + item.track.duration, 0);
  const visible = (preview ? queue.slice(0, 4) : queue).map((item, index) => ({ ...item, index }))
    .filter(({ track, requestedBy }) => !term || [track.title, track.artist, requestedBy].some(s => s.toLowerCase().includes(term)));

  function targetAt(event: PointerEvent) {
    return document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-request]')?.dataset.request;
  }

  return <section className="room-queue" aria-labelledby="queue-heading">
    <div className="section-heading">
      <h2 id="queue-heading">Up next <small>{queue.length} {queue.length === 1 ? 'song' : 'songs'}{duration > 0 && ' · ' + formatTime(duration)}</small></h2>
      {preview && <button onClick={onQueue}>View queue <ChevronRight/></button>}
    </div>
    {!preview && queue.length > 0 && <label className="search-field queue-filter"><Search/>
      <input type="search" aria-label="Filter queue" placeholder="Track, artist or requester" value={filter} onChange={e=>setFilter(e.target.value)}/>
    </label>}
    {!!visible.length && !preview && <div className="table-heading"><span>Track</span><span className="requested-by">Requested by</span><span>Time</span></div>}
    {visible.map(({track, id, index, requestedBy, priority}) =>
      <div key={id} data-request={id} className={`track-row queue-track-row ${drag?.id===id?'dragging':drag?.target===id?'drop-target':''}`}>
        {dj && !preview ? <button className="track-number drag-handle" aria-disabled={disabled}
          aria-label={`Reorder ${track.title}`} title="Drag or use arrow keys to reorder"
          onPointerDown={event=>{
            if (disabled || !event.isPrimary || event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            setDrag({id});
          }}
          onPointerMove={event=>{
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const main = event.currentTarget.closest('main');
            if (main) {
              const rect = main.getBoundingClientRect();
              if (event.clientY < rect.top + 40) main.scrollTop -= 12;
              if (event.clientY > rect.bottom - 40) main.scrollTop += 12;
            }
            setDrag({id, target:targetAt(event)});
          }}
          onLostPointerCapture={()=>setDrag(null)}
          onPointerUp={event=>{
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
            const targetId = targetAt(event);
            if (targetId && targetId !== id) void action({type:'move',id,targetId});
            setDrag(null);
          }}
          onKeyDown={event=>{
            if (disabled || !['ArrowUp','ArrowDown'].includes(event.key)) return;
            event.preventDefault();
            const targetId = queue[index + (event.key==='ArrowUp' ? -1 : 1)]?.id;
            if (targetId) void action({type:'move',id,targetId});
          }}><span>{index+1}</span><GripVertical/></button>
          : <span className="queue-position">{index+1}</span>}
        <Artwork track={track}/>
        <div className="track-name">
          <button className="track-title" disabled={disabled||!dj} title={dj?'Play now':track.title} onClick={()=>void action({type:'playQueued',id})}>
            <strong dir="auto">{track.title}</strong>
          </button>
          <div className="track-credit">
            {priority && <span className="next-label">Next</span>}
            {track.artistId ? <button className="artist-link" onClick={()=>onArtist(track.artistId!)}>{track.artist}</button> : <span>{track.artist}</span>}
          </div>
        </div>
        <span className="requested-by">{requestedBy}</span>
        <span className="track-time">{formatTime(track.duration)}</span>
        <div className="row-actions">{dj && <>
          {!preview && <button className="icon-button" disabled={disabled || index===0} onClick={()=>void action({type:'up',id})} aria-label={`Move ${track.title} up`} title="Move up"><ArrowUp/></button>}
          <button className={`icon-button ${priority?'selected':''}`} disabled={disabled||priority} onClick={()=>void action({type:'playNext',id})} aria-label={`Play ${track.title} next`} title="Play next"><ListStart/></button>
          <button className="icon-button" disabled={disabled} onClick={()=>void action({type:'remove',id})} aria-label={`Remove ${track.title}`} title="Remove"><X/></button>
        </>}</div>
      </div>)}
    {!queue.length ? <div className="empty-state home-empty-queue"><ListMusic/><div><h2>The queue is empty</h2><p>Choose a song for the room.</p></div>
      <button className="secondary-button" onClick={onSearch}>Find a track</button></div> :
      !visible.length && <div className="empty-state"><p>No matching requests.</p><button className="secondary-button" onClick={()=>setFilter('')}>Clear filter</button></div>}
    {!preview && recent.length>0 && <>
      <div className="section-heading"><h2><History/> Recently played</h2></div>
      {recent.map(track=><div className="track-row" key={track.id}>
        <Artwork track={track}/><div className="track-name"><strong>{track.title}</strong><span>{track.artist}</span></div>
        <span className="track-time">{formatTime(track.duration)}</span>
        <button className="icon-button" disabled={disabled} onClick={()=>request(track,'requeue')} aria-label={`Queue ${track.title} again`}><Plus/></button>
      </div>)}
    </>}
  </section>;
}
