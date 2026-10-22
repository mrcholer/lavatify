import type {Album,AlbumCollection} from '../lib/music';
import {spotifyPublic,spotifyPublicTrack} from './spotify-public';

// Explicit public releases, never arbitrary client-supplied URLs or fabricated
// songs. Spotify supplies covers, ordered tracks and the original credits.
export const featuredReleases=[
 {id:'featured:lofi-back-to-school',spotifyId:'49s7rg9ucbGIgaLBUUYJPS',keywords:['lofi girl','lofigirl','lo fi girl','chilledcow','study','back to school']},
 {id:'featured:lofi-secret-lair',spotifyId:'37VcLqNqI2fPvxC553WP2Z',keywords:['lofi girl','lofigirl','lo fi girl','chilledcow','study','secret lair','beats to cast to']},
] as const;
export function isFeaturedAlbum(id:string){return featuredReleases.some(release=>release.id===id)}
export function normalizedName(value:string){return value.normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu,'')}
export async function featuredAlbum(id:string):Promise<AlbumCollection>{
 const release=featuredReleases.find(release=>release.id===id);
 if(!release)throw Error('Choose an available featured album.');
 const record=await spotifyPublic('album',release.spotifyId);
 if(!Array.isArray(record.trackList)||!record.trackList.length||record.trackList.length>200||
    Number.isSafeInteger(record.trackCount)&&record.trackCount!==record.trackList.length)throw Error('The complete featured album is temporarily unavailable.');
 const tracks=record.trackList.map(t=>spotifyPublicTrack(t,{kind:'album',title:record.name,artwork:record.artwork}));
 if(!record.name||!record.subtitle)throw Error('The featured album credits are unavailable.');
 return {id:`spotify:${release.spotifyId}`,kind:'album',provider:'spotify',title:record.name,artist:record.subtitle,artwork:record.artwork,
  sourceUrl:`https://open.spotify.com/album/${release.spotifyId}`,tracks,completeness:'complete',totalTracks:tracks.length};
}
export async function featuredAlbums(query=''):Promise<Album[]>{
 const term=normalizedName(query);
 const releases=featuredReleases.filter(release=>!term||release.keywords.some(keyword=>normalizedName(keyword).includes(term)||term.includes(normalizedName(keyword))));
 const results=await Promise.allSettled(releases.map(async release=>{
  const album=await featuredAlbum(release.id);
  return {id:release.id,title:album.title,artist:album.artist,artwork:album.artwork,sourceUrl:album.sourceUrl,trackCount:album.tracks.length,provider:album.provider};
 }));
 return results.flatMap(result=>result.status==='fulfilled'?[result.value]:[]);
}
