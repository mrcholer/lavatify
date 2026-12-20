import {UserStore} from '../server/users';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
function accountStore(){return new UserStore(join(tmpdir(),'lavatify-tests',crypto.randomUUID(),'users.json'));}
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomService } from '../server/rooms';
import type { LudicordWebSocketClient } from 'ludicord/ws/server';
import { skipThreshold } from './music';
import type { MusicBot } from '../server/bot';
import {BotPool} from '../server/bot-pool';
import {PlaybackSession} from './playback';
function client(user:string,channel='lounge'){
 const emitted:unknown[]=[];
 return {id:crypto.randomUUID(),ludicord:{kind:'development',authenticated:true,user:{id:user,displayName:user,username:user,avatar:null},applicationId:'app',guildId:'guild',channelId:channel,scopes:['identify'],issuedAt:Date.now(),expiresAt:Date.now()+60000},emit:(_event:string,data:unknown)=>emitted.push(data),emitted} as unknown as LudicordWebSocketClient;
}
test('voice-channel rooms isolated, separate instances share a voice queue',async()=>{const s=new RoomService(accountStore());const a=client('a'),b=client('b'),c=client('c','other');await s.connect(a);await s.connect(b);await s.connect(c);await s.action(a,{type:'add',trackId:'demo-1'});assert.equal(s.get(a.ludicord),s.get(b.ludicord));assert.equal(s.get(c.ludicord).state.queue.length,3);assert.equal(s.get(a.ludicord).state.queue.length,4)});
test('duplicate windows count once, DJ survives a duplicate disconnect',async()=>{const s=new RoomService(accountStore()),a=client('a'),b=client('a'),c=client('c');await s.connect(a);await s.connect(b);await s.connect(c);assert.equal(s.get(a.ludicord).state.listeners.length,2);s.disconnect(a);assert.equal(s.get(b.ludicord).state.dj,'a');s.disconnect(b);assert.equal(s.get(c.ludicord).state.dj,'c')});
test('listeners request tracks but cannot change DJ playback',async()=>{const s=new RoomService(accountStore()),a=client('a'),b=client('b');await s.connect(a);await s.connect(b);await s.action(b,{type:'add',trackId:'demo-2'});await assert.rejects(s.action(b,{type:'play'}),/DJ/);assert.equal(s.get(a.ludicord).state.playing,false)});
test('concurrent queue actions serialize and preserve both requests',async()=>{const s=new RoomService(accountStore()),a=client('a');await s.connect(a);await Promise.all([s.action(a,{type:'add',trackId:'demo-1'}),s.action(a,{type:'add',trackId:'demo-2'})]);assert.equal(s.get(a.ludicord).state.queue.length,5)});
test('votes are unique per user and reset after skipping',async()=>{const s=new RoomService(accountStore()),users=['a','b','c','d','e'].map(u=>client(u));for(const u of users)await s.connect(u);const r=s.get(users[0].ludicord);await s.action(users[1],{type:'vote'});await s.action(users[1],{type:'vote'});assert.equal(r.state.votes.length,1);await s.action(users[2],{type:'vote'});assert.equal(r.state.current?.id,'demo-1');await s.action(users[3],{type:'vote'});assert.equal(r.state.current?.id,'demo-2');assert.equal(r.state.votes.length,0)});
test('malformed inputs rejected; seek clamped; disconnect denies actions',async()=>{const s=new RoomService(accountStore()),a=client('a');await s.connect(a);await assert.rejects(s.action(a,{type:'add',trackId:'invented'}));await assert.rejects(s.action(a,{type:'seek',position:NaN}));await s.action(a,{type:'seek',position:1e20});assert.equal(s.get(a.ludicord).state.position,s.get(a.ludicord).state.current?.duration);s.disconnect(a);await assert.rejects(s.action(a,{type:'play'}),/Reconnect/)});
test('queue bounded and unknown actions rejected without corrupting state',async()=>{const s=new RoomService(accountStore()),a=client('a');await s.connect(a);for(let i=3;i<500;i++)await s.action(a,{type:'add',trackId:'demo-1'});await assert.rejects(s.action(a,{type:'add',trackId:'demo-1'}),/full/);await assert.rejects(s.action(a,{type:'unknown'}));assert.equal(s.get(a.ludicord).state.queue.length,500)});
test('empty queue stops playback; vote threshold follows listener count',async()=>{const s=new RoomService(accountStore()),a=client('a');await s.connect(a);const r=s.get(a.ludicord);r.state.queue=[];r.state.playing=true;await s.action(a,{type:'next'});assert.equal(r.state.current,null);assert.equal(r.state.playing,false);assert.deepEqual([1,2,3,4,5].map(skipThreshold),[1,1,2,2,3])});
test('demo rejects production identity and missing channel context',()=>{const s=new RoomService(accountStore()),a=client('a');assert.throws(()=>s.get({...a.ludicord,kind:undefined}),/development/);assert.throws(()=>s.get({...a.ludicord,channelId:undefined}),/voice channel/)});

