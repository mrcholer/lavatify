import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
import {spotifyTrackArtwork} from '../server/spotify-artwork';
import {artworkSources} from '../server/catalogue-store';
import {GET} from '../app/api/artwork/route';
const id=(letter:string)=>letter.repeat(22);
const metadata=(entry:string,thumbnail='https://i.scdn.co/image/exact-cover')=>Response.json({provider_name:'Spotify',type:'rich',html:`<iframe src="https://open.spotify.com/embed/track/${entry}"></iframe>`,thumbnail_url:thumbnail});

test('missing imported Spotify covers use lightweight exact-track metadata and coalesce concurrent lookups',async()=>{
 let calls=0;
 const fetch=mock.method(globalThis,'fetch',async(input:Parameters<typeof globalThis.fetch>[0])=>{
  calls++;const url=new URL(String(input));assert.equal(url.origin+url.pathname,'https://open.spotify.com/oembed');assert.equal(url.searchParams.get('url'),`https://open.spotify.com/track/${id('C')}`);
  await new Promise(resolve=>setTimeout(resolve,5));return metadata(id('C'));
 });
 try{
  const covers=await Promise.all(Array.from({length:20},()=>spotifyTrackArtwork(id('C'))));
  assert.ok(covers[0]?.startsWith('/api/artwork?key='));assert.ok(covers.every(cover=>cover===covers[0]));assert.equal(calls,1);
  assert.equal(await spotifyTrackArtwork(id('C')),covers[0]);assert.equal(calls,1);
 }finally{fetch.mock.restore()}
});

test('cover recovery does not require playable-song metadata, and rejects a thumbnail for a different entity',async()=>{
 const fetch=mock.method(globalThis,'fetch',async(input:Parameters<typeof globalThis.fetch>[0])=>{
  const url=new URL(String(input));
  if(url.pathname==='/oembed')return metadata(id('X'),'https://private.invalid/wrong.jpg');
  assert.equal(url.pathname,`/embed/track/${id('D')}`);
  // Duration/performer metadata may be absent; the exact entity cover remains valid.
  return new Response(`<script id="__NEXT_DATA__">${JSON.stringify({props:{pageProps:{state:{data:{entity:{type:'track',uri:`spotify:track:${id('D')}`,visualIdentity:{image:[{url:'https://i.scdn.co/image/cover-only'}]}}}}}}})}</script>`);
 });
 try{const cover=await spotifyTrackArtwork(id('D'));assert.ok(cover);assert.equal(artworkSources.get(cover!.split('key=')[1]),'https://i.scdn.co/image/cover-only');}finally{fetch.mock.restore()}
});

test('transient image lookup failures are not cached, and concurrent image downloads are shared',async()=>{
 let metadataCalls=0,imageCalls=0;
 const fetch=mock.method(globalThis,'fetch',async(input:Parameters<typeof globalThis.fetch>[0])=>{
  const url=new URL(String(input));
  if(url.pathname==='/oembed'){metadataCalls++;if(metadataCalls===1)throw Error('Temporary failure');return metadata(id('E'),'https://i.scdn.co/image/coalesced-cover')}
  if(url.pathname.startsWith('/embed/track/'))throw Error('Temporary failure');
  assert.equal(url.href,'https://i.scdn.co/image/coalesced-cover');imageCalls++;await new Promise(resolve=>setTimeout(resolve,5));return new Response(new Uint8Array([1,2,3]),{headers:{'Content-Type':'image/jpeg'}});
 });
 try{
  const request=()=>new Request(`https://local.invalid/api/artwork?track=sp-${id('E')}`);
  const failed=await GET(request());assert.equal(failed.status,502);assert.equal(failed.headers.get('cache-control'),'no-store');
  const responses=await Promise.all(Array.from({length:10},()=>GET(request())));assert.ok(responses.every(r=>r.status===200));assert.equal(metadataCalls,2);assert.equal(imageCalls,1);
  assert.equal((await GET(new Request('https://local.invalid/api/artwork?key=not-a-key'))).status,404);
 }finally{fetch.mock.restore()}
});
