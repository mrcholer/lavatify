import type { LudicordSession } from 'ludicord/auth';
import type { LudicordWebSocketClient } from 'ludicord/ws/server';
import { advanceQueue, recordPlayed, type QueueItem, catalogue, roomKey, skipThreshold, type RoomSnapshot, type Track, type AlbumCollection, type UserProfile } from '../lib/music';
import { MusicBot } from './bot';
import {BotPool,type BotLease} from './bot-pool';
import { fullAlbum, lookupTrack } from './catalogue';
import { library, users, type UserStore } from './users';
import { RecordingUnavailableError } from '../lib/playback';
import {featuredAlbum,isFeaturedAlbum} from './featured-albums';

type RemovedRequest = { item: QueueItem; index: number; userId: string; expiresAt: number };
type Room = { removed?: RemovedRequest; key:string; guild:string; channel:string; clients:Map<string,LudicordWebSocketClient>; state:RoomSnapshot; pending:Promise<unknown>; touched:number; lease?:BotLease; };
export class RoomService {
  constructor(readonly accounts:UserStore=users){setInterval(()=>this.tick(),1000).unref();}
  private preferencesApplied=new Set<string>();
  albumDrafts=new Map<string,{userId:string;expires:number;album:AlbumCollection}>();
  rooms=new Map<string,Room>(); pool:BotPool|null=null;
  private wired=new Set<MusicBot>();
  private pruning=new Set<string>();
  live=process.env.LAVATIFY_MODE==='live';
  get(session:LudicordSession){
    if(!this.live && session.kind!=='development')throw new Error('Demo rooms are only available with a local development session.');
    if(!session.guildId||!session.channelId)throw new Error('Open Lavatify from a server voice channel.');
    const key=roomKey(session.applicationId,session.guildId,session.channelId);
    let room=this.rooms.get(key);
    if(!room){
      if(this.rooms.size>=200)throw new Error('The room limit has been reached. Try again later.');
      room={key,guild:session.guildId,channel:session.channelId,clients:new Map(),pending:Promise.resolve(),touched:Date.now(),state:{mode:this.live?'live':'demo',name:session.guildName||'Listening room',dj:null,current:this.live?null:catalogue[0],queue:this.live?[]:catalogue.slice(1,4).map(track=>({id:crypto.randomUUID(),track,requestedBy:'Demo catalogue'})),listeners:[],playing:false,position:0,updatedAt:Date.now(),votes:[],volume:65,repeat:false,shuffle:false,activity:['Room opened'],backend:this.live?'Connect the bot to begin':'Local demo · no audio'}};
      this.rooms.set(key,room);
    }return room;
  }
  engines(){
    const pool=this.pool??=new BotPool();
    for(const bot of pool.bots)if(!this.wired.has(bot)){this.wired.add(bot);this.attach(bot);}
    return pool;
  }
  engine(r?:Room){
    const pool=this.engines(),bot=r?pool.forRoom(r.guild,r.channel):pool.bots[0];
    if(!bot)throw Error('This room has no music bot. Retry the room connection.');
    return bot;
  }
  attach(bot:MusicBot){
      const active=(guild:string)=>[...this.rooms.values()].filter(r=>r.guild===guild&&this.pool?.forRoom(r.guild,r.channel)===bot);
      bot.onEnd=(guild,session)=>{for(const r of active(guild))if(r.state.current)void this.serial(r,async()=>{
        if(bot.playback.get(guild)!==session||r.state.current?.id!==session.song.id)return;
        if(r.state.repeat && !r.state.queue[0]?.priority){
          try{await this.startTrack(r,r.state.current!);this.publish(r);return;}
          catch(e){if(!(e instanceof RecordingUnavailableError))throw e;}
        }
        await this.next(r,true);this.publish(r);
      }).catch(e=>this.fail(r,e instanceof Error?e.message:undefined));};
      bot.onInterruption=(guild,session)=>{for(const r of active(guild))void this.serial(r,async()=>{
        if(bot.playback.get(guild)!==session||r.state.current?.id!==session.song.id)return;
        r.state.playing=false;r.state.playbackStatus='loading';r.state.backend='Music source interrupted · finding another recording…';this.publish(r);
        let recovered=false;
        try{recovered=await bot.recover(guild,session,r.state.muted ? 0 : r.state.volume)}
        catch(e){
          if(!(e instanceof RecordingUnavailableError))throw e;
          this.skipped(r,session.song);await this.next(r,true);this.publish(r);return;
        }
        if(recovered){
          r.state.playing=true;r.state.playbackStatus='playing';r.state.position=session.position;r.state.updatedAt=Date.now();r.state.backend='Playback recovered · playing in your voice channel';this.publish(r);
        }
      }).catch(e=>this.fail(r,e instanceof Error?e.message:undefined));};
      bot.onPlayerUpdate=(guild,position)=>{for(const r of active(guild)){r.state.position=position;r.state.updatedAt=Date.now();this.publish(r)}};
      bot.onFailure=(guild,message)=>{for(const r of active(guild))this.fail(r,message)};
      bot.onVoiceChange=guild=>{for(const r of this.rooms.values())if(r.guild===guild&&(!this.pool?.forRoom(r.guild,r.channel)||this.pool.forRoom(r.guild,r.channel)===bot))void this.serial(r,async()=>{await this.refresh(r,bot);this.publish(r)}).catch(()=>{})};
  }
  async assign(r:Room,userId:string){
    const {lease,listeners}=await this.engines().acquire(r.guild,r.channel,userId);
    r.lease=lease;r.state.bot=lease.bot.identity();r.state.listeners=listeners;
    return lease;
  }
  async release(r:Room){
    const lease=r.lease;
    if(lease)await this.engines().release(r.guild,r.channel,lease);
    if(r.lease===lease){r.lease=undefined;r.state.bot=null;}
  }
  fail(r:Room,message='Playback interrupted. Try playing again.'){r.state.playing=false;r.state.playbackStatus='error';r.state.backend=message;console.warn('Lavatify playback:',message);this.publish(r)}
  async refresh(r:Room,observer?:MusicBot){if(!this.live)return;const bot=this.engines().forRoom(r.guild,r.channel)||observer||this.engine();const channel=bot.client.guilds.cache.get(r.guild)?.channels.cache.get(r.channel);if(channel?.isVoiceBased()){r.state.listeners=channel.members.filter(m=>!m.user.bot).map(m=>({id:m.id,name:m.displayName,avatar:m.displayAvatarURL()}));this.chooseDJ(r);if(!r.state.listeners.length){r.state.playing=false;r.state.playbackStatus='idle';r.state.current=null;r.state.queue=[];r.removed=undefined;r.state.recent=[];r.state.muted=false;r.state.votes=[];await this.release(r);r.state.backend='Voice channel empty · bot available for another room';}}}
  chooseDJ(r:Room){const active=[...r.clients.values()].map(c=>c.ludicord.user.id);if(!r.state.listeners.some(p=>p.id===r.state.dj)||!active.includes(r.state.dj||''))r.state.dj=active.find(id=>r.state.listeners.some(p=>p.id===id))??null;r.state.votes=r.state.votes.filter(id=>r.state.listeners.some(p=>p.id===id));}
  async connect(client:LudicordWebSocketClient){
    const r=this.get(client.ludicord);r.clients.set(client.id,client);r.touched=Date.now();
    return this.serial(r,async()=>{
    if(this.live){
      try{
        const lease=await this.assign(r,client.ludicord.user.id),bot=lease.bot;
        if(!bot.nodes.players.has(r.guild)){
          r.state.backend='Joining your voice channel…';r.state.playbackStatus='connecting';
          void bot.player(r.guild,r.channel).then(()=>{if(r.lease===lease&&r.state.playbackStatus==='connecting'){r.state.backend='Bot ready · choose a song';r.state.playbackStatus='idle';this.publish(r)}}).catch(e=>{void this.serial(r,async()=>{
            if(r.lease!==lease)return;
            if(!r.state.current)await this.release(r);
            this.fail(r,e instanceof Error?e.message:undefined);
          }).catch(()=>this.fail(r,'Could not release the failed bot connection. Retry shortly.'))});
        }
      }catch(e){r.state.backend=e instanceof Error?e.message:'Bot connection unavailable.';r.state.playbackStatus='error';client.emit('problem',r.state.backend);}
    }else this.demoPresence(r);
    this.chooseDJ(r);
    const profile=await this.accounts.get(client.ludicord.user.id);
    if(r.state.dj===client.ludicord.user.id&&!this.preferencesApplied.has(r.key)){
      this.preferencesApplied.add(r.key);r.state.volume=profile.config.volume;r.state.shuffle=profile.config.shuffle;r.state.repeat=profile.config.repeat;
    }
    client.emit('profile',library(profile));this.publish(r);
    });
  }
  disconnect(client:LudicordWebSocketClient){for(const r of this.rooms.values())if(r.clients.delete(client.id)){r.touched=Date.now();if(!this.live)this.demoPresence(r);this.chooseDJ(r);this.publish(r)}}
  demoPresence(r:Room){r.state.listeners=[...new Map([...r.clients.values()].map(c=>[c.ludicord.user.id,{id:c.ludicord.user.id,name:c.ludicord.user.displayName,avatar:c.ludicord.user.avatar}])).values()]}
  publish(r:Room){for(const client of r.clients.values())client.emit('snapshot',r.state)}
  serial<T>(r:Room,fn:()=>Promise<T>){const next=r.pending.then(fn,fn);r.pending=next.catch(()=>{});return next}
  publishProfile(userId:string,profile:UserProfile){for(const r of this.rooms.values())for(const client of r.clients.values())if(client.ludicord.user.id===userId)client.emit('profile',library(profile));}
  async resolveTrack(id:unknown,userId:string){
    if(typeof id!=='string'||id.length>80)throw new Error('Invalid track.');
    const cached=this.searchTracks.get(id);if(cached)return cached;
    const profile=await this.accounts.get(userId),saved=profile.liked.find(t=>t.id===id)||profile.albums.flatMap(a=>a.tracks).find(t=>t.id===id);
    if(saved)return saved;
    return !this.live&&id.startsWith('demo-')?catalogue.find(t=>t.id===id):lookupTrack(id);
  }
  async albumFor(userId:string,id:unknown){
    if(typeof id!=='string')throw new Error('Choose an album.');
    if(isFeaturedAlbum(id))return (await featuredAlbum(id)).tracks;
    if(/^[1-9]\d{0,15}$/.test(id)||/^apple:[A-Z]{2}:[1-9]\d{0,15}$/.test(id))return (await fullAlbum(id)).tracks;
    const album=(await this.accounts.get(userId)).albums.find(a=>a.id===id);
    if(!album&&/^spotify:[A-Z]{2}:[A-Za-z0-9]{22}$/.test(id))return (await fullAlbum(id)).tracks;
    if(!album)throw new Error('Import and save this collection first.');return album.tracks;
  }
  async collection(r:Room,tracks:Track[],client:LudicordWebSocketClient,play:boolean){
    if(!tracks.length)throw new Error('This collection has no songs.');
    if(tracks.length>500||!play&&r.state.queue.length+tracks.length>500)throw new Error('The queue supports up to 500 songs.');
    const entries=tracks.map(track=>({id:crypto.randomUUID(),track,requestedBy:client.ludicord.user.displayName}));
    if(play){await this.startTrack(r,tracks[0]);r.state.queue=entries.slice(1);r.removed=undefined;}
    else {r.state.queue.push(...entries);if(!r.state.current)await this.next(r);}
    r.state.activity.unshift(`${client.ludicord.user.displayName} ${play?'played':'queued'} ${tracks.length} songs`);
  }
  skipped(r:Room,track:Track){r.state.activity.unshift(`Skipped unavailable song: ${track.title}`);r.state.activity=r.state.activity.slice(0,6);}
  restorePlayback(r:Room){
    if(!this.live)return false;
    const bot=this.engine(r),session=bot.playback.get(r.guild);
    // Resolution can fail before Lavalink replaces the previous recording.
    // The existing audio remains authoritative, including its paused state.
    if(session?.phase!=='playing'||!bot.nodes.players.get(r.guild)?.track)return false;
    r.state.current=session.song;r.state.position=session.position;r.state.playing=!session.paused;
    r.state.playbackStatus=session.paused?'paused':'playing';r.state.updatedAt=Date.now();
    r.state.backend=session.paused?'Paused by the DJ':'Playing in your voice channel';return true;
  }
  async next(r:Room,automatic=false){
    // Both the Next button and natural completion skip unavailable recordings.
    // Bound source work and retain the failing request on service errors.
    for(let attempts=0;attempts<3;attempts++){
      const queue=[...r.state.queue];advanceQueue(r.state);
      if(!r.state.current){
        if(this.live)await this.engine(r).stopTrack(r.guild);
        r.state.playbackStatus='idle';r.state.backend='Queue finished · add another song';return;
      }
      const track=r.state.current;
      try{await this.startTrack(r,track,false);return;}
      catch(e){
        r.state.current=null;r.state.playing=false;r.state.position=0;r.state.votes=[];
        if(!(e instanceof RecordingUnavailableError)){
          r.state.queue=queue;
          if(!automatic&&this.restorePlayback(r))this.publish(r);
          else this.fail(r,e instanceof Error?e.message:undefined);
          throw e;
        }
        this.skipped(r,track);
      }
    }
    if(this.live)await this.engine(r).stopTrack(r.guild);
    r.state.current=null;r.state.playing=false;r.state.position=0;
    if(r.state.queue.length)this.fail(r,'Three queued songs were unavailable. The remaining queue is saved; press Play to continue.');
    else{r.state.playbackStatus='idle';r.state.backend='No playable songs left in the queue · add another song';}
  }
  async startTrack(r:Room,track:Track,reportFailure=true){
    r.state.current=track;r.state.playing=false;r.state.position=0;r.state.votes=[];r.state.playbackStatus='loading';r.state.backend='Loading your song…';this.publish(r);
    try{
      if(this.live)await this.engine(r).play(r.guild,r.channel,track,r.state.muted ? 0 : r.state.volume);
      recordPlayed(r.state, track);
      r.state.playing=true;r.state.playbackStatus='playing';r.state.backend=this.live?'Playing in your voice channel':'Local demo · no audio';r.state.updatedAt=Date.now();
    }catch(e){
      if(reportFailure){if(this.restorePlayback(r))this.publish(r);else this.fail(r,e instanceof Error?e.message:undefined);}
      throw e;
    }
  }
  async search(session:LudicordSession,query:string){this.get(session);return catalogue.filter(t=>`${t.title} ${t.artist}`.toLowerCase().includes(query.toLowerCase()))}
  async action(client:LudicordWebSocketClient,data:unknown){
    const r=this.get(client.ludicord);if(!r.clients.has(client.id))throw new Error('Reconnect to the room first.');
    if(!data||typeof data!=='object')throw new Error('Invalid action.');
    const a=data as Record<string,unknown>;const kind=a.type;
    if(typeof kind!=='string')throw new Error('Invalid action.');
    const userId=client.ludicord.user.id;
    // Account changes are independent of room DJ privileges and never accept
    // another account's identity or client-supplied song metadata.
    if(kind==='like'){
      if(typeof a.liked!=='boolean')throw new Error('Invalid like preference.');
      const track=await this.resolveTrack(a.trackId,userId);if(!track)throw new Error('Song unavailable.');
      this.publishProfile(userId,await this.accounts.like(userId,track,a.liked));return;
    }
    if(kind==='migrateLikes'){
      if(!Array.isArray(a.trackIds)||a.trackIds.length>500||a.trackIds.some(id=>typeof id!=='string'||id.length>80))throw new Error('Invalid saved songs.');
      const ids=[...new Set(a.trackIds as string[])],tracks:Track[]=[];
      for(let index=0;index<ids.length;index+=8){
        const batch=await Promise.all(ids.slice(index,index+8).map(id=>this.resolveTrack(id,userId)));
        if(batch.some(t=>!t))throw new Error('Some local songs could not be recovered. Your local data was preserved.');tracks.push(...batch as Track[]);
      }
      this.publishProfile(userId,await this.accounts.mergeLikes(userId,tracks));return;
    }
    if(kind==='saveAlbum'){
      const draft=typeof a.importId==='string'?this.albumDrafts.get(a.importId):undefined;
      if(!draft||draft.userId!==userId||draft.expires<Date.now())throw new Error('Read the collection link again before saving it.');
      this.publishProfile(userId,await this.accounts.saveAlbum(userId,draft.album));this.albumDrafts.delete(a.importId as string);return;
    }
    if(kind==='removeAlbum'){
      if(typeof a.albumId!=='string')throw new Error('Invalid album.');
      this.publishProfile(userId,await this.accounts.removeAlbum(userId,a.albumId));return;
    }
    if(kind==='saveFeatured'){
      if(typeof a.albumId!=='string'||!isFeaturedAlbum(a.albumId))throw Error('Choose an available featured album.');
      this.publishProfile(userId,await this.accounts.saveAlbum(userId,await featuredAlbum(a.albumId)));return;
    }
    return this.serial(r,async()=>{
      if(!r.clients.has(client.id)) throw new Error('Reconnect to the room first.');
      if(this.live){await this.assign(r,client.ludicord.user.id);this.chooseDJ(r);}
      if(!r.state.listeners.some(p=>p.id===client.ludicord.user.id))throw new Error('Join the voice channel first.');
      const dj=r.state.dj===client.ludicord.user.id;
      if(!['add','addAlbum','vote','requeue'].includes(kind)&&!dj)throw new Error('Only the room DJ can change playback.');
      if(this.live&&['play','seek','volume','mute','shuffle','repeat'].includes(kind))this.restorePlayback(r);
      if(kind==='playAlbum'||kind==='addAlbum'||kind==='playLiked'){
        const tracks=kind==='playLiked'?(await this.accounts.get(userId)).liked:await this.albumFor(userId,a.albumId);
        await this.collection(r,tracks,client,kind!=='addAlbum');
      }else if(kind==='add'||kind==='requeue'||kind==='playTrack'){
        if(kind!=='playTrack'&&r.state.queue.length>=500)throw new Error('The queue is full.');
        if(typeof a.trackId!=='string')throw new Error('Invalid track.');
        const track=kind==='requeue'
          ? r.state.recent?.find(item => item.id === a.trackId)
          : await this.resolveTrack(a.trackId,userId);
        if(!track)throw new Error('Search for this track again.');
        if(kind==='playTrack'){await this.startTrack(r,track);r.state.activity.unshift(`${client.ludicord.user.displayName} played ${track.title}`)}
        else{r.state.queue.push({id:crypto.randomUUID(),track,requestedBy:client.ludicord.user.displayName});r.state.activity.unshift(`${client.ludicord.user.displayName} added ${track.title}`);if(!r.state.current)await this.next(r);}
      }else if(kind==='vote'){
        if(!r.state.current)throw new Error('There is no track to skip.');
        if(!r.state.votes.includes(client.ludicord.user.id))r.state.votes.push(client.ludicord.user.id);
        if(r.state.votes.length>=skipThreshold(r.state.listeners.length))await this.next(r);
      }else if(kind==='play'){
        if(!r.state.current){await this.next(r);r.touched=Date.now();this.publish(r);return;}
        let nextPlaying=!r.state.playing;
        if(this.live){
          const bot=this.engine(r),player=await bot.player(r.guild,r.channel),session=bot.playback.get(r.guild);
          if(player.track&&session?.phase==='playing'){nextPlaying=session.paused;await bot.pause(r.guild,!nextPlaying);}
          else{await this.startTrack(r,r.state.current);nextPlaying=true;}
        }
        if(nextPlaying && !this.live)recordPlayed(r.state,r.state.current);
        r.state.playing=nextPlaying;r.state.playbackStatus=nextPlaying?'playing':'paused';r.state.backend=nextPlaying?'Playing in your voice channel':'Paused by the DJ';r.state.updatedAt=Date.now();
      }else if(kind==='next')await this.next(r);
      else if(kind==='seek'){
        if(typeof a.position!=='number'||!Number.isFinite(a.position)||!r.state.current)throw new Error('Invalid playback position.');
        const position=Math.max(0,Math.min(a.position,r.state.current.duration));if(this.live)await this.engine(r).seek(r.guild,position);r.state.position=position;r.state.updatedAt=Date.now();
      }else if(kind==='undoRemove'){
        const removed = r.removed;
        if (!removed || removed.item.id !== a.id || removed.userId !== userId || removed.expiresAt <= Date.now())
          throw new Error('This removal can no longer be undone.');
        if (r.state.queue.length >= 500) throw new Error('The queue is full.');
        const index = r.state.queue[0]?.priority ? Math.max(1, removed.index) : removed.index;
        if (index !== 0) delete removed.item.priority;
        r.state.queue.splice(index, 0, removed.item);
        r.removed = undefined;
      }else if(['remove','up','move','playNext','playQueued'].includes(kind)){
        const queue = r.state.queue;
        const index = queue.findIndex(item => item.id === a.id);
        if (index < 0) throw new Error('Track no longer in queue.');
        const item = queue[index];
        if (kind === 'remove') {
          queue.splice(index, 1);
          r.removed = { item, index, userId, expiresAt: Date.now() + 15000 };
        } else if (kind === 'playQueued') {
          // Use the room's copy even after the search cache has expired.
          const votes = r.state.votes;
          try {
            await this.startTrack(r, item.track, false);
          } catch (error) {
            if (this.restorePlayback(r)) {
              r.state.votes = votes;
              this.publish(r);
            } else {
              // The request still belongs to the queue. Retry through next()
              // so a successful retry cannot also leave it scheduled.
              r.state.current = null;
              this.fail(r, error instanceof Error ? error.message : undefined);
            }
            throw error;
          }
          queue.splice(index, 1);
          r.state.activity.unshift(`${client.ludicord.user.displayName} played ${item.track.title}`);
        } else {
          const target = kind === 'move' ? queue.findIndex(entry => entry.id === a.targetId)
            : kind === 'up' ? Math.max(0, index - 1) : 0;
          if (target < 0) throw new Error('The destination request has changed.');
          // An explicit move across the first slot supersedes a previous Play Next.
          if (index !== target && (target === 0 || index === 0)) delete queue[0].priority;
          queue.splice(index, 1);
          queue.splice(target, 0, item);
          if (kind === 'playNext') item.priority = true;
        }
      }else if(kind==='mute'){
        // Muting is shared by the room, but never changes the DJ's saved level.
        if (typeof a.muted !== 'boolean') throw new Error('Invalid mute state.');
        if (this.live) await this.engine(r).nodes.players.get(r.guild)?.setGlobalVolume(a.muted ? 0 : r.state.volume);
        r.state.muted = a.muted;
      }else if(kind==='volume'){
        if(typeof a.volume!=='number'||!Number.isFinite(a.volume))throw new Error('Invalid volume.');
        const volume=Math.round(Math.min(100,Math.max(0,a.volume)));
        if(this.live)await this.engine(r).nodes.players.get(r.guild)?.setGlobalVolume(volume);
        r.state.volume=volume;
        r.state.muted=false;
      }else if(kind==='repeat')r.state.repeat=!r.state.repeat;
      else if(kind==='shuffle')r.state.shuffle=!r.state.shuffle;
      else throw new Error('Unknown action.');
      if(['volume','shuffle','repeat'].includes(kind))this.publishProfile(userId,await this.accounts.config(userId,{volume:r.state.volume,shuffle:r.state.shuffle,repeat:r.state.repeat}));
      r.state.activity=r.state.activity.slice(0,6);r.touched=Date.now();this.publish(r);
    });
  }
  searchTracks=new Map<string,Track>();
  remember(tracks:Track[]){for(const t of tracks){this.searchTracks.set(t.id,t);if(this.searchTracks.size>1000)this.searchTracks.delete(this.searchTracks.keys().next().value!);}return tracks}
  tick(){for(const r of this.rooms.values()){
    if (!this.live && r.state.playing && r.state.current) {
      const now = Date.now();
      r.state.position += now - r.state.updatedAt;
      r.state.updatedAt = now;
      if (r.state.position >= r.state.current.duration) {
        if (r.state.repeat && !r.state.queue[0]?.priority) r.state.position = 0;
        else {
          advanceQueue(r.state);
          if (r.state.current) recordPlayed(r.state, r.state.current);
          else r.state.playbackStatus = 'idle';
        }
      }
      this.publish(r);
    }
    if(!r.clients.size&&!r.state.playing&&Date.now()-r.touched>300000&&!this.pruning.has(r.key)){
      this.pruning.add(r.key);
      void this.serial(r,async()=>{
        if(r.clients.size||r.state.playing||Date.now()-r.touched<=300000)return;
        if(this.live)await this.release(r);
        if(!r.clients.size){this.rooms.delete(r.key);this.preferencesApplied.delete(r.key);}
      }).catch(()=>{}).finally(()=>this.pruning.delete(r.key));
    }
  }}
}
const store=globalThis as typeof globalThis & {lavatifyRooms?:RoomService};
export const rooms=store.lavatifyRooms??=new RoomService();