function liveService() {
 const service=new RoomService(accountStore());service.live=true;
 const playback=new Map<string,PlaybackSession>();
 const calls:string[]=[],player={track:null as string|null,async setPaused(value:boolean){calls.push(`paused:${value}`)},async stopTrack(){calls.push('stop');player.track=null}};
 const fake={playback,joining:new Map(),ready(){return true},identity(){return null},occupied(){return false},nodes:{players:new Map([['guild',player]]),connections:new Map([['guild',{channelId:'lounge'}]])},async membership(){return ['a','b'].map(id=>({id,name:id,avatar:null}))},async player(){return player},async play(g:string,_c:string,t:typeof track,volume:number){calls.push(`play:${t.id}:${volume}`);player.track=t.id;const session=new PlaybackSession(t,[]);session.phase='playing';playback.set(g,session)},async pause(g:string,paused:boolean){await player.setPaused(paused);playback.get(g)!.paused=paused},async stopTrack(){playback.clear();await player.stopTrack()},async leave(){}};
 service.pool=new BotPool([fake as unknown as MusicBot]);
 const track={id:'remembered',title:'A song',artist:'Artist',duration:200000,color:'#333'};service.remember([track]);
 return {service,calls,track,fake};
}
test('first queue request starts audio once; does not immediately pause',async()=>{
 const {service,calls}=liveService(),a=client('a');await service.connect(a);await service.action(a,{type:'add',trackId:'remembered'});
 assert.equal(service.get(a.ludicord).state.playing,true);assert.equal(service.get(a.ludicord).state.queue.length,0);assert.deepEqual(calls,['play:remembered:65']);
 await service.action(a,{type:'play'});assert.equal(service.get(a.ludicord).state.playing,false);assert.equal(calls.at(-1),'paused:true');
});
test('play selected track starts immediately and listener cannot replace DJ music',async()=>{
 const {service,calls}=liveService(),a=client('a'),b=client('b');await service.connect(a);await service.connect(b);await assert.rejects(service.action(b,{type:'playTrack',trackId:'remembered'}),/DJ/);
 await service.action(a,{type:'playTrack',trackId:'remembered'});assert.equal(service.get(a.ludicord).state.current?.id,'remembered');assert.equal(service.get(a.ludicord).state.playbackStatus,'playing');assert.equal(calls.length,1);
});
test('failed playback keeps queued request and reports an error instead of playing',async()=>{
 const {service,fake}=liveService(),a=client('a');await service.connect(a);fake.play=async()=>{throw Error('Music source unavailable')};
 await assert.rejects(service.action(a,{type:'add',trackId:'remembered'}),/unavailable/);const state=service.get(a.ludicord).state;
 assert.equal(state.queue.length,1);assert.equal(state.playing,false);assert.equal(state.playbackStatus,'error');
});

