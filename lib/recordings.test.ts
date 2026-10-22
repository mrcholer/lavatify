import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordingScore, isPreviewRecording } from './recordings';
import { MusicBot, voiceConnected } from '../server/bot';
import { EventEmitter } from 'node:events';
import type { LavalinkPlayer, Player } from 'shoukaku';
import type { Guild } from 'discord.js';
const song = { id: 'song', title: 'One More Time', artist: 'Daft Punk', duration: 320000, color: '#333' };
const recording = { title: 'One More Time (Official Audio)', author: 'Daft Punk - Topic', length: 321000, isStream: false };
test('full music recording matches artist, title and duration', () => { assert.ok(recordingScore(song, recording) > .85); });

test('rejects SoundCloud preview identifiers even when metadata reports the full song length',()=>{
 const preview={...recording,identifier:'U:https://api-v2.soundcloud.com/media/soundcloud:tracks:516180894/token/preview/hls'};
 assert.equal(isPreviewRecording(preview),true);assert.equal(recordingScore(song,preview),0);
 assert.ok(recordingScore(song,{...recording,identifier:'516180894',uri:'https://soundcloud.com/artist/song'})>.85);
});
test('rejects arbitrary audio, short previews, streams, covers and unrelated artists', () => {
  for (const change of [{ length: 30000 }, { isStream: true }, { title: 'One More Time karaoke cover' }, { author: 'Amari Monroe' }, { title: 'A podcast episode' }, { length: 650000 }]) assert.equal(recordingScore(song, { ...recording, ...change }), 0);
});
test('requested remix is allowed; unrequested remixes are excluded', () => {
  const remix = { ...recording, title: 'One More Time (Remix)' };
  assert.equal(recordingScore(song, remix), 0);
  assert.ok(recordingScore({ ...song, title: remix.title }, remix) > .85);
});

test('Believer tribute and fan uploads cannot outrank an original with a slightly different duration',()=>{
 const believer={...song,title:'Believer',artist:'Imagine Dragons',duration:204000};
 const original={...recording,title:'Believer',author:'Imagine Dragons',length:205000};
 assert.ok(recordingScore(believer,original)>.85);
 for(const candidate of [
  {...original,title:'Believer - Tribute to Imagine Dragons (Instrumental Version)',author:'2017 Billboard Masters',length:204000},
  {...original,title:'Imagine Dragons - Believer',author:'MY DARKENESS LIFE',length:199280},
  {...original,title:'Imagine Dragons - Believer (Live)',length:205000},
  {...original,title:'Imagine Dragons - Believer (Audio) ft. Lil Wayne',length:221000},
  {...original,author:''},
 ])assert.equal(recordingScore(believer,candidate),0);
 assert.ok(recordingScore(believer,{...original,title:'Imagine Dragons - Believer (Audio)',author:'ImagineDragons'})>.85);
 assert.ok(recordingScore(believer,{...original,author:'ImagineDragonsVEVO'})>.85);
});

test('ISRC rejects a different recording but accepts the same recording from a distributor',()=>{
 const identified={...song,isrc:'GBDUW0000059'};
 assert.equal(recordingScore(identified,{...recording,isrc:'GBDUW0000060'}),0);
 assert.equal(recordingScore(identified,{...recording,author:'Music distributor',isrc:identified.isrc}),1);
});

test('Sunflower accepts official audio and the official-channel video, excluding a fan copy',()=>{
 const sunflower={...song,title:'Sunflower (Spider-Man: Into the Spider-Verse)',artist:'Post Malone',duration:158000};
 const audio={...recording,title:sunflower.title,author:'Post Malone',length:159000};
 assert.ok(recordingScore(sunflower,audio)>.85);
 assert.ok(recordingScore(sunflower,{...audio,title:'Post Malone, Swae Lee - Sunflower (Spider-Man: Into the Spider-Verse)',length:162000})>.85);
 assert.equal(recordingScore(sunflower,{...audio,author:'MPMusic',title:'Post Malone - Sunflower [Spider-Man: Into the Spider-Verse] (Audio)'}),0);
});
test('current Lavalink player state is used for voice connection verification',()=>{
  assert.equal(voiceConnected({state:{connected:true},voice:{}} as unknown as LavalinkPlayer),true);
  assert.equal(voiceConnected({state:{connected:false},voice:{connected:true}} as unknown as LavalinkPlayer),false);
  assert.equal(voiceConnected(undefined),false);
});

test('with and feat credits match Dracula with JENNIE without substituting the solo recording',()=>{
 const requested={...song,title:'Dracula (with JENNIE)',artist:'Tame Impala',duration:209000,performers:['Tame Impala','JENNIE']};
 const original={...recording,title:'Dracula (feat. JENNIE)',author:'Tame Impala',length:210000};
 assert.ok(recordingScore(requested,original)>.85);
 assert.equal(recordingScore(requested,{...original,title:'Dracula',length:206000}),0);
 assert.equal(recordingScore(requested,{...original,title:'Dracula (feat. JENNIE) (Instrumental)'}),0);
 assert.equal(recordingScore(requested,{...original,title:'Dracula (feat. Someone Else)'}),0);
 assert.equal(recordingScore(requested,{...original,author:'Fan Lyrics'}),0);
});

test('a credited collaborator can supply the original recording but another artist cannot',()=>{
 const requested={...song,title:'Alone, Pt. II',artist:'Alan Walker',duration:179000,performers:['Alan Walker','Ava Max']};
 const original={...recording,title:requested.title,author:'Ava Max',length:180000};
 assert.ok(recordingScore(requested,original)>.85);
 assert.equal(recordingScore({...requested,performers:undefined},original),0);
 assert.equal(recordingScore(requested,{...original,author:'Random cover artist'}),0);
});

test('Alone cannot be replaced by another Alan Walker song sharing the same word',()=>{
 const requested={...song,title:'Alone',artist:'Alan Walker',duration:159000};
 const original={...recording,title:'Alan Walker - Alone',author:'Alan Walker',length:164000};
 assert.ok(recordingScore(requested,original)>.85);
 assert.equal(recordingScore(requested,{...original,title:'Better Off (Alone, Pt. III)',length:152000}),0);
 assert.equal(recordingScore(requested,{...original,title:'Alone, Pt. II',length:179000}),0);
});
test('concurrent room opens reuse one voice join and reject another channel',async()=>{
  const bot=new MusicBot();bot.start=async()=>{};bot.client.guilds.cache.set('guild',{shardId:0} as Guild);
  let joins=0;
  bot.nodes.joinVoiceChannel=async()=>{joins++;await new Promise(resolve=>setTimeout(resolve,20));return new EventEmitter() as Player;};
  const first=bot.player('guild','room'),second=bot.player('guild','room');
  await assert.rejects(bot.player('guild','other'),/another voice channel/);
  assert.equal(await first,await second);assert.equal(joins,1);await bot.client.destroy();
});

test('short album intros match their full catalogue duration without accepting long-song previews',()=>{
 const intro={...song,title:'Intro',duration:27000},audio={...recording,title:'Intro (Official Audio)',length:27500};
 assert.ok(recordingScore(intro,audio)>.85);assert.equal(recordingScore(intro,{...audio,length:40000}),0);assert.equal(recordingScore(intro,{...audio,identifier:'https://source.test/preview/hls'}),0);assert.equal(recordingScore(song,{...recording,length:30000}),0);
});
