import type { Track } from '../lib/music';
import { registerArtwork, type Item } from './catalogue-store';

const root=globalThis as typeof globalThis & {lavatifyPublicSpotify?:{cache:Map<string,{expires:number;entity:Item}>;pending:Map<string,Promise<Item>>}};
const store=root.lavatifyPublicSpotify??={cache:new Map(),pending:new Map()};
function unavailable(kind:'album'|'playlist'|'track',status:number){
  if(status===404)return new Error(`Spotify could not find a publicly readable ${kind} at this link. It may be private, removed, or require your Spotify account.${kind==='playlist'?' If it opens in Spotify, copy its songs into a new public playlist and share that link.':''} Nothing was imported.`);
  if(status===401||status===403)return new Error(`Spotify requires access to this ${kind}. Lavatify can only read public links.${kind==='playlist'?' Share a public copy of the playlist instead.':''} Nothing was imported.`);
  return new Error(`Spotify could not read this public ${kind}. Check the link and its visibility.`);
}
export async function spotifyPublic(kind:'album'|'playlist'|'track',id:string):Promise<Item>{
  if(!/^[A-Za-z0-9]{22}$/.test(id))throw new Error('Invalid Spotify link.');
  const key=`${kind}:${id}`,cached=store.cache.get(key);if(cached&&cached.expires>Date.now())return cached.entity;
  const pending=store.pending.get(key);if(pending)return pending;
  const request=(async()=>{
    const response=await fetch(`https://open.spotify.com/embed/${kind}/${id}`,{signal:AbortSignal.timeout(15000),redirect:'error'});
    if(!response.ok||!response.body)throw unavailable(kind,response.status);
    const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
    try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2000000)throw new Error('The Spotify response is too large.');chunks.push(value)}}finally{await reader.cancel().catch(()=>{})}
    const html=Buffer.concat(chunks).toString('utf8'),json=html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
    let entity,pageStatus;try{const page=json&&JSON.parse(json).props?.pageProps;entity=page?.state?.data?.entity;pageStatus=page?.status}catch{/* Fail closed below. */}
    // Spotify can return HTTP 200 for its embed's "Page not found" screen.
    // Distinguish that from a valid collection whose schema we cannot read.
    if([401,403,404].includes(Number(pageStatus)))throw unavailable(kind,Number(pageStatus));
    if(!entity||entity.type!==kind||entity.uri!==`spotify:${kind}:${id}`)throw new Error(`Spotify did not expose readable ${kind} metadata. Nothing was imported.`);
    // Cache metadata without any audio preview/stream URLs or embedded tokens.
    const safe:Item={type:entity.type,uri:entity.uri,name:entity.name,subtitle:entity.subtitle||(Array.isArray(entity.artists)?entity.artists.map((a:Item)=>a.name).filter(Boolean).join(', '):undefined),duration:entity.duration,
      artwork:registerArtwork(entity.visualIdentity?.image?.at(-1)?.url||entity.coverArt?.sources?.[0]?.url),
      trackCount:entity.trackCount,totalCount:entity.totalCount,
      trackList:Array.isArray(entity.trackList)?entity.trackList.map((t:Item)=>({entityType:t.entityType,uri:t.uri,title:t.title,subtitle:t.subtitle,duration:t.duration,
        artwork:registerArtwork(t.visualIdentity?.image?.at(-1)?.url||t.coverArt?.sources?.[0]?.url)})):undefined};
    store.cache.set(key,{entity:safe,expires:Date.now()+300000});if(store.cache.size>300)store.cache.delete(store.cache.keys().next().value!);
    return safe;
  })().finally(()=>store.pending.delete(key));store.pending.set(key,request);return request;
}
export function spotifyPublicTrack(item:Item,record?:{title:string;artwork?:string;kind?:'album'|'playlist'}):Track{
  if(item.entityType!=='track'||!/^spotify:track:[A-Za-z0-9]{22}$/.test(item.uri)||typeof item.title!=='string'||typeof item.subtitle!=='string'||!item.title.trim()||!item.subtitle.trim()||!Number.isFinite(item.duration)||item.duration<=0)throw new Error('This Spotify collection contains unreadable music entries. Nothing was imported.');
  const credit=item.subtitle.replace(/\s+/g,' ').trim();
  return {id:`sp-${item.uri.split(':')[2]}`,title:item.title,artist:credit,performers:[...new Set([credit,...credit.split(/,\s+|\s+&\s+|\s+feat\.?\s+/i)].filter(Boolean))],duration:item.duration,
    album:record?.kind!=='playlist'?record?.title:undefined,artwork:item.artwork||(record?.kind!=='playlist'?record?.artwork:undefined),color:'#333333',sourceUrl:`https://open.spotify.com/track/${item.uri.split(':')[2]}`,provider:'spotify'};
}
export async function publicTrack(id:string){
  const entity=await spotifyPublic('track',id);
  const song=entity.trackList?.find((t:Item)=>t.uri===`spotify:track:${id}`)||{entityType:'track',uri:entity.uri,title:entity.name,subtitle:entity.subtitle,duration:entity.duration,artwork:entity.artwork};
  return spotifyPublicTrack({...song,artwork:song.artwork||entity.artwork});
}
