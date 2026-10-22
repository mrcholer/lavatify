import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import type {Player, Track as Recording} from 'shoukaku';
import {PlaybackSession, RecordingUnavailableError, safeDiagnostic, selectRecordings} from './playback';
import {MusicBot} from '../server/bot';
import {RoomService} from '../server/rooms';
import type {LudicordWebSocketClient} from 'ludicord/ws/server';
import {UserStore} from '../server/users';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const song={id:'test-song',title:'Sunflower',artist:'Post Malone',duration:158000,color:'#333'};
function recording(id:string,source='youtube'):Recording {
 return {encoded:id,info:{identifier:id,sourceName:source,title:song.title,author:song.artist,length:song.duration,isSeekable:true,isStream:false,position:0,uri:`https://example.test/${id}`},pluginInfo:{}};
}
function harness(candidates:Recording[],bot=new MusicBot()) {
 bot.start=async()=>{};bot.resolve=async()=>candidates;
 const emitter=new EventEmitter(),calls:{encoded:string;position:number;userData:unknown}[]=[];
 const controls:{pause:boolean[];seek:number[];volume:number[]}={pause:[],seek:[],volume:[]};
 const fake=Object.assign(emitter,{track:null as string|null,paused:false,node:{rest:{getPlayer:async()=>({state:{connected:true}})}},playTrack:async(options:any)=>{
  calls.push({...options.track,position:options.position});
  fake.track=options.track.encoded;fake.paused=!!options.paused;
  const track=candidates.find(t=>t.encoded===options.track.encoded)!;
  queueMicrotask(()=>emitter.emit('start',{track:{...track,userData:options.track.userData}}));
 },stopTrack:async()=>{fake.track=null},seekTo:async(position:number)=>{controls.seek.push(position)},setGlobalVolume:async(volume:number)=>{controls.volume.push(volume)},setPaused:async(paused:boolean)=>{fake.paused=paused;controls.pause.push(paused)}}) as unknown as Player;
 bot.nodes.players.set('guild',fake);bot.watch('guild',fake);
 return {bot,emitter,calls,controls,event:(r:Recording,attempt=bot.playback.get('guild')!.attempt)=>({track:{...r,userData:{lavatifyAttempt:attempt}}})};
}

test('candidate selection retains a different source within a bounded recovery list',()=>{
 const selected=selectRecordings([recording('a'),recording('b'),recording('c'),recording('d'),recording('e'),recording('sc','soundcloud')]);
 assert.equal(selected.length,5);assert.equal(selected[1].info.sourceName,'soundcloud');
});

