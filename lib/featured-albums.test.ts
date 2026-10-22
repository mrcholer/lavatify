import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {featuredAlbum,isFeaturedAlbum} from '../server/featured-albums';
import {musicDetail,searchMusic} from '../server/catalogue';
import {RoomService} from '../server/rooms';
import {UserStore} from '../server/users';
import type {LudicordWebSocketClient} from 'ludicord/ws/server';

const identities=['49s7rg9ucbGIgaLBUUYJPS','37VcLqNqI2fPvxC553WP2Z'];
const names=['Lofi Girl - Back to school','Lofi Girl x Secret Lair: beats to cast to'];
const trackIds=['A'.repeat(22),'B'.repeat(22),'C'.repeat(22)];
function publicAlbum(index:number){return {type:'album',uri:`spotify:album:${identities[index]}`,name:names[index],subtitle:index?'Lofi Girl':'Various Artists',trackCount:3,visualIdentity:{image:[{url:'https://i.scdn.co/image/test-lofi'}]},trackList:trackIds.map((id,i)=>({entityType:'track',uri:`spotify:track:${id}`,title:['Brioche','deep sea','summer’s over'][i],subtitle:['Lazlow, Oaty.','lost & proud, Wun Two','farewell, tenpō, Lofi Girl'][i],duration:117000+i*1000,audioPreview:{url:'preview-private'}}))}}

test('featured albums survive provider outages and retain full credits, ordered songs and covers without Spotify credentials',async()=>{
 const fetch=mock.method(globalThis,'fetch',async(input:Parameters<typeof globalThis.fetch>[0])=>{
  const url=new URL(String(input)),index=identities.findIndex(id=>url.pathname===`/embed/album/${id}`);
  if(url.hostname==='open.spotify.com'&&index>=0)return new Response(`<script id="__NEXT_DATA__">${JSON.stringify({props:{pageProps:{state:{data:{entity:publicAlbum(index)}}}}})}</script>`);
  return new Response('',{status:503});
 });
 try{
  const browse=await searchMusic(''),result=await searchMusic('lofigirl');
  assert.equal(browse.featuredAlbums?.length,2);assert.equal(result.featuredAlbums?.length,2);assert.ok(result.sources?.includes('spotify'));
  assert.equal(result.unavailable?.includes('albums'),false);
  const detail=await musicDetail('album','featured:lofi-back-to-school');
  assert.equal(detail.album?.trackCount,3);assert.deepEqual(detail.tracks.map(t=>t.id),trackIds.map(id=>'sp-'+id));
  assert.equal(detail.tracks[0].artist,'Lazlow, Oaty.');assert.ok(detail.tracks.every(t=>t.artwork===detail.album?.artwork));
  assert.equal(JSON.stringify(detail).includes('preview-private'),false);
  assert.equal(isFeaturedAlbum('featured:any-url'),false);await assert.rejects(featuredAlbum('featured:any-url'),/available featured/);
  await assert.rejects(musicDetail('artist','featured:lofi-back-to-school'),/album/);
  const service=new RoomService(new UserStore(join(tmpdir(),'lavatify-tests',crypto.randomUUID(),'users.json')));
  const client=(user:string)=>({id:user,ludicord:{kind:'development',authenticated:true,user:{id:user,displayName:user,username:user,avatar:null},applicationId:'app',guildId:'guild',channelId:'room',scopes:['identify'],issuedAt:Date.now(),expiresAt:Date.now()+60000},emit:()=>{}} as unknown as LudicordWebSocketClient);
  const dj=client('dj'),listener=client('listener');await service.connect(dj);await service.connect(listener);
  await service.action(listener,{type:'saveFeatured',albumId:'featured:lofi-back-to-school'});
  const library=await service.accounts.get('listener');assert.equal(library.albums.length,1);assert.equal(library.albums[0].tracks.length,3);assert.equal((await service.accounts.get('dj')).albums.length,0);
  await service.action(listener,{type:'saveFeatured',albumId:'featured:lofi-back-to-school'});assert.equal((await service.accounts.get('listener')).albums.length,1);
  await assert.rejects(service.action(listener,{type:'playAlbum',albumId:'featured:lofi-back-to-school'}),/DJ/);
  await service.action(dj,{type:'playAlbum',albumId:'featured:lofi-back-to-school'});assert.equal(service.get(dj.ludicord).state.current?.id,'sp-'+trackIds[0]);assert.deepEqual(service.get(dj.ludicord).state.queue.map(q=>q.track.id),trackIds.slice(1).map(id=>'sp-'+id));
  await assert.rejects(service.action(listener,{type:'saveFeatured',albumId:'https://private.test'}),/available featured/);
 }finally{fetch.mock.restore()}
});

test('exact artist names precede fuzzy matches from another provider',async()=>{
 const fetch=mock.method(globalThis,'fetch',async(input:Parameters<typeof globalThis.fetch>[0])=>{
  const url=new URL(String(input));
  if(url.hostname==='itunes.apple.com')return Response.json({results:url.searchParams.get('entity')==='musicArtist'?[{wrapperType:'artist',artistType:'Artist',artistId:987651,artistName:'Precise Name'}]:[]});
  return Response.json({data:url.pathname==='/search/artist'?[{id:987650,name:'Precise Name Tribute'}]:[]});
 });
 try{const result=await searchMusic('Precise Name');assert.equal(result.artists[0].name,'Precise Name');assert.equal(result.artists[1].name,'Precise Name Tribute');}finally{fetch.mock.restore()}
});
