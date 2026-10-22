import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {BotPool,configuredBotTokens} from '../server/bot-pool';
import {MusicBot} from '../server/bot';
import {RoomService} from '../server/rooms';
import {UserStore} from '../server/users';
import {PlaybackSession,safeDiagnostic} from './playback';
import type {LudicordWebSocketClient} from 'ludicord/ws/server';

test('bot identity prefers the Discord global name and falls back to its username',()=>{
 const user={id:'bot-id',globalName:'Room Music',username:'room_music_bot',displayAvatarURL:()=> 'https://example.test/avatar.png'};
 const identity=()=>MusicBot.prototype.identity.call({client:{user}} as any);
 assert.equal(identity()?.name,'Room Music');
 (user as {globalName:string|null}).globalName=null;
 assert.equal(identity()?.name,'room_music_bot');
 assert.equal(MusicBot.prototype.identity.call({client:{user:null}} as any),null);
});

function deferred(){let resolve!:()=>void;const promise=new Promise<void>(r=>resolve=r);return {promise,resolve};}
function fakeBot(name:string){
 const calls:string[]=[],players=new Map<string,any>(),connections=new Map<string,{channelId:string}>(),playback=new Map<string,PlaybackSession>();
 const guilds=new Map<string,any>();
 const fake={calls,unavailable:false,joining:new Map<string,{promise:Promise<unknown>}>(),playback,
  nodes:{players,connections},client:{guilds:{cache:guilds}},
  identity(){return {id:name,name,avatar:''}},
  ready(){return !fake.unavailable},
  occupied(guild:string,channel:string){const occupied=connections.get(guild)?.channelId;return !!occupied&&occupied!==channel},
  async start(){if(fake.unavailable)throw Error('Offline bot private-token');calls.push('start')},
  async membership(guild:string,channel:string,user:string){
   if(fake.unavailable)throw Error('Missing voice permissions private-token');
   if(user==='outsider')throw Error('Join this voice channel to control its music.');
   if(fake.occupied(guild,channel))throw Error('Other channel is taken');
   return ['a','b','c'].map(id=>({id,name:id,avatar:null}));
  },
  async player(guild:string,channel:string){
   if(fake.occupied(guild,channel))throw Error('Other channel is taken');
   connections.set(guild,{channelId:channel});
   if(!players.has(guild))players.set(guild,{track:null,async setGlobalVolume(volume:number){calls.push(`volume:${guild}:${volume}`)}});
   return players.get(guild);
  },
  async play(guild:string,channel:string,track:any,volume:number){
   const player=await fake.player(guild,channel);player.track=track.id;
   const session=new PlaybackSession(track,[]);session.phase='playing';playback.set(guild,session);
   calls.push(`play:${guild}:${channel}:${track.id}:${volume}`);
  },
  async pause(guild:string,value:boolean){calls.push(`pause:${guild}:${value}`);playback.get(guild)!.paused=value},
  async seek(guild:string,position:number){calls.push(`seek:${guild}:${position}`)},
  async stopTrack(guild:string){playback.delete(guild);players.get(guild).track=null;calls.push(`stop:${guild}`)},
  async leave(guild:string){calls.push(`leave:${guild}`);connections.delete(guild);players.delete(guild);playback.delete(guild)},
  async stop(){calls.push('shutdown')},
 };
 return {bot:fake as unknown as MusicBot,fake,calls,guilds};
}
function client(user:string,channel:string,guild='guild'){
 return {id:crypto.randomUUID(),ludicord:{kind:'development',authenticated:true,user:{id:user,displayName:user,username:user,avatar:null},applicationId:'app',guildId:guild,channelId:channel,scopes:['identify'],issuedAt:Date.now(),expiresAt:Date.now()+60000},emit:()=>{}} as unknown as LudicordWebSocketClient;
}
function roomService(bots:MusicBot[]){
 const service=new RoomService(new UserStore(join(tmpdir(),'lavatify-tests',crypto.randomUUID(),'users.json')));service.live=true;service.pool=new BotPool(bots);
 service.remember([{id:'one',title:'First song',artist:'Artist',duration:120000,color:'#333'},{id:'two',title:'Second song',artist:'Artist',duration:120000,color:'#333'}]);return service;
}

test('token configuration deduplicates accounts and never echoes invalid private configuration',()=>{
 const id=Buffer.from('123456789012345678').toString('base64url'),first=`${id}.a.old`,rotated=`${id}.a.new`;
 assert.deepEqual(configuredBotTokens(first,JSON.stringify([first,rotated,'second-token'])),[first,'second-token']);
 assert.deepEqual(configuredBotTokens('',JSON.stringify(['second-token'])),['second-token']);
 for(const value of ['private-token','{"secret":"private-token"}','[1]','[""]'])assert.throws(()=>configuredBotTokens('',value),error=>error instanceof Error&&!error.message.includes('private-token'));
 assert.throws(()=>configuredBotTokens('',JSON.stringify(Array.from({length:21},(_,i)=>`token-${i}`))),/20/);
});

