import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
import {searchMusic,musicDetail,lookupTrack} from '../server/catalogue';
const item=(id:number,title:string,artistId=99901)=>({id,title,type:'track',duration:200,artist:{id:artistId,name:artistId===99901?'Test Artist':'Other Artist'},album:{id:9876,title:'Test Release'}});

test('song results survive a failing artist or album search, with a usable page cursor',async()=>{
 const fetch=mock.method(globalThis,'fetch',async(input:Parameters<typeof globalThis.fetch>[0])=>{
  const url=new URL(String(input));
  if(url.pathname==='/search/artist'||url.pathname==='/search/album')return new Response('',{status:503});
  return Response.json({data:[item(90001,'Partial-result song')],next:'https://api.deezer.com/search?index=1'});
 });
 try{const result=await searchMusic('regression partial catalogue',{provider:'deezer'});assert.equal(result.tracks.length,1);assert.deepEqual(result.unavailable,['artists','albums']);assert.equal(result.nextTracksOffset,1);}finally{fetch.mock.restore();}
});

test('artist queries use catalogue identity, preserve collaborations and expose older releases',async()=>{
 const paths:string[]=[];
 const fetch=mock.method(globalThis,'fetch',async(input:Parameters<typeof globalThis.fetch>[0])=>{
  const url=new URL(String(input));paths.push(url.pathname+url.search);
  if(url.pathname==='/artist/99901')return Response.json({id:99901,name:'Test Artist'});
  if(url.pathname.endsWith('/top'))return Response.json({data:[item(90003,'Shared Song',99902)]});
  if(url.pathname==='/search')return Response.json({data:[item(90002,'Alone'),item(90003,'Shared Song',99902),item(90004,'Alone (cover)',99902)],next:'https://api.deezer.com/search?index=53'});
  return Response.json({data:[{id:80001,title:'Alone',artist:{id:99901,name:'Test Artist'}},{id:80002,title:'Alone',artist:{id:99902,name:'Other Artist'}}],next:'https://api.deezer.com/search/album?index=102'});
 });
 try{
  const result=await musicDetail('artist','99901',{filter:'Alone',tracksOffset:50,albumsOffset:100});
  assert.deepEqual(result.tracks.map(t=>t.id),['dz-90002','dz-90003']);assert.deepEqual(result.albums.map(a=>a.id),['80001']);
  assert.equal(result.nextTracksOffset,53);assert.equal(result.nextAlbumsOffset,102);
  assert.ok(paths.some(p=>p.includes('index=50')));assert.ok(paths.some(p=>p.includes('index=100')));
 }finally{fetch.mock.restore();}
});

test('authoritative track lookups retain performer credits for matching',async()=>{
 const fetch=mock.method(globalThis,'fetch',async()=>Response.json({...item(90005,'Song (with Partner)'),contributors:[{name:'Test Artist',role:'Main'},{name:'Partner',role:'Featured'},{name:'Producer',role:'Composer'}]}));
 try{const track=await lookupTrack('dz-90005');assert.deepEqual(track.performers,['Test Artist','Partner']);}finally{fetch.mock.restore();}
});

test('invalid pagination or filter values cannot create arbitrary catalogue requests',async()=>{
 await assert.rejects(musicDetail('artist','99901',{tracksOffset:-1}),/Invalid catalogue page/);
 await assert.rejects(musicDetail('artist','99901',{filter:'https://example.test'}),/Search by/);
 await assert.rejects(searchMusic('song',{tracksOffset:NaN}),/Invalid catalogue page/);
});