test('full saved album playback preserves order, next advances and listeners may only enqueue',async()=>{
 const s=new RoomService(accountStore()),a=client('a'),b=client('b');await s.connect(a);await s.connect(b);
 const tracks=[...s.searchTracks.values()];void tracks;
 const songs=(await import('./music')).catalogue.slice(0,3);
 const album={id:'spotify:album',provider:'spotify' as const,title:'Album',artist:'Artist',sourceUrl:'https://open.spotify.com/album/test',tracks:songs};
 await s.accounts.saveAlbum('a',album);await s.accounts.saveAlbum('b',album);
 await assert.rejects(s.action(b,{type:'playAlbum',albumId:album.id}),/DJ/);
 await s.action(a,{type:'playAlbum',albumId:album.id});
 let state=s.get(a.ludicord).state;assert.equal(state.current?.id,songs[0].id);assert.deepEqual(state.queue.map(q=>q.track.id),songs.slice(1).map(t=>t.id));assert.equal(state.playing,true);
 await s.action(a,{type:'next'});assert.equal(state.current?.id,songs[1].id);
 await s.action(b,{type:'addAlbum',albumId:album.id});assert.deepEqual(state.queue.slice(-3).map(q=>q.track.id),songs.map(t=>t.id));
});
test('liked collection plays all account likes, is isolated and requires DJ privileges',async()=>{
 const s=new RoomService(accountStore()),a=client('a'),b=client('b');await s.connect(a);await s.connect(b);
 await s.action(a,{type:'like',trackId:'demo-1',liked:true});await s.action(a,{type:'like',trackId:'demo-2',liked:true});
 assert.equal((await s.accounts.get('b')).liked.length,0);
 await assert.rejects(s.action(b,{type:'playLiked'}),/DJ/);await s.action(a,{type:'playLiked'});
 const state=s.get(a.ludicord).state;assert.equal(state.current?.id,'demo-2');assert.equal(state.queue[0].track.id,'demo-1');
 await s.action(a,{type:'like',trackId:'demo-2',liked:false});assert.deepEqual((await s.accounts.get('a')).liked.map(t=>t.id),['demo-1']);
});
test('import drafts are account-bound and expired imports cannot be saved',async()=>{
 const s=new RoomService(accountStore()),a=client('a'),b=client('b');await s.connect(a);await s.connect(b);
 const songs=(await import('./music')).catalogue.slice(0,2);
 s.albumDrafts.set('draft',{userId:'a',expires:Date.now()+10000,album:{id:'deezer:test',provider:'deezer',title:'Album',artist:'Artist',sourceUrl:'https://www.deezer.com/album/12',tracks:songs}});
 await assert.rejects(s.action(b,{type:'saveAlbum',importId:'draft'}),/Read/);await s.action(a,{type:'saveAlbum',importId:'draft'});assert.equal((await s.accounts.get('a')).albums.length,1);
 await assert.rejects(s.action(a,{type:'saveAlbum',importId:'draft'}),/Read/);
});
test('DJ preferences restore in a new room and a listener cannot overwrite them',async()=>{
 const accounts=accountStore(),s=new RoomService(accounts),a=client('a'),b=client('b');await s.connect(a);await s.connect(b);
 await s.action(a,{type:'volume',volume:27});await s.action(a,{type:'shuffle'});await s.action(a,{type:'repeat'});
 await assert.rejects(s.action(b,{type:'volume',volume:90}),/DJ/);
 const other=new RoomService(new UserStore(accounts.filename)),newRoom=client('a','other');await other.connect(newRoom);const state=other.get(newRoom.ludicord).state;
 assert.equal(state.volume,27);assert.equal(state.shuffle,true);assert.equal(state.repeat,true);
});
test('invalid collection leaves existing music and queue untouched',async()=>{
 const s=new RoomService(accountStore()),a=client('a');await s.connect(a);const state=s.get(a.ludicord).state,oldId=state.current?.id,oldQueue=state.queue.map(q=>q.id);
 await assert.rejects(s.action(a,{type:'playAlbum',albumId:'missing'}));await assert.rejects(s.action(a,{type:'playLiked'}),/no songs/);
 assert.equal(state.current?.id,oldId);assert.deepEqual(state.queue.map(q=>q.id),oldQueue);
});

test('saved playlist playback preserves repeated songs, uses unique queue entries and stays account-bound',async()=>{
 const s=new RoomService(accountStore()),a=client('a'),b=client('b');await s.connect(a);await s.connect(b);
 const songs=(await import('./music')).catalogue;
 const playlist={id:'spotify:playlist:public-list',kind:'playlist' as const,provider:'spotify' as const,title:'A playlist',artist:'Owner',sourceUrl:'https://open.spotify.com/playlist/test',tracks:[songs[0],songs[1],songs[0]],completeness:'public-snapshot' as const,notice:'Public snapshot'};
 await s.accounts.saveAlbum('a',playlist);
 await assert.rejects(s.action(b,{type:'addAlbum',albumId:playlist.id}),/save this collection/);
 await s.action(a,{type:'playAlbum',albumId:playlist.id});const r=s.get(a.ludicord);
 assert.equal(r.state.current?.id,songs[0].id);assert.deepEqual(r.state.queue.map(q=>q.track.id),[songs[1].id,songs[0].id]);
 await s.action(a,{type:'addAlbum',albumId:playlist.id});assert.equal(new Set(r.state.queue.map(q=>q.id)).size,5);
 await s.action(a,{type:'next'});assert.equal(r.state.current?.id,songs[1].id);await s.action(a,{type:'next'});assert.equal(r.state.current?.id,songs[0].id);
});