test('manual retry re-resolves original recordings even when every prior copy failed',async()=>{
 const bot=new MusicBot(),original=recording('official'),queries:string[]=[];
 bot.start=async()=>{};
 bot.nodes.getIdealNode=(()=>({rest:{resolve:async(query:string)=>{queries.push(query);return {loadType:'search',data:[original]}}}})) as any;
 try{
  bot.unavailable.set(original.encoded,Date.now()+600000);
  bot.recordings.set(song.id,{expires:Date.now()+600000,tracks:[original]});
  assert.deepEqual(await bot.resolve(song),[original]);
  assert.ok(queries.some(q=>q.startsWith('ytsearch:')));
  bot.nodes.emit('ready','main',false,false);
  assert.equal(bot.unavailable.size,0);assert.equal(bot.recordings.size,0);
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});

test('the broken OAuth TV client reports a plugin fix rather than another login prompt',async()=>{
 const a=recording('a'),{bot,emitter,event}=harness([a]);
 try{
  await bot.play('guild','room',song);bot.onInterruption=()=>{};
  emitter.emit('exception',{...event(a),exception:{message:'Client [TVHTML5] failed: The page needs to be reloaded. Client [WEB] failed: This video requires login.',cause:'AllClientsFailedException',severity:'suspicious'}});
  await assert.rejects(bot.recover('guild',bot.playback.get('guild')!,65),/Update the node's youtube-plugin/);
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});

test('signature parsing failures take precedence over login errors from non-OAuth clients',async()=>{
 const a=recording('a'),{bot,emitter,event}=harness([a]);
 try{
  await bot.play('guild','room',song);bot.onInterruption=()=>{};
  emitter.emit('exception',{...event(a),exception:{message:'Client [TVHTML5] failed: Must find sig function from script. Client [WEB] failed: This video requires login.',cause:'AllClientsFailedException',severity:'suspicious'}});
  await assert.rejects(bot.recover('guild',bot.playback.get('guild')!,65),/Configure its remote cipher service/);
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});
test('an exception after 25 seconds resumes another recording at the last position',async()=>{
 const a=recording('a'),b=recording('b','soundcloud'),{bot,emitter,calls,event}=harness([a,b]);
 try {
  await bot.play('guild','room',song,65);
  emitter.emit('update',{state:{connected:true,position:25000}});
  const old=event(a);let recovering=Promise.resolve(false),interruptions=0;
  bot.onInterruption=(guild,session)=>{interruptions++;recovering=bot.recover(guild,session,65)};
  emitter.emit('exception',{...old,exception:{message:'HTTP 403',cause:'source stream rejected',severity:'common'}});
  emitter.emit('end',{...old,reason:'loadFailed'});
  assert.equal(await recovering,true);assert.equal(interruptions,1);
  assert.deepEqual(calls.map(c=>[c.encoded,c.position]),[['a',0],['b',25000]]);
  assert.equal(bot.playback.get('guild')?.phase,'playing');
  emitter.emit('exception',{...old,exception:{message:'Old failure',cause:'late',severity:'common'}});
  assert.equal(interruptions,1);assert.ok(bot.unavailable.has('a'));
 }finally{await bot.client.destroy();}
});
test('an early finished event recovers instead of advancing the queue; real finish advances once',async()=>{
 const a=recording('a'),b=recording('b'),{bot,emitter,event}=harness([a,b]);
 try {
  await bot.play('guild','room',song);let ended=0,interrupted=0;
  bot.onEnd=()=>ended++;bot.onInterruption=()=>interrupted++;
  emitter.emit('update',{state:{connected:true,position:25000}});
  emitter.emit('end',{...event(a),reason:'finished'});
  assert.equal(ended,0);assert.equal(interrupted,1);
  await bot.recover('guild',bot.playback.get('guild')!,65);
  emitter.emit('update',{state:{connected:true,position:157000}});
  emitter.emit('end',{...event(b),reason:'finished'});
  emitter.emit('end',{...event(b),reason:'finished'});
  assert.equal(ended,1);
 }finally{await bot.client.destroy();}
});
test('manual replacement and stop cannot trigger recovery from stale events',async()=>{
 const a=recording('a'),{bot,emitter,event}=harness([a]);
 try {
  await bot.play('guild','room',song);const stale=event(a);let interrupted=0;
  bot.onInterruption=()=>interrupted++;
  await bot.play('guild','room',{...song,id:'new-song'});
  emitter.emit('stuck',{...stale,thresholdMs:10000});
  emitter.emit('end',{...event(a),reason:'replaced'});
  assert.equal(interrupted,0);
  await bot.stopTrack('guild');emitter.emit('end',{...stale,reason:'finished'});
  assert.equal(bot.playback.size,0);assert.equal(interrupted,0);
 }finally{await bot.client.destroy();}
});
test('all unavailable alternatives fail once without an infinite replay loop',async()=>{
 const a=recording('a'),{bot,emitter,event}=harness([a]);
 try {
  await bot.play('guild','room',song);
  bot.onInterruption=()=>{};emitter.emit('stuck',{...event(a),thresholdMs:10000});
  await assert.rejects(bot.recover('guild',bot.playback.get('guild')!,65),/All matching recordings/);
  assert.equal(bot.playback.get('guild')!.phase,'failed');
  assert.equal(await bot.recover('guild',bot.playback.get('guild')!,65),false);
 }finally{await bot.client.destroy();}
});
test('node login restrictions surface as a specific error after recordings are exhausted',async()=>{
 const a=recording('a'),{bot,emitter,event}=harness([a]);
 try {
  await bot.play('guild','room',song);bot.onInterruption=()=>{};
  emitter.emit('exception',{...event(a),exception:{message:'This video requires login.',cause:'AllClientsFailedException',severity:'suspicious'}});
  await assert.rejects(bot.recover('guild',bot.playback.get('guild')!,65),/YouTube playback is blocked.*login required/);
 }finally{await bot.client.destroy();}
});
test('failure just after a start event is detected during voice verification',async()=>{
 const a=recording('a'),b=recording('b'),{bot,emitter,calls,event}=harness([a,b]);
 try {
  const player=bot.nodes.players.get('guild')!;
  player.node.rest.getPlayer=async()=>{
   if(calls.at(-1)?.encoded==='a')emitter.emit('exception',{...event(a),exception:{message:'Failed after start',cause:'403',severity:'common'}});
   return {state:{connected:true}} as any;
  };
  await bot.play('guild','room',song);
  assert.deepEqual(calls.map(c=>c.encoded),['a','b']);
  assert.equal(bot.playback.get('guild')?.recording?.encoded,'b');
 }finally{await bot.client.destroy();}
});
test('explicit seek back to the beginning updates the recovery position',async()=>{
 const {bot,emitter}=harness([recording('a')]);
 try {await bot.play('guild','room',song);emitter.emit('update',{state:{connected:true,position:25000}});await bot.seek('guild',0);assert.equal(bot.playback.get('guild')!.position,0);}finally{await bot.client.destroy();}
});
test('silent stalled playback is detected, while intentional pauses are preserved',async()=>{
 const a=recording('a'),{bot,emitter,event}=harness([a]);
 try {
  await bot.play('guild','room',song);emitter.emit('update',{state:{connected:true,position:25000}});
  const session=bot.playback.get('guild')!;let interrupted=0;bot.onInterruption=()=>interrupted++;
  bot.nodes.players.get('guild')!.node.rest.getPlayer=async()=>({state:{connected:true,position:25000},paused:false,track:event(a).track}) as any;
  await bot.pause('guild',true);session.lastAdvanceAt=Date.now()-30000;
  await bot.checkPlayback('guild');assert.equal(interrupted,0);
  await bot.pause('guild',false);session.lastAdvanceAt=Date.now()-30000;
  await bot.checkPlayback('guild');assert.equal(interrupted,1);assert.equal(session.phase,'interrupted');
 }finally{await bot.client.destroy();}
});
test('an advancing node position prevents watchdog recovery despite missing websocket updates',async()=>{
 const a=recording('a'),{bot,event}=harness([a]);
 try {
  await bot.play('guild','room',song);const session=bot.playback.get('guild')!;
  session.lastAdvanceAt=Date.now()-30000;let interrupted=0;bot.onInterruption=()=>interrupted++;
  bot.nodes.players.get('guild')!.node.rest.getPlayer=async()=>({state:{connected:true,position:27000},paused:false,track:event(a).track}) as any;
  await bot.checkPlayback('guild');assert.equal(interrupted,0);assert.equal(session.position,27000);
 }finally{await bot.client.destroy();}
});
function liveRoom() {
 const service=new RoomService(new UserStore(join(tmpdir(),'lavatify-tests',crypto.randomUUID(),'users.json')));service.live=true;const bot=service.engine();
 bot.membership=async()=>[{id:'dj',name:'DJ',avatar:''}];
 bot.nodes.connections.set('guild',{channelId:'room'} as any);
 const user={id:'client',ludicord:{kind:'development',authenticated:true,user:{id:'dj',displayName:'DJ',username:'dj',avatar:null},applicationId:'app',guildId:'guild',channelId:'room',scopes:['identify'],issuedAt:Date.now(),expiresAt:Date.now()+60000},emit:()=>{}} as unknown as LudicordWebSocketClient;
 service.remember([song,{...song,id:'new-song'}]);return {service,bot,user};
}

test('album completion accepts a node-reencoded recording and advances once per album entry',async()=>{
 const {service,bot,user}=liveRoom(),a=recording('a'),{emitter,event,calls}=harness([a],bot);
 try{
  await service.connect(user);
  const tracks=[song,{...song,id:'new-song'},{...song,id:'new-song'}];
  const album={id:'spotify:album-test',provider:'spotify' as const,title:'Album',artist:song.artist,sourceUrl:'https://open.spotify.com/album/test',tracks};
  await service.accounts.saveAlbum('dj',album);
  await service.action(user,{type:'playAlbum',albumId:album.id});
  const room=service.get(user.ludicord);
  for(const remaining of [1,0,-1]){
   const completed=event(a);
   // Lavalink re-encodes an AudioTrack at its current position, so the end
   // payload differs from the recording loaded at position zero.
   completed.track.encoded=`a:position=${song.duration}`;
   completed.track.info={...a.info,position:song.duration};
   emitter.emit('end',{...completed,reason:'finished'});
   emitter.emit('end',{...completed,reason:'finished'});
   await room.pending;
   if(remaining>=0){
    assert.equal(room.state.current?.id,'new-song');
    assert.equal(room.state.queue.length,remaining);
    assert.equal(room.state.playbackStatus,'playing');
    assert.equal(room.state.position,0);
   }else{
    assert.equal(room.state.current,null);assert.equal(room.state.playbackStatus,'idle');
   }
  }
  assert.equal(calls.length,3);
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});

test('reencoded progress belongs to the active recording and attempt, never an older repeated play',()=>{
 const a=recording('a'),session=new PlaybackSession(song,[a]);session.next();
 const progressed={...a,encoded:'a:position=25000',info:{...a.info,position:25000},userData:{lavatifyAttempt:session.attempt}};
 assert.equal(session.matches(progressed),true);
 assert.equal(session.matches({...progressed,info:{...progressed.info,identifier:'different-song'}}),false);
 assert.equal(session.matches({...progressed,info:{...progressed.info,sourceName:'soundcloud'}}),false);
 const stale={...progressed,userData:{lavatifyAttempt:'older-attempt'}},untagged={...progressed,userData:undefined};
 assert.equal(session.matches(stale),false);
 assert.equal(session.matches(untagged),false);
});

test('watchdog accepts reencoded REST progress instead of treating a healthy song as frozen',async()=>{
 const a=recording('a'),{bot,event}=harness([a]);
 try{
  await bot.play('guild','room',song);
  const session=bot.playback.get('guild')!;session.lastAdvanceAt=Date.now()-30000;
  let interrupted=0;bot.onInterruption=()=>interrupted++;
  const progressed=event(a).track;progressed.encoded='a:position=27000';progressed.info={...a.info,position:27000};
  bot.nodes.players.get('guild')!.node.rest.getPlayer=async()=>({state:{connected:true,position:27000},paused:false,track:progressed}) as any;
  await bot.checkPlayback('guild');
  assert.equal(session.position,27000);assert.equal(interrupted,0);
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});

test('natural end advances the room exactly once, including repeated queue entries and an empty queue',async()=>{
 const {service,bot,user}=liveRoom(),a=recording('a'),{emitter,event,calls}=harness([a],bot);
 try{
  await service.connect(user);await service.action(user,{type:'playTrack',trackId:song.id});
  await service.action(user,{type:'add',trackId:'new-song'});await service.action(user,{type:'add',trackId:'new-song'});
  const room=service.get(user.ludicord);
  for(const remaining of [1,0]){
   emitter.emit('update',{state:{connected:true,position:153000}});
   const ended=event(a);emitter.emit('end',{...ended,reason:'finished'});emitter.emit('end',{...ended,reason:'finished'});
   await room.pending;
   assert.equal(room.state.current?.id,'new-song');assert.equal(room.state.queue.length,remaining);
   assert.equal(room.state.playbackStatus,'playing');assert.equal(room.state.position,0);
  }
  assert.equal(calls.length,3);
  emitter.emit('update',{state:{connected:true,position:153000}});emitter.emit('end',{...event(a),reason:'finished'});await room.pending;
  assert.equal(room.state.current,null);assert.equal(room.state.playbackStatus,'idle');assert.equal(room.state.playing,false);assert.equal(bot.playback.size,0);
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});

test('fresh end-event progress overrides an old periodic position, but early cutoffs still recover',async()=>{
 const a=recording('a'),{bot,emitter,event}=harness([a]);
 try{
  await bot.play('guild','room',song);let ended=0,interrupted=0;bot.onEnd=()=>ended++;bot.onInterruption=()=>interrupted++;
  emitter.emit('update',{state:{connected:true,position:125000}});
  const end=event(a);end.track.info={...a.info,position:157900};emitter.emit('end',{...end,reason:'finished'});
  assert.equal(ended,1);assert.equal(interrupted,0);
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});

test('watchdog reconciles a missed finish only after near-end progress and an idle node',async()=>{
 const a=recording('a'),{bot,emitter}=harness([a]);
 try{
  await bot.play('guild','room',song);let ended=0,interrupted=0;bot.onEnd=()=>ended++;bot.onInterruption=()=>interrupted++;
  emitter.emit('update',{state:{connected:true,position:153000}});
  bot.playback.get('guild')!.lastAdvanceAt=Date.now()-30000;
  bot.nodes.players.get('guild')!.node.rest.getPlayer=async()=>({state:{connected:true,position:0},paused:false,track:null}) as any;
  await bot.checkPlayback('guild');await bot.checkPlayback('guild');assert.equal(ended,1);assert.equal(interrupted,0);
  await bot.play('guild','room',song);emitter.emit('update',{state:{connected:true,position:25000}});
  bot.playback.get('guild')!.lastAdvanceAt=Date.now()-30000;await bot.checkPlayback('guild');assert.equal(ended,1);assert.equal(interrupted,1);
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});

test('manual next skips an unavailable request instead of restoring it at the head of the queue',async()=>{
 const {service,bot,user}=liveRoom(),a=recording('a'),{calls}=harness([a],bot);
 try{
  await service.connect(user);await service.action(user,{type:'playTrack',trackId:song.id});
  await service.action(user,{type:'add',trackId:'new-song'});await service.action(user,{type:'add',trackId:song.id});
  bot.resolve=async track=>{if(track.id==='new-song')throw new RecordingUnavailableError('No original recording matched');return [a]};
  await service.action(user,{type:'next'});
  const room=service.get(user.ludicord);
  assert.equal(room.state.current?.id,song.id);assert.equal(room.state.queue.length,0);assert.equal(room.state.playbackStatus,'playing');assert.equal(calls.length,2);
  assert.ok(room.state.activity.some(s=>s.includes('Skipped unavailable song')));
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});

test('failed song selection keeps the actual playing recording and its position',async()=>{
 const {service,bot,user}=liveRoom(),a=recording('a'),{emitter}=harness([a],bot);
 try{
  await service.connect(user);await service.action(user,{type:'playTrack',trackId:song.id});
  emitter.emit('update',{state:{connected:true,position:25000}});
  const session=bot.playback.get('guild');
  bot.resolve=async()=>{throw new RecordingUnavailableError('No original recording matched')};
  await assert.rejects(service.action(user,{type:'playTrack',trackId:'new-song'}),/No original/);
  const state=service.get(user.ludicord).state;
  assert.equal(bot.playback.get('guild'),session);assert.equal(state.current?.id,song.id);
  assert.equal(state.playing,true);assert.equal(state.playbackStatus,'playing');assert.equal(state.position,25000);
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});

test('transport controls use active playback after a stale room error without resolving another song',async()=>{
 const {service,bot,user}=liveRoom(),a=recording('a'),{controls}=harness([a],bot);
 try{
  await service.connect(user);await service.action(user,{type:'playTrack',trackId:song.id});
  const room=service.get(user.ludicord);room.state.playing=false;room.state.playbackStatus='error';
  let searches=0;bot.resolve=async()=>{searches++;throw new RecordingUnavailableError('No original recording matched')};
  await service.action(user,{type:'play'});assert.equal(room.state.playing,false);assert.equal(room.state.playbackStatus,'paused');
  await service.action(user,{type:'play'});assert.equal(room.state.playing,true);
  await service.action(user,{type:'seek',position:0});await service.action(user,{type:'seek',position:12000});
  await service.action(user,{type:'volume',volume:45});await service.action(user,{type:'shuffle'});await service.action(user,{type:'repeat'});
  assert.equal(searches,0);assert.deepEqual(controls.pause,[true,false]);assert.deepEqual(controls.seek,[0,12000]);assert.deepEqual(controls.volume,[45]);
  assert.equal(room.state.shuffle,true);assert.equal(room.state.repeat,true);
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});

test('a failed selection preserves a paused recording and Play resumes it without a new search',async()=>{
 const {service,bot,user}=liveRoom(),a=recording('a'),{controls}=harness([a],bot);
 try{
  await service.connect(user);await service.action(user,{type:'playTrack',trackId:song.id});await service.action(user,{type:'play'});
  let searches=0;bot.resolve=async()=>{searches++;throw new RecordingUnavailableError('No original recording matched')};
  await assert.rejects(service.action(user,{type:'playTrack',trackId:'new-song'}),/No original/);
  const room=service.get(user.ludicord);
  assert.equal(room.state.current?.id,song.id);assert.equal(room.state.playbackStatus,'paused');assert.equal(room.state.playing,false);
  await service.action(user,{type:'play'});assert.equal(room.state.playing,true);
  assert.equal(searches,1);assert.deepEqual(controls.pause,[true,false]);
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});

test('a failed replacement with no audio is not restored as playing, and retry starts rather than pauses it',async()=>{
 const {service,bot,user}=liveRoom(),a=recording('a'),{calls,controls}=harness([a],bot);
 try{
  await service.connect(user);await service.action(user,{type:'playTrack',trackId:song.id});
  const play=bot.play.bind(bot);
  bot.play=async(guild,channel,track)=>{
   await bot.stopTrack(guild);throw new RecordingUnavailableError('Matching streams failed');
  };
  await assert.rejects(service.action(user,{type:'playTrack',trackId:'new-song'}),/streams failed/);
  const room=service.get(user.ludicord);
  assert.equal(room.state.current?.id,'new-song');assert.equal(room.state.playing,false);assert.equal(room.state.playbackStatus,'error');
  bot.play=play;await service.action(user,{type:'play'});
  assert.equal(room.state.current?.id,'new-song');assert.equal(room.state.playing,true);assert.equal(calls.length,2);assert.deepEqual(controls.pause,[]);
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});

test('manual next preserves the requested queue and actual playback on a node service failure',async()=>{
 const {service,bot,user}=liveRoom(),a=recording('a'),{emitter}=harness([a],bot);
 try{
  await service.connect(user);await service.action(user,{type:'playTrack',trackId:song.id});await service.action(user,{type:'add',trackId:'new-song'});
  emitter.emit('update',{state:{connected:true,position:25000}});
  bot.resolve=async()=>{throw Error('The music node is reconnecting')};
  await assert.rejects(service.action(user,{type:'next'}),/reconnecting/);
  const state=service.get(user.ludicord).state;
  assert.equal(state.current?.id,song.id);assert.equal(state.queue[0].track.id,'new-song');assert.equal(state.playing,true);assert.equal(state.position,25000);
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});

test('manual next bounds unavailable runs without leaving the same failed queue head to retry',async()=>{
 const {service,bot,user}=liveRoom(),a=recording('a');harness([a],bot);
 try{
  await service.connect(user);await service.action(user,{type:'playTrack',trackId:song.id});
  for(let i=0;i<5;i++)await service.action(user,{type:'add',trackId:'new-song'});
  let attempts=0;bot.resolve=async()=>{attempts++;throw new RecordingUnavailableError('No original recording matched')};
  await service.action(user,{type:'next'});
  const state=service.get(user.ludicord).state;
  assert.equal(attempts,3);assert.equal(state.current,null);assert.equal(state.queue.length,2);assert.equal(bot.playback.size,0);
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});

test('automatic next skips an unavailable recording and plays the following request',async()=>{
 const {service,bot,user}=liveRoom(),a=recording('a'),{emitter,event,calls}=harness([a],bot);
 try{
  await service.connect(user);await service.action(user,{type:'playTrack',trackId:song.id});
  await service.action(user,{type:'add',trackId:'new-song'});await service.action(user,{type:'add',trackId:song.id});
  bot.resolve=async track=>{if(track.id==='new-song')throw new RecordingUnavailableError('No original recording matched');return [a]};
  emitter.emit('update',{state:{connected:true,position:153000}});emitter.emit('end',{...event(a),reason:'finished'});
  const room=service.get(user.ludicord);await room.pending;
  assert.equal(room.state.current?.id,song.id);assert.equal(room.state.queue.length,0);assert.equal(room.state.playing,true);assert.equal(calls.length,2);
  assert.ok(room.state.activity.some(s=>s.includes('Skipped unavailable song')));
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});

test('node failures preserve the next request without restoring the finished song',async()=>{
 const {service,bot,user}=liveRoom(),a=recording('a'),{emitter,event}=harness([a],bot);
 try{
  await service.connect(user);await service.action(user,{type:'playTrack',trackId:song.id});await service.action(user,{type:'add',trackId:'new-song'});
  bot.resolve=async()=>{throw Error('The music node is reconnecting')};
  emitter.emit('update',{state:{connected:true,position:153000}});emitter.emit('end',{...event(a),reason:'finished'});
  const room=service.get(user.ludicord);await room.pending;
  assert.equal(room.state.current,null);assert.equal(room.state.queue[0].track.id,'new-song');assert.equal(room.state.playing,false);assert.equal(room.state.playbackStatus,'error');
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});

test('automatic next bounds unavailable runs and preserves the rest of a long queue',async()=>{
 const {service,bot,user}=liveRoom(),a=recording('a'),{emitter,event}=harness([a],bot);
 try{
  await service.connect(user);await service.action(user,{type:'playTrack',trackId:song.id});
  for(let i=0;i<5;i++)await service.action(user,{type:'add',trackId:'new-song'});
  let attempted=0;bot.resolve=async()=>{attempted++;throw new RecordingUnavailableError('No original recording matched')};
  emitter.emit('update',{state:{connected:true,position:153000}});emitter.emit('end',{...event(a),reason:'finished'});
  const room=service.get(user.ludicord);await room.pending;
  assert.equal(attempted,3);assert.equal(room.state.current,null);assert.equal(room.state.queue.length,2);assert.equal(room.state.playbackStatus,'error');assert.equal(bot.playback.size,0);
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});

test('repeat restarts only the completed song, while stale finish cannot consume its queue',async()=>{
 const {service,bot,user}=liveRoom(),a=recording('a'),{emitter,event,calls}=harness([a],bot);
 try{
  await service.connect(user);await service.action(user,{type:'playTrack',trackId:song.id});await service.action(user,{type:'add',trackId:'new-song'});
  const room=service.get(user.ludicord);room.state.repeat=true;
  emitter.emit('update',{state:{connected:true,position:153000}});const old=event(a);emitter.emit('end',{...old,reason:'finished'});await room.pending;
  emitter.emit('end',{...old,reason:'finished'});await room.pending;
  assert.equal(room.state.current?.id,song.id);assert.equal(room.state.queue.length,1);assert.equal(room.state.playbackStatus,'playing');assert.equal(room.state.position,0);assert.equal(calls.length,2);
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});

test('exhausted mid-song recovery continues with the next queued song',async()=>{
 const {service,bot,user}=liveRoom(),a=recording('a'),{emitter,event,calls}=harness([a],bot);
 try{
  await service.connect(user);await service.action(user,{type:'playTrack',trackId:song.id});await service.action(user,{type:'add',trackId:'new-song'});
  emitter.emit('update',{state:{connected:true,position:25000}});emitter.emit('stuck',{...event(a),thresholdMs:10000});
  const room=service.get(user.ludicord);await room.pending;
  assert.equal(room.state.current?.id,'new-song');assert.equal(room.state.queue.length,0);assert.equal(room.state.playbackStatus,'playing');assert.equal(calls.length,2);
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});
test('room recovery preserves the requested song, queue and authoritative playback position',async()=>{
 const {service,bot,user}=liveRoom(),a=recording('a'),b=recording('b','soundcloud'),{emitter,event}=harness([a,b],bot);
 try {
  await service.connect(user);await service.action(user,{type:'playTrack',trackId:song.id});
  await service.action(user,{type:'add',trackId:'new-song'});
  emitter.emit('update',{state:{connected:true,position:25000}});
  emitter.emit('exception',{...event(a),exception:{message:'Source broke',cause:'503',severity:'common'}});
  const room=service.get(user.ludicord);await room.pending;
  assert.equal(room.state.current?.id,song.id);assert.equal(room.state.queue.length,1);
  assert.equal(room.state.position,25000);assert.equal(room.state.playing,true);assert.equal(room.state.playbackStatus,'playing');
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});
test('a DJ selection queued before an interruption takes precedence over recovery',async()=>{
 const {service,bot,user}=liveRoom(),a=recording('a'),b=recording('b'),{emitter,event,calls}=harness([a,b],bot);
 try {
  await service.connect(user);await service.action(user,{type:'playTrack',trackId:song.id});
  const old=event(a),selection=service.action(user,{type:'playTrack',trackId:'new-song'});
  emitter.emit('exception',{...old,exception:{message:'Late source error',cause:'503',severity:'common'}});
  await selection;const room=service.get(user.ludicord);await room.pending;
  assert.equal(room.state.current?.id,'new-song');assert.equal(room.state.playbackStatus,'playing');assert.equal(calls.length,2);
 }finally{clearInterval(bot.watchdog);await bot.client.destroy();}
});
test('session attempts are unique and diagnostics omit credentials and stream URLs',()=>{
 const session=new PlaybackSession(song,[recording('a'),recording('b')]);session.next();const first=session.attempt;session.next();assert.notEqual(session.attempt,first);
 const saved=process.env.LAVALINK_PASSWORD;process.env.LAVALINK_PASSWORD='test-secret';
 try{assert.equal(safeDiagnostic('Failed test-secret at https://media.test/stream?token=abc\nnext'),'Failed [redacted] at [url] next');}finally{if(saved===undefined)delete process.env.LAVALINK_PASSWORD;else process.env.LAVALINK_PASSWORD=saved;}
});