test('each music client logs in with its own injected bot token',async()=>{
 const before=process.env.LAVALINK_PASSWORD;process.env.LAVALINK_PASSWORD='test-node-password';
 const bots=[new MusicBot('primary-test-token'),new MusicBot('secondary-test-token')],logins:string[]=[];
 try{
  for(const bot of bots){
   bot.client.login=async token=>{logins.push(token!);return token!};
   bot.client.isReady=(()=>true) as typeof bot.client.isReady;
   bot.nodes.getIdealNode=(()=>({})) as any;
  }
  await Promise.all(bots.map(bot=>bot.start()));assert.deepEqual(logins,['primary-test-token','secondary-test-token']);
 }finally{
  for(const bot of bots){clearInterval(bot.watchdog);await bot.client.destroy();}
  if(before===undefined)delete process.env.LAVALINK_PASSWORD;else process.env.LAVALINK_PASSWORD=before;
 }
});

test('simultaneous channels reserve different bots; duplicate room joins reuse one reservation',async()=>{
 const one=fakeBot('one'),two=fakeBot('two'),pool=new BotPool([one.bot,two.bot]);
 const [a,b,duplicate]=await Promise.all([pool.acquire('guild','first','a'),pool.acquire('guild','second','b'),pool.acquire('guild','first','c')]);
 assert.equal(a.lease.bot,one.bot);assert.equal(b.lease.bot,two.bot);assert.equal(duplicate.lease,a.lease);
 await assert.rejects(pool.acquire('guild','third','c'),/All music bots are busy/);
 assert.deepEqual(one.calls,[]);assert.deepEqual(two.calls,[]);
});

test('one bot can serve separate servers without giving up its first server reservation',async()=>{
 const {bot}=fakeBot('one'),pool=new BotPool([bot]);
 assert.equal((await pool.acquire('guild-1','voice','a')).lease.bot,bot);
 assert.equal((await pool.acquire('guild-2','voice','b')).lease.bot,bot);
 await pool.release('guild-2','voice');assert.equal(pool.forRoom('guild-1','voice'),bot);
});

test('offline, inaccessible and externally occupied bots cannot block a healthy spare or be stolen',async()=>{
 const one=fakeBot('one'),two=fakeBot('two'),three=fakeBot('three');one.fake.unavailable=true;two.fake.nodes.connections.set('guild',{channelId:'outside-room'});
 const pool=new BotPool([one.bot,two.bot,three.bot]);
 assert.equal((await pool.acquire('guild','voice','a')).lease.bot,three.bot);
 assert.equal(two.fake.nodes.connections.get('guild')?.channelId,'outside-room');
 const unavailable=new BotPool([one.bot]);await assert.rejects(unavailable.acquire('guild','voice','a'),error=>error instanceof Error&&/No available music bot/.test(error.message)&&!error.message.includes('private-token'));
});

test('voice membership is required before claiming an available bot',async()=>{
 const {bot}=fakeBot('one'),pool=new BotPool([bot]);
 await assert.rejects(pool.acquire('guild','voice','outsider'),/Join this voice channel/);
 assert.equal(pool.forRoom('guild','voice'),undefined);
 assert.equal((await pool.acquire('guild','other','a')).lease.bot,bot);
});

test('a connected spare is assigned without waiting for an earlier bot to finish reconnecting',async()=>{
 const slow=fakeBot('slow'),ready=fakeBot('ready');slow.fake.ready=()=>false;
 slow.fake.membership=async()=>{throw Error('A reconnecting bot must not delay a connected spare')};
 const pool=new BotPool([slow.bot,ready.bot]);assert.equal((await pool.acquire('guild','voice','a')).lease.bot,ready.bot);
});

test('a reservation remains exclusive through a pending join and voice leave',async()=>{
 const {bot,fake}=fakeBot('one'),pool=new BotPool([bot]),join=deferred(),leave=deferred();
 const {lease}=await pool.acquire('guild','first','a');fake.joining.set('guild',{promise:join.promise});
 fake.leave=async()=>leave.promise;
 const releasing=pool.release('guild','first',lease);let acquired=false;
 const next=pool.acquire('guild','second','b').then(result=>{acquired=true;return result});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(acquired,false);assert.equal(pool.forRoom('guild','first'),bot);
 join.resolve();await new Promise(resolve=>setImmediate(resolve));assert.equal(acquired,false);
 leave.resolve();await releasing;assert.equal((await next).lease.bot,bot);assert.equal(pool.forRoom('guild','first'),undefined);
});

test('a failed leave does not return a possibly connected bot to another room',async()=>{
 const {bot,fake}=fakeBot('one'),pool=new BotPool([bot]);await pool.acquire('guild','first','a');
 fake.leave=async()=>{throw Error('Node unavailable')};
 await assert.rejects(pool.release('guild','first'),/Node unavailable/);
 await assert.rejects(pool.acquire('guild','second','b'),/busy/);assert.equal(pool.forRoom('guild','first'),bot);
});