test('moving a request uses stable IDs, checks both ends, and requires the DJ', async()=>{
  const s=new RoomService(accountStore()), a=client('a'), b=client('b');
  await s.connect(a);
  await s.connect(b);
  const {queue}=s.get(a.ludicord).state;
  const [first,second,third]=queue;
  const move={type:'move',id:first.id,targetId:third.id};
  for(const type of ['move','playNext','playQueued','remove','undoRemove','mute']){
    await assert.rejects(s.action(b,{...move,type}),/DJ/);
  }
  await assert.rejects(s.action(a,{...move,targetId:'gone'}),/destination/);
  await assert.rejects(s.action(a,{...move,id:'gone'}),/no longer/);
  assert.deepEqual(queue,[first,second,third]);
  await s.action(a,move);
  assert.deepEqual(queue,[second,third,first]);
  await s.action(a,{...move,targetId:second.id});
  assert.deepEqual(queue,[first,second,third]);
});

test('Play Next overrides both repeat and shuffle once, including natural completion',async()=>{
  const s=new RoomService(accountStore()), a=client('a');
  await s.connect(a);
  const {state}=s.get(a.ludicord);
  const [first,second,third]=state.queue;
  state.repeat=true;
  state.shuffle=true;
  await s.action(a,{type:'playNext',id:third.id});
  await s.action(a,{type:'playNext',id:second.id});
  assert.deepEqual(state.queue,[second,third,first]);
  assert.equal(second.priority,true);
  assert.equal(third.priority,undefined);
  await s.action(a,{type:'play'});
  state.position=state.current!.duration;
  s.tick();
  assert.equal(state.current,second.track);
  assert.deepEqual(state.queue,[third,first]);
  state.position=state.current!.duration;
  s.tick();
  assert.equal(state.current,second.track);
  assert.equal(state.shuffle,true);
  await s.action(a,{type:'playNext',id:first.id});
  await s.action(a,{type:'up',id:third.id});
  assert.equal(first.priority,undefined);
});

test('playing a queued duplicate consumes exactly one request and rejects stale clicks',async()=>{
  const s=new RoomService(accountStore()), a=client('a'), b=client('b');
  await s.connect(a);
  await s.connect(b);
  const {state}=s.get(a.ludicord);
  const first=state.queue[0];
  await s.action(b,{type:'add',trackId:first.track.id});
  const duplicate=state.queue.at(-1)!;
  const command={type:'playQueued',id:duplicate.id,trackId:'demo-6'};
  const result=await Promise.allSettled([s.action(a,command),s.action(a,command)]);
  assert.deepEqual(result.map(r=>r.status),['fulfilled','rejected']);
  assert.equal(state.current?.id,first.track.id);
  assert.equal(state.queue[0],first);
  assert.equal(state.queue.length,3);
  assert.equal(state.queue.includes(duplicate),false);
});

test('a failed queued selection keeps the request, previous recording and history',async()=>{
  const {service,fake,track}=liveService(), a=client('a');
  await service.connect(a);
  await service.action(a,{type:'playTrack',trackId:track.id});
  service.remember([{...track,id:'another'}]);
  await service.action(a,{type:'add',trackId:'another'});
  service.searchTracks.clear();
  const {state}=service.get(a.ludicord);
  const request=state.queue[0];
  state.votes=['b'];
  fake.play=async()=>{throw Error('Recording unavailable')};
  await assert.rejects(service.action(a,{type:'playQueued',id:request.id}),/unavailable/);
  assert.deepEqual(state.queue,[request]);
  assert.equal(state.current?.id,track.id);
  assert.equal(state.playing,true);
  assert.deepEqual(state.recent,[track]);
  assert.deepEqual(state.votes,['b']);
});

