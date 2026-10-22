import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
import {fullAlbum,lookupTrack,musicDetail,searchMusic} from '../server/catalogue';
const appleSong=(n:number,artistId=70001)=>({wrapperType:'track',kind:'song',trackId:71000+n,trackName:`Song ${n}`,artistId,artistName:'Global Artist',collectionId:72001,collectionName:'Global Album',trackTimeMillis:200000,discNumber:1,trackNumber:n,previewUrl:'https://audio.invalid/preview.mp3'});
const appleArtist={wrapperType:'artist',artistType:'Artist',artistId:70001,artistName:'Global Artist',artistLinkUrl:'https://music.apple.com/jp/artist/70001'};
const appleAlbum={wrapperType:'collection',collectionType:'Album',collectionId:72001,collectionName:'Global Album',artistId:70001,artistName:'Global Artist',trackCount:2,releaseDate:'2026-01-01',collectionViewUrl:'https://music.apple.com/jp/album/72001'};

test('federated Unicode search keeps Apple music when Deezer fails, paginates cached results and excludes podcasts',async()=>{
 const urls:URL[]=[];
 const fetch=mock.method(globalThis,'fetch',async(input:Parameters<typeof globalThis.fetch>[0])=>{
  const url=new URL(String(input));urls.push(url);
  if(url.hostname==='api.deezer.com')return new Response('',{status:503});
  assert.equal(url.hostname,'itunes.apple.com');assert.equal(url.searchParams.get('term'),'宇多田ヒカル عمرو دياب');assert.equal(url.searchParams.get('country'),'JP');assert.equal(url.searchParams.get('media'),'music');
  const entity=url.searchParams.get('entity');
  return Response.json({resultCount:23,results:entity==='song'?[...Array.from({length:22},(_,i)=>appleSong(i+1)),{...appleSong(100),kind:'podcast'}]:entity==='musicArtist'?Array.from({length:22},(_,i)=>({...appleArtist,artistId:70001+i})):Array.from({length:22},(_,i)=>({...appleAlbum,collectionId:72001+i}))});
 });
 try{
  const first=await searchMusic('宇多田ヒカル عمرو دياب',{country:'JP'});
  assert.deepEqual(first.unavailableSources,['deezer']);assert.equal(first.tracks.length,10);assert.equal(first.nextTracksOffset,10);assert.equal(first.nextArtistsOffset,10);assert.equal(first.nextAlbumsOffset,10);assert.equal(first.artists[0].id,'apple:JP:70001');assert.equal(first.spotifyConfigured,false);
  const second=await searchMusic('宇多田ヒカル عمرو دياب',{provider:'apple',country:'JP',tracksOffset:10,artistsOffset:10,albumsOffset:10});
  assert.equal(second.tracks[0].id,'apple-JP-71011');assert.equal(second.artists[0].id,'apple:JP:70011');assert.equal(second.albums[0].id,'apple:JP:72011');assert.equal(second.nextTracksOffset,20);
  const last=await searchMusic('宇多田ヒカル عمرو دياب',{provider:'apple',country:'JP',tracksOffset:20});assert.equal(last.tracks.length,2);assert.equal(last.nextTracksOffset,undefined);
  assert.equal(urls.filter(u=>u.hostname==='itunes.apple.com').length,3);assert.ok(!JSON.stringify(first).includes('preview.mp3'));
 }finally{fetch.mock.restore()}
});

test('Apple artist filters require catalogue ownership even when another artist has the same name',async()=>{
 const fetch=mock.method(globalThis,'fetch',async(input:Parameters<typeof globalThis.fetch>[0])=>{
  const url=new URL(String(input));const entity=url.searchParams.get('entity');
  if(url.pathname==='/lookup')return Response.json({results:[appleArtist]});
  return Response.json({results:entity==='song'?[{...appleSong(1),trackName:'Alone'},{...appleSong(2,70002),trackName:'Alone'}]:[appleAlbum,{...appleAlbum,collectionId:72002,artistId:70002}]});
 });
 try{const detail=await musicDetail('artist','apple:JP:70001',{filter:'Alone'});assert.equal(detail.artist?.id,'apple:JP:70001');assert.deepEqual(detail.tracks.map(t=>t.id),['apple-JP-71001']);assert.equal(detail.albums.length,0);}finally{fetch.mock.restore()}
});

