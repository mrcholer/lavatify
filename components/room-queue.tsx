import { useState, type ReactNode } from 'react';
import { ChevronRight, ListMusic, Search } from '../lib/icons';
import { formatTime, type QueueItem, type Track } from '../lib/music';

type Props = {
  queue: QueueItem[];
  preview: boolean;
  onQueue: () => void;
  onSearch: () => void;
  row: (track: Track, index: number, requestedBy: string, id: string) => ReactNode;
};

export function RoomQueue({ queue, preview, onQueue, onSearch, row }: Props) {
  const [filter, setFilter] = useState('');
  const term = filter.trim().toLowerCase();
  const duration = queue.reduce((total, item) => total + item.track.duration, 0);
  // Keep the original positions so moving a filtered request affects the correct entry.
  const visible = (preview ? queue.slice(0, 4) : queue).map((item, index) => ({ ...item, index }))
    .filter(({ track, requestedBy }) => !term || [track.title, track.artist, requestedBy].some(s => s.toLowerCase().includes(term)));

  return <section className="room-queue" aria-labelledby="queue-heading">
    <div className="section-heading">
      <h2 id="queue-heading">Up next <small>{queue.length} {queue.length === 1 ? 'song' : 'songs'}{duration > 0 && ' · ' + formatTime(duration)}</small></h2>
      {preview && <button onClick={onQueue}>View queue <ChevronRight/></button>}
    </div>
    {!preview && queue.length > 0 && <label className="search-field queue-filter"><Search/>
      <input type="search" aria-label="Filter queue" placeholder="Track, artist or requester" value={filter} onChange={e=>setFilter(e.target.value)}/>
    </label>}
    {!!visible.length && !preview && <div className="table-heading"><span>Track</span><span className="requested-by">Requested by</span><span>Time</span></div>}
    {visible.map(q => row(q.track, q.index, q.requestedBy, q.id))}
    {!queue.length ? <div className="empty-state home-empty-queue"><ListMusic/><div><h2>The queue is empty</h2><p>Choose a song for the room.</p></div>
      <button className="secondary-button" onClick={onSearch}>Find a track</button></div> :
      !visible.length && <div className="empty-state"><p>No matching requests.</p><button className="secondary-button" onClick={()=>setFilter('')}>Clear filter</button></div>}
  </section>;
}
