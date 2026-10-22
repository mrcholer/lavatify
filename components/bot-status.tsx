import {Headphones,RefreshCw} from '../lib/icons';
import type {RoomSnapshot} from '../lib/music';

export function BotStatus({room,disabled,onRetry}:{room:RoomSnapshot;disabled:boolean;onRetry:()=>void}){
  if(room.mode!=='live'||room.playbackStatus!=='error')return null;
  return <div className="room-bot-status" role="status">
    <Headphones aria-hidden="true"/>
    <div><strong>{room.bot?.name||'No music bot assigned'}</strong><span>{room.bot?'Reserved for this voice channel':'Your room will use the next available bot.'}</span></div>
    {!room.bot&&room.playbackStatus==='error'&&<button className="secondary-button" disabled={disabled} onClick={onRetry}><RefreshCw/>Find available bot</button>}
  </div>;
}