test('undo is single use, limited to the original DJ and respects queue size and newer priorities',async()=>{
  const s=new RoomService(accountStore()), a=client('a'), b=client('b');
  await s.connect(a);
  await s.connect(b);
  const r=s.get(a.ludicord);
  const [first,second,third]=r.state.queue;
  const undo={type:'undoRemove',id:first.id};
  await s.action(a,{type:'playNext',id:first.id});
  await s.action(a,{type:'remove',id:first.id});
  await assert.rejects(s.action(a,{...undo,id:second.id}),/undone/);
  r.state.dj='b';
  await assert.rejects(s.action(b,undo),/undone/);
  r.state.dj='a';
  r.state.queue=Array.from({length:500},()=>({...third,id:crypto.randomUUID()}));
  await assert.rejects(s.action(a,undo),/full/);
  r.state.queue=[second,third];
  await s.action(a,{type:'playNext',id:third.id});
  await s.action(a,undo);
  assert.deepEqual(r.state.queue,[third,first,second]);
  assert.equal(third.priority,true);
  assert.equal(first.priority,undefined);
  await assert.rejects(s.action(a,undo),/undone/);
  await s.action(a,{type:'remove',id:first.id});
  r.removed!.expiresAt=Date.now()-1;
  await assert.rejects(s.action(a,undo),/undone/);
});

test('recent songs are bounded, unique and reusable only in their room',async()=>{
  const {service,track}=liveService(), a=client('a'), b=client('b');
  await service.connect(a);
  await service.connect(b);
  const {state}=service.get(a.ludicord);
  for(let n=0;n<15;n++){
    const id='song-'+n;
    service.remember([{...track,id}]);
    await service.action(a,{type:'playTrack',trackId:id});
  }
  await service.action(a,{type:'playTrack',trackId:'song-9'});
  assert.equal(state.recent?.length,12);
  assert.equal(state.recent?.[0].id,'song-9');
  assert.equal(new Set(state.recent?.map(t=>t.id)).size,12);
  service.searchTracks.clear();
  await assert.rejects(service.action(b,{type:'requeue',trackId:'song-0'}),/Search/);
  await service.action(b,{type:'requeue',trackId:'song-9'});
  assert.equal(state.queue[0].requestedBy,'b');
  assert.equal(state.queue[0].track,state.recent?.[0]);
  const other=new RoomService(accountStore()), c=client('c','other');
  await other.connect(c);
  await assert.rejects(other.action(c,{type:'requeue',trackId:'song-9'}),/Search/);
});

test('room mute survives track changes without changing the saved volume',async()=>{
  const {service,track,fake,calls}=liveService(), a=client('a');
  await service.connect(a);
  const volumes:number[]=[];
  Object.assign(fake.nodes.players.get('guild')!,{async setGlobalVolume(value:number){volumes.push(value)}});
  await service.action(a,{type:'volume',volume:37});
  await service.action(a,{type:'mute',muted:true});
  await service.action(a,{type:'shuffle'});
  await service.action(a,{type:'playTrack',trackId:track.id});
  assert.equal(calls.at(-1),'play:remembered:0');
  assert.equal((await service.accounts.get('a')).config.volume,37);
  await service.action(a,{type:'mute',muted:false});
  assert.deepEqual(volumes,[37,0,37]);
  await service.action(a,{type:'mute',muted:true});
  await service.action(a,{type:'volume',volume:81});
  assert.equal(service.get(a.ludicord).state.muted,false);
});

test('a failed queue selection in an idle room cannot play twice after a retry',async()=>{
  const {service,fake,track}=liveService(), a=client('a');
  await service.connect(a);
  const {state}=service.get(a.ludicord);
  const play=fake.play;
  fake.play=async()=>{throw Error('Lavalink unavailable')};
  await assert.rejects(service.action(a,{type:'add',trackId:track.id}),/unavailable/);
  await assert.rejects(service.action(a,{type:'playQueued',id:state.queue[0].id}),/unavailable/);
  assert.equal(state.current,null);
  assert.equal(state.queue.length,1);
  fake.play=play;
  await service.action(a,{type:'play'});
  assert.equal(state.current,track);
  assert.equal(state.queue.length,0);
});