test('a late release cannot disconnect a new reservation of the same bot and channel',async()=>{
 const {bot,calls}=fakeBot('one'),pool=new BotPool([bot]);const old=(await pool.acquire('guild','voice','a')).lease;
 await pool.release('guild','voice',old);const current=(await pool.acquire('guild','voice','a')).lease;
 await pool.release('guild','voice',old);assert.equal(pool.leaseFor('guild','voice'),current);assert.equal(calls.length,1);
});

test('startup tolerates one unavailable bot and shutdown closes every client',async()=>{
 const one=fakeBot('one'),two=fakeBot('two');one.fake.unavailable=true;const pool=new BotPool([one.bot,two.bot]);
 assert.deepEqual(await pool.start(),{ready:1,total:2});
 one.fake.membership=async()=>{throw Error('Failed startup bot must not delay a healthy spare')};
 assert.equal((await pool.acquire('guild','voice','a')).lease.bot,two.bot);
 await pool.stop();
 assert.equal(one.calls.at(-1),'shutdown');assert.equal(two.calls.at(-1),'shutdown');await assert.rejects(pool.acquire('guild','voice','a'),/shutting down/);
});

test('two live rooms in one server keep their queues, controls and completion events isolated',async()=>{
 const one=fakeBot('one'),two=fakeBot('two'),service=roomService([one.bot,two.bot]),a=client('a','first'),b=client('b','second');
 await Promise.all([service.connect(a),service.connect(b)]);
 await service.action(a,{type:'playTrack',trackId:'one'});await service.action(b,{type:'playTrack',trackId:'two'});
 await service.action(a,{type:'add',trackId:'two'});await service.action(b,{type:'add',trackId:'one'});
 await service.action(b,{type:'volume',volume:23});await service.action(b,{type:'play'});
 assert.ok(two.calls.includes('volume:guild:23'));assert.ok(two.calls.includes('pause:guild:true'));assert.ok(!one.calls.some(c=>c.startsWith('pause:')||c.startsWith('volume:')));
 const first=service.get(a.ludicord),second=service.get(b.ludicord);
 assert.equal(first.state.bot?.name,'one');assert.equal(second.state.bot?.name,'two');
 const ended=one.fake.playback.get('guild')!;ended.phase='ended';one.bot.onEnd('guild',ended);await first.pending;
 assert.equal(first.state.current?.id,'two');assert.equal(first.state.queue.length,0);
 assert.equal(second.state.current?.id,'two');assert.equal(second.state.queue[0].track.id,'one');assert.equal(second.state.playing,false);
 one.bot.onPlayerUpdate('guild',32000);assert.equal(first.state.position,32000);assert.equal(second.state.position,0);
 one.bot.onFailure('guild','First node interrupted');assert.equal(first.state.playbackStatus,'error');assert.equal(second.state.playbackStatus,'paused');
});

test('a full pool can be retried after a room empties without moving the other room bot',async()=>{
 const one=fakeBot('one'),two=fakeBot('two'),service=roomService([one.bot,two.bot]),a=client('a','first'),b=client('b','second'),c=client('c','third');
 await service.connect(a);await service.connect(b);await service.connect(c);
 assert.match(service.get(c.ludicord).state.backend,/busy/);
 one.guilds.set('guild',{channels:{cache:new Map([['first',{isVoiceBased:()=>true,members:[]}]])}});
 await service.serial(service.get(a.ludicord),()=>service.refresh(service.get(a.ludicord)));
 await service.connect(c);
 assert.equal(service.get(c.ludicord).state.bot?.name,'one');assert.equal(service.get(b.ludicord).state.bot?.name,'two');
 assert.ok(!two.calls.some(c=>c.startsWith('leave:')));
});

test('failed initial joins release their reservation, and abandoned idle rooms release on cleanup',async()=>{
 const first=fakeBot('one');first.fake.player=async()=>{throw Error('Voice join failed')};
 const service=roomService([first.bot]),a=client('a','first');await service.connect(a);
 await new Promise(resolve=>setImmediate(resolve));await service.get(a.ludicord).pending;
 assert.equal(service.pool?.forRoom('guild','first'),undefined);assert.equal(service.get(a.ludicord).state.bot,null);
 const second=fakeBot('two'),idle=roomService([second.bot]),b=client('b','second');await idle.connect(b);idle.disconnect(b);
 const room=idle.get(b.ludicord);room.touched=Date.now()-301000;idle.tick();await room.pending;
 assert.equal(idle.pool?.forRoom('guild','second'),undefined);assert.equal(idle.rooms.has(room.key),false);assert.ok(second.calls.includes('leave:guild'));
});

test('diagnostics redact additional bot tokens as well as the main bot',()=>{
 const before=process.env.LAVATIFY_EXTRA_BOT_TOKENS;process.env.LAVATIFY_EXTRA_BOT_TOKENS='["secondary-private-token"]';
 try{assert.equal(safeDiagnostic('Failed secondary-private-token'),'Failed [redacted]')}finally{if(before===undefined)delete process.env.LAVATIFY_EXTRA_BOT_TOKENS;else process.env.LAVATIFY_EXTRA_BOT_TOKENS=before}
});
