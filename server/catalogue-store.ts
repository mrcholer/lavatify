import { createHash } from 'node:crypto';

export type Item = Record<string, any>;
// Route bundles share one cache, in-flight requests and artwork registry.
const root = globalThis as typeof globalThis & { lavatifyCatalogue?: {
  cache: Map<string, {expires:number;data:Item}>; inFlight: Map<string,Promise<Item>>;
  artwork: Map<string,string>; appleRequests?:number[];
}};
const store:NonNullable<typeof root.lavatifyCatalogue> = root.lavatifyCatalogue ??= {cache:new Map(),inFlight:new Map(),artwork:new Map()};
export const artworkSources = store.artwork;
export function registerArtwork(value:unknown) {
  if(typeof value!=='string')return undefined;
  let url:URL;try{url=new URL(value)}catch{return undefined}
  if(url.protocol!=='https:'||url.port||url.username||url.password||
    !(['cdn-images.dzcdn.net','i1.sndcdn.com','i2.sndcdn.com','i.ytimg.com','yt3.googleusercontent.com','i.scdn.co','image-cdn-ak.spotifycdn.com','image-cdn-fa.spotifycdn.com'].includes(url.hostname)||/^is[1-5]-ssl\.mzstatic\.com$/.test(url.hostname)))return undefined;
  const key=createHash('sha256').update(url.href).digest('hex');artworkSources.set(key,url.href);
  if(artworkSources.size>10000)artworkSources.delete(artworkSources.keys().next().value!);
  return `/api/artwork?key=${key}`;
}
export async function catalogueJson(value:string,headers?:HeadersInit):Promise<Item> {
  const url=new URL(value);
  if(url.protocol!=='https:'||url.port||url.username||url.password||!['api.deezer.com','itunes.apple.com','api.spotify.com'].includes(url.hostname))throw new Error('Invalid catalogue provider.');
  const key=url.href,hit=store.cache.get(key);
  if(hit&&hit.expires>Date.now())return hit.data;
  const pending=store.inFlight.get(key);if(pending)return pending;
  const promise=(async()=>{
    // Apple documents roughly 20 requests/minute. Share the budget across
    // rooms and cache entire result sets so pagination never repeats searches.
    if(url.hostname==='itunes.apple.com'){
      store.appleRequests=(store.appleRequests||[]).filter(t=>t>Date.now()-60000);
      if(store.appleRequests.length>=18)throw new Error('Apple Music is busy. Try again shortly or use another catalogue.');
      store.appleRequests.push(Date.now());
    }
    const response=await fetch(url.href,{headers,redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw new Error('The music catalogue is temporarily unavailable.');
    const reader=response.body?.getReader();if(!reader)throw new Error('Empty catalogue response.');
    const chunks:Uint8Array[]=[];let size=0;
    try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>3000000)throw new Error('Catalogue response too large.');chunks.push(value)}}finally{await reader.cancel().catch(()=>{})}
    const data=JSON.parse(Buffer.concat(chunks).toString('utf8')) as Item;
    if(data.error)throw new Error('This catalogue entry is unavailable.');
    store.cache.set(key,{expires:Date.now()+600000,data});
    if(store.cache.size>600)store.cache.delete(store.cache.keys().next().value!);
    return data;
  })().finally(()=>store.inFlight.delete(key));store.inFlight.set(key,promise);return promise;
}
