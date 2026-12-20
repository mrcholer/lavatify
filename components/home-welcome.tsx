import { AudioLines, Headphones, LoaderCircle, Pause, Play, Plus, Search } from '../lib/icons';
import { type RoomSnapshot } from '../lib/music';
import { Artwork } from './artwork';

type Props = {
  room: RoomSnapshot;
  dj: boolean;
  disabled: boolean;
  onPlay: () => void;
  onSearch: () => void;
  onRoom: () => void;
};

export function HomeWelcome({room,dj,disabled,onPlay,onSearch,onRoom}:Props) {
  const {current,playing,playbackStatus}=room;
  const busy=playbackStatus==='loading'||playbackStatus==='connecting';
  const canStart=dj && (current || room.queue.length);
  return <section className="room-hero" aria-label="Now playing">
    <div className="playing-heading"><strong>Now playing</strong>
      <button className="icon-button" aria-label="Room listeners and votes" title="Listeners and votes" onClick={onRoom}><Headphones/></button>
    </div>
    {current?<Artwork track={current} large/>:<div className="idle-cover"/>}
    <div className="hero-copy">
      <span className="hero-status"><AudioLines/>{busy?'Connecting':playbackStatus==='error'?'Playback stopped':
        current?(playing?'Now playing':'Paused'):'Room idle'}</span>
      <h1 dir="auto">{current?.title||'Start the room'}</h1>
      <p className="hero-artist" dir="auto">{current?.artist||'Find a song to share'}</p>
    </div>
    {canStart?<button className="primary-button" disabled={disabled||busy} onClick={onPlay} aria-label={playing?'Pause room':'Play room'}>
      {busy?<LoaderCircle className="spin"/>:playing?<Pause/>:<Play/>}
    </button>:<button className="primary-button" aria-label="Find music for this room" onClick={onSearch}>{current?<Plus/>:<Search/>}</button>}
    {(busy||playbackStatus==='error')&&<div className="backend-note" role="status">{room.backend}</div>}
  </section>;
}
