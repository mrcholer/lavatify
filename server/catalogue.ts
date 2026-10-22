import type { Album, Artist, CatalogueProvider, MusicDetail, MusicResults, Track } from '../lib/music';
import { catalogueJson, registerArtwork, type Item } from './catalogue-store';
import { appleSearch, appleDetail, appleTrack } from './apple-catalogue';
import { spotifySearch, spotifyDetail, spotifyTrack, spotifyConfigured } from './spotify-catalogue';
import {featuredAlbum,featuredAlbums,isFeaturedAlbum,normalizedName} from './featured-albums';
export { artworkSources, registerArtwork } from './catalogue-store';

// Catalogue metadata is separate from audio. Playback resolves a matching music
// recording through Lavalink; a catalogue entry is never a promise of availability.
async function api(path: string): Promise<Item> {
  return catalogueJson(`https://api.deezer.com/${path}`);
}
function artist(item: Item): Artist {
  return { id: String(item.id), name: item.name, artwork: registerArtwork(item.picture_big), sourceUrl: item.link, provider:'deezer' };
}
function album(item: Item, owner?: Artist): Album {
  return { id: String(item.id), title: item.title, artist: item.artist?.name || owner?.name || '', artistId: String(item.artist?.id || owner?.id || ''), artwork: registerArtwork(item.cover_big), year: item.release_date?.slice(0, 4), sourceUrl: item.link, trackCount:item.nb_tracks, provider:'deezer' };
}
function track(item: Item, record?: Album): Track {
  return { id: `dz-${item.id}`, title: item.title, artist: item.artist?.name || record?.artist || '', artistId: String(item.artist?.id || record?.artistId || ''), albumId: String(item.album?.id || record?.id || ''), album: item.album?.title || record?.title, artwork: registerArtwork(item.album?.cover_big) || record?.artwork, duration: item.duration * 1000, isrc: item.isrc, color: '#333333', sourceUrl: item.link, performers: item.contributors?.filter((c: Item) => ['Main','Featured'].includes(c.role)).map((c: Item) => c.name).filter(Boolean), provider:'deezer' };
}
export interface BrowseOptions { filter?: string; tracksOffset?: number; artistsOffset?:number; albumsOffset?: number; provider?:CatalogueProvider|'all'; country?:string; }
function offset(value = 0) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 10000) throw new Error('Invalid catalogue page.');
  return value;
}
function nextOffset(data: Item, index: number) { const next=index+(data.data?.length||0);return data.next&&data.data?.length&&next<=10000?next:undefined; }
async function sections(paths: string[], names: ('songs'|'artists'|'albums')[]) {
  const results = await Promise.allSettled(paths.map(api));
  if (results.every(r => r.status === 'rejected')) throw new Error('The music catalogue is temporarily unavailable.');
  return {data: results.map(r => r.status === 'fulfilled' ? r.value : {data: []}), unavailable: names.filter((_,i) => results[i].status === 'rejected')};
}
async function deezerSearch(query: string, options: BrowseOptions = {}): Promise<MusicResults> {
  const index = offset(options.tracksOffset);
  if (!query) {
    const chart = await api('chart/0?limit=12');
    return { tracks: (chart.tracks?.data || []).map((t: Item) => track(t)), artists: (chart.artists?.data || []).map(artist), albums: (chart.albums?.data || []).map((a: Item) => album(a)) };
  }
  const q = encodeURIComponent(query);
  const artistsIndex=offset(options.artistsOffset),albumsIndex=offset(options.albumsOffset);
  const {data: [songs, performers, records], unavailable} = await sections([`search?q=${q}&limit=10&index=${index}`, `search/artist?q=${q}&limit=10&index=${artistsIndex}`, `search/album?q=${q}&limit=10&index=${albumsIndex}`], ['songs','artists','albums']);
  return { tracks: (songs.data || []).filter((t: Item) => t.duration > 0 && t.type === 'track').map((t: Item) => track(t)), artists: (performers.data || []).map(artist), albums: (records.data || []).map((a: Item) => album(a)), nextTracksOffset: nextOffset(songs,index), nextArtistsOffset:nextOffset(performers,artistsIndex),nextAlbumsOffset:nextOffset(records,albumsIndex), unavailable };
}
async function deezerDetail(kind: 'artist' | 'album', id: string, options: BrowseOptions = {}): Promise<MusicDetail> {
  if (!/^[1-9]\d{0,15}$/.test(id)) throw new Error('Invalid catalogue entry.');
  const tracksIndex = offset(options.tracksOffset), albumsIndex = offset(options.albumsOffset), filter = options.filter?.trim() || '';
  if (filter.length > 100 || /https?:|:\/\//i.test(filter)) throw new Error('Search by song or album name.');
  if (kind === 'album') {
    const data = await api(`album/${id}`), record = album(data);
    const songs = await api(`album/${id}/tracks?limit=100&index=${tracksIndex}`);
    return { album: record, albums: [], tracks: (songs.data || []).map((t: Item) => track(t, record)), nextTracksOffset: nextOffset(songs,tracksIndex) };
  }
  const [data, top] = await Promise.all([api(`artist/${id}`), api(`artist/${id}/top?limit=10`).catch(() => ({data:[]}))]);
  const owner = artist(data);
  const q = encodeURIComponent(`${owner.name} ${filter}`.trim());
  const {data: [songs, records], unavailable} = await sections([`search?q=${q}&limit=50&index=${tracksIndex}`, filter ? `search/album?q=${q}&limit=50&index=${albumsIndex}` : `artist/${id}/albums?limit=50&index=${albumsIndex}`], ['songs','albums']);
  // Scope by catalogue identity, not an artist's name in a cover title. The
  // artist's own top endpoint also establishes ownership of collaborations.
  const topIds = new Set((top.data || []).map((t: Item) => String(t.id)));
  const ownedSongs = (songs.data || []).filter((t: Item) => t.duration > 0 && (String(t.artist?.id) === id || topIds.has(String(t.id))));
  const tracks = !filter && !tracksIndex ? [...new Map([...ownedSongs, ...(top.data || [])].map((t: Item) => [String(t.id),track(t)])).values()] : ownedSongs.map((t: Item) => track(t));
  const albums = (records.data || []).filter((a: Item) => !filter || String(a.artist?.id) === id).map((a: Item) => album(a,owner));
  return { artist: owner, albums, tracks, nextTracksOffset: nextOffset(songs,tracksIndex), nextAlbumsOffset: nextOffset(records,albumsIndex), unavailable };
}
export async function lookupTrack(id: string) {
  if(/^apple-[A-Z]{2}-[1-9]\d{0,15}$/.test(id))return appleTrack(id);
  if(/^sp-(?:[A-Z]{2}-)?[A-Za-z0-9]{22}$/.test(id))return spotifyTrack(id);
  if (!/^dz-[1-9]\d{0,15}$/.test(id)) throw new Error('Search for this track again.');
  return track(await api(`track/${id.slice(3)}`));
}
function validate(query:string,options:BrowseOptions){
  if(query.length>100||/https?:|:\/\//i.test(query))throw new Error('Search by song or artist name.');
  offset(options.tracksOffset);offset(options.artistsOffset);offset(options.albumsOffset);
  if(options.provider&&!['all','deezer','apple','spotify'].includes(options.provider))throw new Error('Invalid catalogue provider.');
  if(options.country&&!/^[A-Z]{2}$/.test(options.country))throw new Error('Invalid catalogue region.');
}
function interleave<T extends {id:string}>(lists:T[][]){
  const items:T[]=[];const seen=new Set<string>();
  for(let i=0;i<Math.max(0,...lists.map(l=>l.length));i++)for(const list of lists){const item=list[i];if(item&&!seen.has(item.id)){seen.add(item.id);items.push(item)}}
  return items;
}
export async function searchMusic(query:string,options:BrowseOptions={}):Promise<MusicResults>{
  validate(query,options);
  const enabled:CatalogueProvider[]=['deezer','apple',...(spotifyConfigured()?['spotify' as const]:[])];
  const providers=options.provider&&options.provider!=='all'?[options.provider]:enabled;
  if(providers.includes('spotify')&&!spotifyConfigured())throw new Error('Spotify catalogue search is not configured.');
  if(!query){
    const [popular,featured]=await Promise.allSettled([providers.includes('deezer')?deezerSearch('',options):Promise.resolve({tracks:[],artists:[],albums:[]}),featuredAlbums()]);
    const data=popular.status==='fulfilled'?popular.value:{tracks:[],artists:[],albums:[]};
    const curated=featured.status==='fulfilled'?featured.value:[];
    return {...data,albums:[...curated,...data.albums],featuredAlbums:curated,sources:curated.length?[...new Set([...enabled,'spotify' as const])]:enabled,spotifyConfigured:spotifyConfigured(),unavailableSources:popular.status==='rejected'?['deezer']:undefined};
  }
  const [settled,curated]=await Promise.all([Promise.allSettled(providers.map(p=>p==='deezer'?deezerSearch(query,options):p==='apple'?appleSearch(query,options):spotifySearch(query,options))),featuredAlbums(query)]);
  const results=settled.flatMap(r=>r.status==='fulfilled'?[r.value]:[]);
  if(!results.length&&!curated.length)throw new Error('The music catalogues are temporarily unavailable.');
  const cursor=(key:'nextTracksOffset'|'nextArtistsOffset'|'nextAlbumsOffset')=>{
    const values=results.map(r=>r[key]).filter((v):v is number=>v!==undefined);return values.length?Math.min(...values):undefined;
  };
  // A shared offset advances to the earliest unfinished provider. Loaded IDs
  // are merged by the client; this never skips a provider's remaining results.
  const term=normalizedName(query),artists=interleave(results.map(r=>r.artists));
  const rank=(name:string)=>{const value=normalizedName(name);return value===term?0:value.startsWith(term)?1:value.includes(term)?2:3};
  artists.sort((a,b)=>rank(a.name)-rank(b.name));
  return {tracks:interleave(results.map(r=>r.tracks)),artists,albums:interleave([curated,...results.map(r=>r.albums)]),featuredAlbums:curated,
    nextTracksOffset:cursor('nextTracksOffset'),nextArtistsOffset:cursor('nextArtistsOffset'),nextAlbumsOffset:cursor('nextAlbumsOffset'),
    unavailable:(['songs','artists','albums'] as const).filter(s=>results.every(r=>r.unavailable?.includes(s))&&!(s==='albums'&&curated.length)),
    unavailableSources:providers.filter((_,i)=>settled[i].status==='rejected'),sources:curated.length?[...new Set([...enabled,'spotify' as const])]:enabled,spotifyConfigured:spotifyConfigured(),
    notice:results.map(r=>r.notice).filter(Boolean).join(' ')||undefined};
}
export async function musicDetail(kind:'artist'|'album',id:string,options:BrowseOptions={}):Promise<MusicDetail>{
  validate(options.filter?.trim()||'',options);
  if(isFeaturedAlbum(id)){
    if(kind!=='album')throw Error('Choose an album.');
    const collection=await featuredAlbum(id);
    return {album:{id,title:collection.title,artist:collection.artist,artwork:collection.artwork,sourceUrl:collection.sourceUrl,trackCount:collection.tracks.length,provider:collection.provider},tracks:collection.tracks,albums:[]};
  }
  if(/^apple:[A-Z]{2}:[1-9]\d{0,15}$/.test(id))return appleDetail(kind,id,options);
  if(/^spotify:[A-Z]{2}:[A-Za-z0-9]{22}$/.test(id))return spotifyDetail(kind,id,options);
  return deezerDetail(kind,id,options);
}
export async function fullAlbum(id: string) {
  const result = await musicDetail('album', id);
  while (result.nextTracksOffset !== undefined) {
    if (result.tracks.length >= 200) throw new Error('This album exceeds the 200-song limit.');
    const page = await musicDetail('album', id, { tracksOffset: result.nextTracksOffset });
    result.tracks.push(...page.tracks); result.nextTracksOffset = page.nextTracksOffset;
  }
  if (!result.tracks.length || result.tracks.length > 200) throw new Error('This album has no readable complete track list.');
  if(result.album?.trackCount!==undefined&&result.album.trackCount!==result.tracks.length)throw new Error('The catalogue did not provide every track in this album.');
  return result;
}
