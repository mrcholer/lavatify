import type { RoomSnapshot } from '../lib/music';
import { Headphones } from '../lib/icons';

export function PlaybackBot({ room, connected }: { room: RoomSnapshot | null; connected: boolean }) {
  const bot = room?.mode === 'live' ? room.bot : null;
  const name = !room ? 'Music bot' : room.mode === 'demo' ? 'Local demo' : bot?.name || 'No bot assigned';
  const status = !room ? 'Waiting for room'
    : room.mode === 'demo' ? connected ? 'No audio' : 'Reconnecting'
    : !connected ? 'Reconnecting to room'
    : room.playbackStatus === 'error' ? 'Playback needs attention'
    : !bot ? (room.playbackStatus === 'connecting' ? 'Connecting to voice…' : 'Joins when music starts')
    : ['loading', 'connecting'].includes(room?.playbackStatus || '') ? 'Connecting playback…'
    : room?.playing ? 'Playing in this room'
    : room?.playbackStatus === 'paused' ? 'Paused in this room' : 'Assigned to this room';
  return <div className={`playback-bot ${bot && connected ? 'assigned' : ''}`} role="group" aria-label="Playback bot" title={`${name} — ${status}`}>
    <span className="playback-bot-avatar"><Headphones aria-hidden="true" />{bot?.avatar && <img key={bot.id} src={bot.avatar} alt="" onError={event => { event.currentTarget.hidden = true; }} />}</span>
    <div className="playback-bot-copy"><strong>{name}</strong><span>{status}</span></div>
  </div>;
}
