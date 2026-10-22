import type { Album, Artist, MusicDetail, MusicResults, Track } from '../lib/music';
import type { BrowseOptions } from './catalogue';
import { catalogueJson, registerArtwork, type Item } from './catalogue-store';
import { publicTrack } from './spotify-public';

const root=globalThis as typeof globalThis & {lavatifySpotifyToken?:{value:string;expires:number};lavatifySpotifyPending?:Promise<string>};
export function spotifyConfigured(){return !!(process.env.SPOTIFY_CLIENT_ID?.trim()&&process.env.SPOTIFY_CLIENT_SECRET?.trim())}
async function token(){
  if(!spotifyConfigured())throw new Error('Spotify catalogue search is not configured.');
  if(root.lavatifySpotifyToken&&root.lavatifySpotifyToken.expires>Date.now())return root.lavatifySpotifyToken.value;
  if(root.lavatifySpotifyPending)return root.lavatifySpotifyPending;
  root.lavatifySpotifyPending=(async()=>{
    const credentials=Buffer.from(`${process.env.SPOTIFY_CLIENT_ID}:${process.env.SPOTIFY_CLIENT_SECRET}`).toString('base64');
    const response=await fetch('https://accounts.spotify.com/api/token',{method:'POST',headers:{Authorization:`Basic ${credentials}`,'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type=client_credentials',redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw new Error('Spotify catalogue authorization is unavailable.');
    const data=await response.json() as Item;
    if(typeof data.access_token!=='string'||!Number.isFinite(data.expires_in)||data.expires_in<=0)throw new Error('Spotify catalogue authorization is unavailable.');
    root.lavatifySpotifyToken={value:data.access_token,expires:Date.now()+Math.max(1,data.expires_in-60)*1000};return data.access_token as string;
  })().finally(()=>{root.lavatifySpotifyPending=undefined});return root.lavatifySpotifyPending;
}
async function api(path:string){return catalogueJson(`https://api.spotify.com/v1/${path}`,{Authorization:`Bearer ${await token()}`})}
function artist(item:Item,country:string):Artist{return {id:`spotify:${country}:${item.id}`,name:item.name,artwork:registerArtwork(item.images?.[0]?.url),sourceUrl:item.external_urls?.spotify,provider:'spotify'}}
function album(item:Item,country:string):Album{return {id:`spotify:${country}:${item.id}`,title:item.name,artist:(item.artists||[]).map((a:Item)=>a.name).join(', '),artistId:item.artists?.[0]?.id?`spotify:${country}:${item.artists[0].id}`:undefined,artwork:registerArtwork(item.images?.[0]?.url),year:item.release_date?.slice(0,4),trackCount:item.total_tracks,sourceUrl:item.external_urls?.spotify,provider:'spotify'}}
function track(item:Item,country:string,record?:Album):Track{return {id:`sp-${country}-${item.id}`,title:item.name,artist:(item.artists||[]).map((a:Item)=>a.name).join(', '),artistId:item.artists?.[0]?.id?`spotify:${country}:${item.artists[0].id}`:undefined,albumId:item.album?.id?`spotify:${country}:${item.album.id}`:record?.id,album:item.album?.name||record?.title,artwork:registerArtwork(item.album?.images?.[0]?.url)||record?.artwork,duration:item.duration_ms,isrc:item.external_ids?.isrc,color:'#333333',sourceUrl:item.external_urls?.spotify,performers:item.artists?.map((a:Item)=>a.name),provider:'spotify'}}
async function search(q:string,type:string,index=0,country='US'){
  // Current development-mode applications allow ten results/request. Spotify
  // caps search at 1,000 results: never advertise an invalid next page.
  if(index>=1000)return {items:[]};
  const data=await api(`search?${new URLSearchParams({q,type,limit:'10',offset:String(index),market:country})}`);return data[`${type}s`]||{items:[]};
}
function next(data:Item,index=0){return data.next&&data.items?.length&&index+data.items.length<1000?index+data.items.length:undefined}
const validSongs=(data:Item):Item[]=>(data.items||[]).filter((t:Item)=>t.type==='track'&&t.id&&t.duration_ms>0&&!t.is_local);
export async function spotifySearch(query:string,options:BrowseOptions):Promise<MusicResults>{
  const indices=[options.tracksOffset||0,options.artistsOffset||0,options.albumsOffset||0];
  const result=await Promise.allSettled(['track','artist','album'].map((type,i)=>search(query,type,indices[i],options.country)));
  if(result.every(r=>r.status==='rejected'))throw new Error('Spotify search is unavailable.');
  const data=result.map(r=>r.status==='fulfilled'?r.value:{items:[]});
  return {tracks:validSongs(data[0]).map(t=>track(t,options.country||'US')),artists:(data[1].items||[]).filter((a:Item)=>a.type==='artist'&&a.id).map((a:Item)=>artist(a,options.country||'US')),albums:(data[2].items||[]).filter((a:Item)=>a.type==='album'&&a.id).map((a:Item)=>album(a,options.country||'US')),nextTracksOffset:next(data[0],indices[0]),nextArtistsOffset:next(data[1],indices[1]),nextAlbumsOffset:next(data[2],indices[2]),unavailable:(['songs','artists','albums'] as const).filter((_,i)=>result[i].status==='rejected')};
}
export async function spotifyDetail(kind:'artist'|'album',id:string,options:BrowseOptions):Promise<MusicDetail>{
  const [,country,entry]=id.split(':'),tracksIndex=options.tracksOffset||0,albumsIndex=options.albumsOffset||0,filter=options.filter?.trim()||'';
  if(kind==='album'){
    const raw=await api(`albums/${entry}?market=${country}`),record=album(raw,country);
    const list=await api(`albums/${entry}/tracks?limit=50&offset=${tracksIndex}&market=${country}`);
    return {album:record,albums:[],tracks:validSongs(list).map(t=>track(t,country,record)),nextTracksOffset:list.next&&list.items?.length?tracksIndex+list.items.length:undefined};
  }
  const raw=await api(`artists/${entry}`),owner=artist(raw,country);
  const result=await Promise.allSettled([
    search(`artist:"${owner.name.replace(/["\\]/g,' ')}" ${filter}`, 'track',tracksIndex,country),
    api(`artists/${entry}/albums?${new URLSearchParams({include_groups:'album,single,appears_on',limit:'10',offset:String(albumsIndex),market:country})}`)
  ]);
  const [songs,records]=result.map(r=>r.status==='fulfilled'?r.value:{items:[]});
  return {artist:owner,tracks:validSongs(songs).filter(t=>t.artists?.some((a:Item)=>a.id===entry)).map(t=>track(t,country)),albums:(records.items||[]).filter((a:Item)=>a.artists?.some((p:Item)=>p.id===entry)&&(!filter||a.name.toLocaleLowerCase().includes(filter.toLocaleLowerCase()))).map((a:Item)=>album(a,country)),nextTracksOffset:next(songs,tracksIndex),nextAlbumsOffset:records.next&&records.items?.length?albumsIndex+records.items.length:undefined,unavailable:(['songs','albums'] as const).filter((_,i)=>result[i].status==='rejected')};
}
export async function spotifyTrack(id:string){const match=id.match(/^sp-(?:([A-Z]{2})-)?([A-Za-z0-9]{22})$/);if(!match)throw new Error('Invalid Spotify song.');if(!spotifyConfigured())return {...await publicTrack(match[2]),id};const country=match[1]||'US';return {...track(await api(`tracks/${match[2]}?market=${country}`),country),id}}
