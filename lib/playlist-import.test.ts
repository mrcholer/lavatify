import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {importAlbum} from '../server/album-import';
import {lookupTrack} from '../server/catalogue';
import {UserStore,library} from '../server/users';
const id=(letter:string)=>letter.repeat(22);
const song=(letter:string)=>({entityType:'track',uri:`spotify:track:${id(letter)}`,title:`Song ${letter}`,subtitle:'Singer,\u00a0Partner',duration:180000,audioPreview:{url:'do-not-play-preview'}});
const html=(entity:unknown)=>new Response(`<script id="__NEXT_DATA__">${JSON.stringify({props:{pageProps:{state:{data:{entity}}}}})}</script>`);

test('playlist snapshot preserves duplicates and order, normalizes credits and never substitutes playlist art for song covers',async()=>{
 const fetch=mock.method(globalThis,'fetch',async(input:Parameters<typeof globalThis.fetch>[0])=>{assert.equal(String(input),`https://open.spotify.com/embed/playlist/${id('P')}`);return html({type:'playlist',uri:`spotify:playlist:${id('P')}`,name:'My playlist',subtitle:'Owner',visualIdentity:{image:[{url:'https://i.scdn.co/image/playlist-cover'}]},trackList:[song('A'),song('B'),song('A')]})});
 try{
  const p=await importAlbum(`https://open.spotify.com/playlist/${id('P')}?si=test`);assert.equal(p.id,`spotify:playlist:${id('P')}`);assert.equal(p.kind,'playlist');assert.deepEqual(p.tracks.map(t=>t.id),[`sp-${id('A')}`,`sp-${id('B')}`,`sp-${id('A')}`]);assert.deepEqual(p.tracks[0].performers,['Singer, Partner','Singer','Partner']);assert.equal(p.tracks[0].artwork,undefined);assert.equal(p.tracks[0].album,undefined);assert.equal(p.completeness,'public-snapshot');assert.match(p.notice!,/may expose only part/);assert.ok(!JSON.stringify(p).includes('do-not-play-preview'));
  const s=new UserStore(join(await mkdtemp(join(tmpdir(),'lavatify-playlists-')),'users.json'));await s.saveAlbum('100',p);const restored=await new UserStore(s.filename).get('100');assert.equal(restored.albums[0].kind,'playlist');assert.equal(restored.albums[0].notice,p.notice);assert.equal(restored.albums[0].tracks.length,3);assert.equal(library(restored).albums[0].trackCount,3);assert.equal((await s.get('200')).albums.length,0);
 }finally{fetch.mock.restore()}
});

test('public playlist import skips podcast episodes explicitly and rejects unreadable tracks or mismatched identity',async()=>{
 const fetch=mock.method(globalThis,'fetch',async(input:Parameters<typeof globalThis.fetch>[0])=>{
  const key=new URL(String(input)).pathname.split('/').at(-1)!;
  return html({type:'playlist',uri:`spotify:playlist:${key===id('U')?id('X'):key}`,name:'List',subtitle:'Owner',trackList:key===id('R')?[song('A'),{entityType:'episode',uri:'spotify:episode:podcast'}]:[{...song('A'),duration:0}]});
 });
 try{const p=await importAlbum(`https://open.spotify.com/playlist/${id('R')}`);assert.equal(p.tracks.length,1);assert.match(p.notice!,/1 podcast episodes were skipped/);await assert.rejects(importAlbum(`https://open.spotify.com/playlist/${id('S')}`),/unreadable music/);await assert.rejects(importAlbum(`https://open.spotify.com/playlist/${id('U')}`),/readable playlist/);}finally{fetch.mock.restore()}
});

test('public Spotify track lookup recovers artwork and full duration without credentials or preview URLs',async()=>{
 const fetch=mock.method(globalThis,'fetch',async(input:Parameters<typeof globalThis.fetch>[0])=>{assert.equal(String(input),`https://open.spotify.com/embed/track/${id('T')}`);return html({type:'track',uri:`spotify:track:${id('T')}`,name:'A song',duration:220000,artists:[{name:'Singer'},{name:'Partner'}],visualIdentity:{image:[{url:'https://i.scdn.co/image/album-cover'}]},audioPreview:{url:'do-not-play-preview'}})});
 try{const t=await lookupTrack(`sp-${id('T')}`);assert.equal(t.duration,220000);assert.equal(t.artist,'Singer, Partner');assert.ok(t.artwork?.startsWith('/api/artwork?key='));assert.ok(!JSON.stringify(t).includes('do-not-play-preview'));}finally{fetch.mock.restore()}
});

test('Spotify HTTP-200 not-found embeds explain access and do not cache failed imports',async()=>{
 let missing=true;
 const fetch=mock.method(globalThis,'fetch',async()=>missing
  ? new Response(`<script id="__NEXT_DATA__">${JSON.stringify({props:{pageProps:{status:404,title:'Page not found'}}})}</script>`)
  : html({type:'playlist',uri:`spotify:playlist:${id('N')}`,name:'Now public',subtitle:'Owner',trackList:[song('A')]}));
 try{
  await assert.rejects(importAlbum(`https://open.spotify.com/playlist/${id('N')}`),error=>{
   assert.match((error as Error).message,/could not find a publicly readable playlist/);
   assert.match((error as Error).message,/new public playlist/);return true;
  });
  missing=false;const collection=await importAlbum(`https://open.spotify.com/playlist/${id('N')}`);
  assert.equal(collection.tracks.length,1);assert.equal(collection.title,'Now public');assert.equal(fetch.mock.callCount(),2);
 }finally{fetch.mock.restore()}
});

test('Spotify missing and access-restricted links get actionable import errors',async()=>{
 let status=404;
 const fetch=mock.method(globalThis,'fetch',async()=>new Response('',{status}));
 try{
  await assert.rejects(importAlbum(`https://open.spotify.com/playlist/${id('V')}`),/publicly readable playlist/);
  status=403;await assert.rejects(importAlbum(`https://open.spotify.com/playlist/${id('W')}`),/requires access.*public copy/);
 }finally{fetch.mock.restore()}
});
