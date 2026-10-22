import assert from 'node:assert/strict';
import {searchMusic,musicDetail,fullAlbum,lookupTrack} from '../server/catalogue';

// Metadata-only probe: does not join voice or touch account data.
for(const [query,country] of [['Alan Walker','US'],['عمرو دياب','SA'],['宇多田ヒカル','JP'],['周杰倫','TW']]){
  const data=await searchMusic(query,{country});
  assert.ok(data.tracks.length||data.artists.length||data.albums.length,`${query} has no results`);
  console.log(JSON.stringify({query,country,songs:data.tracks.length,artists:data.artists.slice(0,3).map(a=>({name:a.name,source:a.provider})),albums:data.albums.length,unavailable:data.unavailableSources}));
}
const artist=await musicDetail('artist','apple:US:1062085272',{filter:'Alone'});
assert.ok(artist.tracks.some(t=>t.title==='Alone'&&t.artist==='Alan Walker'));
assert.ok(artist.tracks.every(t=>t.artistId==='apple:US:1062085272'));
const album=await fullAlbum('apple:US:697194953');assert.equal(album.tracks.length,14);assert.equal(album.tracks[0].title,'One More Time');assert.equal(album.tracks.at(-1)?.title,'Too Long');
const song=await lookupTrack(album.tracks[0].id);assert.equal(song.title,'One More Time');assert.equal(song.albumId,album.album?.id);
console.log(JSON.stringify({artistFilter:artist.tracks.map(t=>t.title),fullAlbum:album.album?.title,tracks:album.tracks.length,restoredLookup:song.id}));
