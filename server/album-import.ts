import type { AlbumCollection, Track } from '../lib/music';
import { fullAlbum, registerArtwork } from './catalogue';
import { spotifyPublic, spotifyPublicTrack } from './spotify-public';

export function albumLink(value: unknown) {
  if (typeof value !== 'string' || value.length > 500) throw new Error('Paste a public album or Spotify playlist link.');
  let url: URL; try { url = new URL(value.trim()); } catch { throw new Error('Paste a complete album or playlist link.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('Use a public HTTPS album or playlist link.');
  const path = url.pathname;
  if (url.hostname === 'open.spotify.com') {
    const match = path.match(/^\/(?:intl-[a-z]{2}\/)?(album|playlist)\/([A-Za-z0-9]{22})\/?$/);
    if (match) return { provider: 'spotify' as const, kind: match[1] as 'album'|'playlist', id: match[2], url: `https://open.spotify.com/${match[1]}/${match[2]}` };
  }
  if (['deezer.com','www.deezer.com'].includes(url.hostname)) {
    const id = path.match(/^\/(?:[a-z]{2}\/)?album\/([1-9]\d{0,15})\/?$/)?.[1];
    if (id) return { provider: 'deezer' as const, kind:'album' as const, id, url: `https://www.deezer.com/album/${id}` };
  }
  if (url.hostname === 'music.apple.com' && !url.searchParams.has('i')) {
    const match = path.match(/^\/([a-z]{2})\/album\/(?:[^/]+\/)?([1-9]\d{0,15})\/?$/);
    if (match) return { provider: 'apple' as const, kind:'album' as const, id: match[2], country: match[1].toUpperCase(), url: `https://music.apple.com${path}` };
  }
  throw new Error('Use a Spotify album or playlist, Deezer album, or Apple Music album link. Tracks, artists and shortened links are not supported.');
}
async function text(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
  if (!response.ok) throw new Error('The album provider could not read this album. Try its public album link again.');
  const reader = response.body?.getReader(); if (!reader) throw new Error('The album is empty.');
  const chunks: Uint8Array[] = []; let size = 0;
  try { for (;;) { const {done,value}=await reader.read(); if(done)break; size+=value.byteLength; if(size>2000000)throw new Error('The album response is too large.');chunks.push(value); } }
  finally { await reader.cancel().catch(()=>{}); }
  return Buffer.concat(chunks).toString('utf8');
}
function verified(collection: AlbumCollection) {
  if (!collection.title || !collection.artist || !collection.tracks.length || collection.tracks.length > (collection.kind==='playlist'?500:200) || collection.tracks.some(t=>!t.title||!t.artist||!Number.isFinite(t.duration)||t.duration<=0)) throw new Error('This collection does not expose a readable song list within the import limit. It was not imported.');
  return collection;
}
function performers(credit:string){return [...new Set([credit,...credit.split(/,\s+|\s+&\s+|\s+feat\.?\s+/i)].filter(Boolean))];}
export async function importAlbum(value: unknown): Promise<AlbumCollection> {
  const source = albumLink(value), key = source.kind==='playlist'?`${source.provider}:playlist:${source.id}`:`${source.provider}:${source.id}`;
  if (source.provider === 'deezer') {
    const result = await fullAlbum(source.id), album = result.album!;
    return verified({id:key,provider:source.provider,title:album.title,artist:album.artist,artwork:album.artwork,sourceUrl:source.url,tracks:result.tracks});
  }
  if (source.provider === 'apple') {
    const data = JSON.parse(await text(`https://itunes.apple.com/lookup?id=${source.id}&entity=song&limit=200&country=${source.country}`));
    const album = data.results?.find((a:Record<string,unknown>)=>a.wrapperType==='collection'&&a.collectionType==='Album'&&String(a.collectionId)===source.id);
    const songs = (data.results||[]).filter((t:Record<string,unknown>)=>t.kind==='song'&&String(t.collectionId)===source.id).sort((a:Record<string,number>,b:Record<string,number>)=>a.discNumber-b.discNumber||a.trackNumber-b.trackNumber);
    if (!album || songs.length !== album.trackCount) throw new Error('Apple Music did not provide every track in this album. Nothing was imported.');
    const artwork = registerArtwork(album.artworkUrl100?.replace('/100x100bb.', '/600x600bb.'));
    return verified({id:key,provider:source.provider,title:album.collectionName,artist:album.artistName,artwork,sourceUrl:source.url,tracks:songs.map((t:Record<string,any>):Track=>({id:`apple-${source.country}-${t.trackId}`,title:t.trackName,artist:t.artistName,performers:performers(t.artistName),duration:t.trackTimeMillis,album:album.collectionName,artwork,color:'#333333',sourceUrl:t.trackViewUrl}))});
  }
  const record = await spotifyPublic(source.kind,source.id);
  if (!Array.isArray(record.trackList)) throw new Error('Spotify did not expose a readable song list. Nothing was imported.');
  const kind=source.kind,skipped=record.trackList.filter((t:Record<string,any>)=>t.entityType==='episode').length;
  if(kind==='album'&&skipped)throw new Error('This Spotify album contains non-music entries. Nothing was imported.');
  const tracks = record.trackList.filter((t:Record<string,any>)=>t.entityType!=='episode').map((t:Record<string,any>)=>spotifyPublicTrack(t,{kind,title:record.name,artwork:record.artwork}));
  const total=Number.isSafeInteger(record.totalCount)&&record.totalCount>=record.trackList.length?record.totalCount:undefined;
  const notice=kind==='playlist'?`Imported ${tracks.length} publicly listed songs. This is a saved snapshot; Spotify may expose only part of the playlist.${skipped?' '+skipped+' podcast episodes were skipped.':''}`:undefined;
  return verified({id:key,kind,provider:source.provider,title:record.name,artist:record.subtitle||(kind==='playlist'?'Spotify':''),artwork:record.artwork,sourceUrl:source.url,tracks,completeness:kind==='playlist'?'public-snapshot':'complete',totalTracks:kind==='playlist'?total:tracks.length,notice});
}