test('Apple albums and song lookups preserve their region, complete disc order and ignore preview URLs',async()=>{
 const fetch=mock.method(globalThis,'fetch',async(input:Parameters<typeof globalThis.fetch>[0])=>{
  const url=new URL(String(input));assert.equal(url.searchParams.get('country'),'FR');
  return Response.json({results:url.searchParams.get('id')==='72001'?[appleAlbum,appleSong(2),appleSong(1)]:[appleSong(1)]});
 });
 try{const album=await fullAlbum('apple:FR:72001');assert.deepEqual(album.tracks.map(t=>t.id),['apple-FR-71001','apple-FR-71002']);const song=await lookupTrack('apple-FR-71001');assert.equal(song.artistId,'apple:FR:70001');assert.ok(!JSON.stringify(album).includes('preview.mp3'));}finally{fetch.mock.restore()}
});

test('disabled Spotify and invalid provider identities make no outbound requests',async()=>{
 const fetch=mock.method(globalThis,'fetch',async()=>{throw new Error('Must not fetch')});
 try{
  await assert.rejects(searchMusic('test',{provider:'spotify'}),/not configured/);
  for(const id of ['apple:US:../../secrets','spotify:US:bad','https://localhost/1'])await assert.rejects(musicDetail('artist',id),/Invalid catalogue entry/);
  await assert.rejects(searchMusic('test',{country:'US&url=evil'}),/region/);await assert.rejects(searchMusic('test',{provider:'evil' as 'apple'}),/provider/);
  assert.equal(fetch.mock.callCount(),0);
 }finally{fetch.mock.restore()}
});

test('official Spotify search coalesces server authorization, supports all performer credits and respects ten-result pagination',async()=>{
 const before=[process.env.SPOTIFY_CLIENT_ID,process.env.SPOTIFY_CLIENT_SECRET];process.env.SPOTIFY_CLIENT_ID='test-client';process.env.SPOTIFY_CLIENT_SECRET='test-secret';
 const ids={artist:'A'.repeat(22),partner:'B'.repeat(22),track:'C'.repeat(22),album:'D'.repeat(22)};let tokens=0;
 const fetch=mock.method(globalThis,'fetch',async(input:Parameters<typeof globalThis.fetch>[0],init?:RequestInit)=>{
  const url=new URL(String(input));
  if(url.hostname==='accounts.spotify.com'){tokens++;assert.equal(init?.method,'POST');return Response.json({access_token:'server-only-test-token',expires_in:3600})}
  assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer server-only-test-token');assert.equal(url.searchParams.get('limit'),'10');assert.equal(url.searchParams.get('market'),'KR');
  const type=url.searchParams.get('type');
  const item=type==='artist'?{id:ids.artist,type,name:'Global Artist'}:type==='album'?{id:ids.album,type,name:'Album',artists:[{id:ids.artist,name:'Global Artist'}]}:{id:ids.track,type,name:'Song (with Partner)',duration_ms:180000,artists:[{id:ids.artist,name:'Global Artist'},{id:ids.partner,name:'Partner'}],album:{id:ids.album,name:'Album'},preview_url:'https://audio.invalid/preview'};
  return Response.json({[`${type}s`]:{items:[item],next:'https://api.spotify.com/v1/search?offset=1'}});
 });
 try{const result=await searchMusic('spotify auth regression',{provider:'spotify',country:'KR'});assert.equal(tokens,1);assert.equal(result.tracks[0].id,`sp-KR-${ids.track}`);assert.equal(result.artists[0].id,`spotify:KR:${ids.artist}`);assert.deepEqual(result.tracks[0].performers,['Global Artist','Partner']);assert.equal(result.nextTracksOffset,1);assert.ok(!JSON.stringify(result).includes('server-only-test-token'));assert.ok(!JSON.stringify(result).includes('preview'));}
 finally{fetch.mock.restore();for(const [i,key] of ['SPOTIFY_CLIENT_ID','SPOTIFY_CLIENT_SECRET'].entries()){if(before[i]===undefined)delete process.env[key];else process.env[key]=before[i]}delete (globalThis as any).lavatifySpotifyToken}
});

