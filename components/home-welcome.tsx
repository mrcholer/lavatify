import { Heart, Headphones, LoaderCircle, Pause, Play, Plus, Radio, Search } from '../lib/icons';
import { formatTime, type RoomSnapshot } from '../lib/music';

type Props = {
  room: RoomSnapshot;
  dj: boolean;
  disabled: boolean;
  onPlay: () => void;
  onSearch: () => void;
  onLibrary: () => void;
  onRoom: () => void;
};

export function HomeWelcome({ room, dj, disabled, onPlay, onSearch, onLibrary, onRoom }: Props) {
  const { current, playing, listeners, playbackStatus } = room;
  const busy = playbackStatus === 'loading' || playbackStatus === 'connecting';
  const canStart = dj && (current || room.queue.length > 0);
  return <section className={playing ? "room-hero playing" : "room-hero"} aria-label="Now playing">
    <div className="hero-copy">
      <span className="hero-status">{playing ? <span className="meter active" aria-hidden="true"><i/><i/><i/><i/><i/></span> : <Radio />}{busy ? 'Connecting' : playbackStatus === 'error' ? 'Playback stopped' :
        current ? (playing ? 'Now playing' : 'Paused') : 'Listening room'}</span>
      <h1 dir="auto">{current?.title || 'What are we listening to?'}</h1>
      <div className="hero-artist">
        <span dir="auto">{current?.artist || 'Pick the first song for everyone.'}</span>
        {current && <span> · {formatTime(current.duration)}</span>}
      </div>
      <div className="hero-actions">
        {canStart ? <button className="primary-button" disabled={disabled || busy} onClick={onPlay}>
          {busy ? <LoaderCircle className="spin"/> : playing ? <Pause/> : <Play/>}
          {playing ? 'Pause' : 'Play'}
        </button> : <button className="primary-button" onClick={onSearch}><Search/>Find music</button>}
        {canStart ? <button className="secondary-button" onClick={onSearch}><Plus/>Add music</button>
          : <button className="secondary-button" onClick={onLibrary}><Heart/>Your library</button>}
      </div>
      {(busy || playbackStatus === 'error') && <div className="backend-note" role="status">{room.backend}</div>}
    </div>
    <button className="hero-listeners" onClick={onRoom}><Headphones/>{listeners.length} {listeners.length === 1 ? 'listener' : 'listeners'}</button>
  </section>;
}
