import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {RoomService} from '../server/rooms';
import {UserStore} from '../server/users';
import {lookupTrack} from '../server/catalogue';
import {RecordingUnavailableError,safeDiagnostic} from '../lib/playback';
import {voiceConnected} from '../server/bot';
import type {LudicordWebSocketClient} from 'ludicord/ws/server';

// Stop the Activity first: this test owns its bot connection. Preferences and
// collections use an isolated temporary account file, never production data.
const service=new RoomService(new UserStore(join(tmpdir(),'lavatify-tests',crypto.randomUUID(),'users.json')));
service.live=true;
const bot=service.engine();
try{
 await bot.start();
 const userId=process.env.LAVATIFY_TEST_USER_ID;
 if(!userId)throw Error('Set LAVATIFY_TEST_USER_ID to the requesting account.');
 const guild=bot.client.guilds.cache.find(g=>!!g.voiceStates.cache.get(userId)?.channelId);
 const channel=guild?.voiceStates.cache.get(userId)?.channelId;
 if(!guild||!channel){console.log('VOICE_TEST_SKIPPED: requesting account is not in an accessible voice channel.');}
 else{
  const tracks=(await Promise.all(['sp-5yvVYFDUpbnjcnRBgjwTzM','sp-40iJIUlhi6renaREYGeIDS'].map(lookupTrack))).filter(t=>!!t);
  assert.equal(tracks.length,2,'Test songs unavailable in the catalogue');
  await Promise.all(tracks.map(t=>bot.resolve(t)));
  // A controlled missing entry exercises the error path without depending on
  // whether an arbitrary commercial song happens to be available today.
  const missing={...tracks[0],id:'test-unavailable',title:'Simulated unavailable queue entry'};
  const resolve=bot.resolve.bind(bot);
  let resolutions=0;
  bot.resolve=async track=>{resolutions++;if(track.id===missing.id)throw new RecordingUnavailableError('Simulated unavailable recording');return resolve(track)};
  service.remember([...tracks,missing]);
  await service.accounts.config(userId,{volume:35,shuffle:false,repeat:false});
  const client={id:crypto.randomUUID(),ludicord:{kind:'development',authenticated:true,applicationId:process.env.LUDICORD_DISCORD_CLIENT_ID!,guildId:guild.id,channelId:channel,user:{id:userId,displayName:'Playback check',username:'playback-check',avatar:null},scopes:['identify'],issuedAt:Date.now(),expiresAt:Date.now()+180000},emit:()=>{}} as unknown as LudicordWebSocketClient;
  await service.connect(client);
  const room=service.get(client.ludicord);
  await service.action(client,{type:'playTrack',trackId:tracks[0].id});
  await new Promise(resolve=>setTimeout(resolve,5500));
  const original=bot.playback.get(guild.id)!;
  assert.ok(original.position>2000,'First song is not supplying audio');
  await assert.rejects(service.action(client,{type:'playTrack',trackId:missing.id}),/Simulated unavailable/);
  assert.equal(room.state.current?.id,tracks[0].id);assert.equal(room.state.playing,true);
  const before=resolutions;
  await service.action(client,{type:'play'});
  assert.equal((await bot.nodes.players.get(guild.id)!.node.rest.getPlayer(guild.id))?.paused,true);
  await service.action(client,{type:'play'});
  assert.equal((await bot.nodes.players.get(guild.id)!.node.rest.getPlayer(guild.id))?.paused,false);
  await service.action(client,{type:'seek',position:12000});
  await service.action(client,{type:'volume',volume:40});
  await service.action(client,{type:'shuffle'});await service.action(client,{type:'shuffle'});
  await service.action(client,{type:'repeat'});await service.action(client,{type:'repeat'});
  assert.equal(resolutions,before,'Transport controls searched for another recording');
  assert.equal(bot.playback.get(guild.id),original);
  console.log('VOICE_CONTROLS_PASS: rejected selection preserved audio; pause/resume, seek, volume, shuffle and repeat did not reload it.');
  await service.action(client,{type:'add',trackId:missing.id});await service.action(client,{type:'add',trackId:tracks[1].id});
  await service.action(client,{type:'next'});
  assert.equal(room.state.current?.id,tracks[1].id);assert.equal(room.state.queue.length,0);assert.equal(room.state.playing,true);
  await new Promise(resolve=>setTimeout(resolve,5500));
  const active=bot.playback.get(guild.id)!;
  const state=await bot.nodes.players.get(guild.id)!.node.rest.getPlayer(guild.id);
  assert.ok(voiceConnected(state)&&!state?.paused&&active.position>2000);
  console.log(`VOICE_CONTROLS_PASS: Next skipped the simulated unavailable entry and ${room.state.current!.title} is advancing in Discord voice.`);
 }
}catch(error){console.error(safeDiagnostic(error instanceof Error?error.message:'Control test failed'));process.exitCode=1;}
finally{await service.engines().stop();process.exit(process.exitCode||0);}
