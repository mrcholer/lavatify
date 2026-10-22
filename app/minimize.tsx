import { LoaderCircle, Music2, Pause, Play, SkipForward } from '../lib/icons';
import { Artwork } from '../components/artwork';
import { formatTime } from '../lib/music';
import { useNowPlaying } from '../lib/now-playing';

export default function MinimizedActivity() {
  const { room, connected, pending, dj, message, action } = useNowPlaying();
  const track = room?.current;
  const busy = pending || room?.playbackStatus === 'loading' || room?.playbackStatus === 'connecting';
  const problem = message || (room?.playbackStatus === 'error' ? room.backend : '');
  const status = !room ? 'Connecting to room' : !connected ? 'Reconnecting' : room.playbackStatus === 'error' ? 'Playback unavailable' : busy ? 'Loading music' : !track ? 'Nothing playing' : room.mode === 'demo' ? room.playing ? 'Silent preview' : 'Preview paused' : room.playing ? 'Now playing' : 'Paused';
  return <section className={`mini-player ${room?.playing&&!busy&&connected?'is-playing':''} ${problem?'has-error':''}`} aria-label="Lavatify mini player">
    <div className="mini-player-content">
      <header className="mini-heading"><span className="mini-status" role="status">{busy?<LoaderCircle className="spin" aria-hidden="true"/>:<Music2 aria-hidden="true"/>}{status}</span><span className="mini-brand">Lavatify</span></header>
      <div className="mini-track">
        <Artwork track={track||null}/>
        <div className="mini-copy"><h1 dir="auto" title={track?.title}>{track?.title||'Nothing playing yet'}</h1><p dir="auto" className={problem?'mini-error':undefined} role={problem?'alert':undefined} title={problem||track?.artist}>{problem||track?.artist||'Open Lavatify to choose a song'}</p></div>
      </div>
      {track&&<div className="mini-footer">
        <div className="mini-timeline"><progress aria-label="Song progress" value={Math.max(0,Math.min(room?.position||0,track.duration))} max={track.duration||1}/><div><span>{formatTime(room?.position||0)}</span><span>{formatTime(track.duration)}</span></div></div>
        {dj&&<div className="mini-controls">
          <button className="play-button" aria-label={room?.playing?'Pause':'Play'} disabled={!connected||busy||!action} onClick={()=>void action?.({type:'play'})}>{busy?<LoaderCircle className="spin"/>:room?.playing?<Pause/>:<Play/>}</button>
          <button className="icon-button mini-next" aria-label="Next track" disabled={!connected||busy||!action||!room?.queue.length} onClick={()=>void action?.({type:'next'})}><SkipForward/></button>
        </div>}
      </div>}
    </div>
  </section>;
}
