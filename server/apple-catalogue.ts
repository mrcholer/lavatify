import type { Album, Artist, MusicDetail, MusicResults, Track } from '../lib/music';
import type { BrowseOptions } from './catalogue';
import { catalogueJson, registerArtwork, type Item } from './catalogue-store';

const PAGE=10,LIMIT=200;
function api(path:'search'|'lookup',params:Record<string,string>){return catalogueJson(`https://itunes.apple.com/${path}?${new URLSearchParams(params)}`)}
function image(item:Item){return registerArtwork(item.artworkUrl100?.replace(/\/100x100bb\./,'/600x600bb.'))}
function artist(item:Item,country:string):Artist{return {id:`apple:${country}:${item.artistId}`,name:item.artistName,sourceUrl:item.artistLinkUrl||item.artistViewUrl,provider:'apple'}}
function album(item:Item,country:string):Album{return {id:`apple:${country}:${item.collectionId}`,title:item.collectionName,artist:item.artistName,artistId:`apple:${country}:${item.artistId}`,artwork:image(item),year:item.releaseDate?.slice(0,4),sourceUrl:item.collectionViewUrl,trackCount:item.trackCount,provider:'apple'}}
function track(item:Item,country:string):Track{return {id:`apple-${country}-${item.trackId}`,title:item.trackName,artist:item.artistName,artistId:`apple:${country}:${item.artistId}`,albumId:`apple:${country}:${item.collectionId}`,album:item.collectionName,artwork:image(item),duration:item.trackTimeMillis,color:'#333333',sourceUrl:item.trackViewUrl,provider:'apple',performers:[item.artistName,...String(item.artistName).split(/,\s+|\s+&\s+|\s+feat\.?\s+/i)]}}
const songs=(data:Item)=>Array.isArray(data.results)?data.results.filter((t:Item)=>t.kind==='song'&&t.trackId&&t.trackName&&t.artistName&&t.trackTimeMillis>0):[];
const artists=(data:Item)=>Array.isArray(data.results)?data.results.filter((a:Item)=>a.wrapperType==='artist'&&a.artistType==='Artist'&&a.artistId&&a.artistName):[];
const albums=(data:Item)=>Array.isArray(data.results)?data.results.filter((a:Item)=>a.wrapperType==='collection'&&a.collectionType==='Album'&&a.collectionId&&a.collectionName&&a.artistName):[];
function page<T>(items:T[],index=0,size=PAGE){return {items:items.slice(index,index+size),next:index+size<items.length?index+size:undefined}}
const notice='Apple Music returns up to 200 matches per search. Refine the artist or song name for more results.';
export async function appleSearch(query:string,options:BrowseOptions):Promise<MusicResults>{
  const country=options.country||'US';
  const result=await Promise.allSettled(['song','musicArtist','album'].map(entity=>api('search',{term:query,media:'music',entity,limit:String(LIMIT),country})));
  if(result.every(r=>r.status==='rejected'))throw new Error('Apple Music search is unavailable.');
  const data=result.map(r=>r.status==='fulfilled'?r.value:{results:[]});
  const t=page(songs(data[0]).map(t=>track(t,country)),options.tracksOffset),a=page(artists(data[1]).map(a=>artist(a,country)),options.artistsOffset),b=page(albums(data[2]).map(a=>album(a,country)),options.albumsOffset);
  return {tracks:t.items,artists:a.items,albums:b.items,nextTracksOffset:t.next,nextArtistsOffset:a.next,nextAlbumsOffset:b.next,unavailable:(['songs','artists','albums'] as const).filter((_,i)=>result[i].status==='rejected'),notice:data.some(d=>d.resultCount>=LIMIT)?notice:undefined};
}
export async function appleDetail(kind:'artist'|'album',id:string,options:BrowseOptions):Promise<MusicDetail>{
  const [,country,entry]=id.split(':'),filter=options.filter?.trim().toLocaleLowerCase()||'';
  if(kind==='album'){
    const data=await api('lookup',{id:entry,entity:'song',limit:String(LIMIT),country});
    const raw=albums(data).find(a=>String(a.collectionId)===entry);if(!raw)throw new Error('This Apple Music album is unavailable in this region.');
    const list=songs(data).filter(t=>String(t.collectionId)===entry).sort((a,b)=>(a.discNumber||1)-(b.discNumber||1)||(a.trackNumber||0)-(b.trackNumber||0));
    const t=page(list.map(t=>track(t,country)),options.tracksOffset,100);
    return {album:album(raw,country),tracks:t.items,albums:[],nextTracksOffset:t.next};
  }
  const result=await Promise.allSettled(['song','album'].map(entity=>api('lookup',{id:entry,entity,limit:String(LIMIT),country})));
  const data=result.map(r=>r.status==='fulfilled'?r.value:{results:[]});
  const owner=data.flatMap(artists).find(a=>String(a.artistId)===entry);if(!owner)throw new Error('This Apple Music artist is unavailable in this region.');
  // A focused search can reach songs/releases beyond the provider's first
  // 200 artist lookup entries. Still require the same authoritative artist ID.
  const filtered=filter?await Promise.allSettled(['song','album'].map(entity=>api('search',{term:`${owner.artistName} ${options.filter?.trim()}`,media:'music',entity,limit:String(LIMIT),country}))):result;
  const focused=filtered.map(r=>r.status==='fulfilled'?r.value:{results:[]});
  const ownedSongs=songs(focused[0]).filter(t=>String(t.artistId)===entry&&(!filter||`${t.trackName} ${t.collectionName}`.toLocaleLowerCase().includes(filter)));
  const ownedAlbums=albums(focused[1]).filter(a=>String(a.artistId)===entry&&(!filter||a.collectionName.toLocaleLowerCase().includes(filter)));
  const t=page(ownedSongs.map(t=>track(t,country)),options.tracksOffset),b=page(ownedAlbums.map(a=>album(a,country)),options.albumsOffset);
  return {artist:artist(owner,country),tracks:t.items,albums:b.items,nextTracksOffset:t.next,nextAlbumsOffset:b.next,unavailable:(['songs','albums'] as const).filter((_,i)=>filtered[i].status==='rejected'),notice:focused.some(d=>d.resultCount>=LIMIT)?notice:undefined};
}
export async function appleTrack(id:string){
  const [,country,entry]=id.split('-');
  const data=await api('lookup',{id:entry,entity:'song',country});
  const song=songs(data).find(t=>String(t.trackId)===entry);if(!song)throw new Error('This song is unavailable in this region.');return track(song,country);
}