test('Spotify artist identity retains collaborations and a regional full album reads every page',async()=>{
 const before=[process.env.SPOTIFY_CLIENT_ID,process.env.SPOTIFY_CLIENT_SECRET];process.env.SPOTIFY_CLIENT_ID='test-client';process.env.SPOTIFY_CLIENT_SECRET='test-secret';
 const artistId='E'.repeat(22),otherId='F'.repeat(22),albumId='G'.repeat(22);const paths:URL[]=[];
 const song=(n:number,owner=artistId)=>({id:String(n).padStart(22,'0'),name:`Song ${n}`,type:'track',duration_ms:180000,artists:[{id:otherId,name:'Partner'},{id:owner,name:'Global Artist'}]});
 const fetch=mock.method(globalThis,'fetch',async(input:Parameters<typeof globalThis.fetch>[0])=>{
  const url=new URL(String(input));paths.push(url);
  if(url.hostname==='accounts.spotify.com')return Response.json({access_token:'private-test-token',expires_in:3600});
  if(url.pathname===`/v1/artists/${artistId}`)return Response.json({id:artistId,name:'Global Artist'});
  if(url.pathname==='/v1/search')return Response.json({tracks:{items:[song(1),song(2,otherId)]}});
  if(url.pathname===`/v1/artists/${artistId}/albums`)return Response.json({items:[{id:albumId,name:'Regional Album',artists:[{id:artistId,name:'Global Artist'}]}]});
  if(url.pathname.startsWith('/v1/tracks/')){assert.equal(url.searchParams.get('market'),'US');return Response.json(song(1))}
  assert.equal(url.searchParams.get('market'),'JP');
  if(url.pathname===`/v1/albums/${albumId}`)return Response.json({id:albumId,name:'Regional Album',total_tracks:2,artists:[{id:artistId,name:'Global Artist'}]});
  if(url.pathname===`/v1/albums/${albumId}/tracks`)return Response.json(url.searchParams.get('offset')==='0'?{items:[song(1)],next:'https://api.spotify.com/v1/albums/unused/tracks?offset=1'}:{items:[song(2)]});
  return Response.json(song(1));
 });
 try{
  const artist=await musicDetail('artist',`spotify:JP:${artistId}`);assert.deepEqual(artist.tracks.map(t=>t.title),['Song 1']);assert.deepEqual(artist.tracks[0].performers,['Partner','Global Artist']);assert.equal(artist.albums[0].id,`spotify:JP:${albumId}`);
  const album=await fullAlbum(`spotify:JP:${albumId}`);assert.deepEqual(album.tracks.map(t=>t.title),['Song 1','Song 2']);assert.ok(album.tracks.every(t=>t.albumId===`spotify:JP:${albumId}`));assert.ok(paths.some(u=>u.searchParams.get('offset')==='1'));
  const original=`sp-${'1'.padStart(22,'0')}`;assert.equal((await lookupTrack(original)).id,original);
 }finally{fetch.mock.restore();for(const [i,key] of ['SPOTIFY_CLIENT_ID','SPOTIFY_CLIENT_SECRET'].entries()){if(before[i]===undefined)delete process.env[key];else process.env[key]=before[i]}delete (globalThis as any).lavatifySpotifyToken}
});
