import {test} from 'node:test';
import assert from 'node:assert/strict';
import {albumLink,importAlbum} from '../server/album-import';
test('public canonical album and Spotify playlist links are accepted',()=>{
 assert.equal(albumLink('https://open.spotify.com/intl-fr/album/2noRn2Aes5aoNVsU6iWThc?si=test').provider,'spotify');
 assert.equal(albumLink('https://www.deezer.com/en/album/302127').id,'302127');
 assert.equal(albumLink('https://music.apple.com/us/album/discovery/697194953').provider,'apple');
 const playlist=albumLink('https://open.spotify.com/playlist/2WtI7A6rrigEJNkv2kiQBm?si=3161ae656ead4ec2');assert.equal(playlist.kind,'playlist');assert.equal(playlist.url,'https://open.spotify.com/playlist/2WtI7A6rrigEJNkv2kiQBm');
 for(const url of ['http://open.spotify.com/album/2noRn2Aes5aoNVsU6iWThc','https://open.spotify.com.evil.test/album/2noRn2Aes5aoNVsU6iWThc','https://127.0.0.1/album/12','https://open.spotify.com/track/2noRn2Aes5aoNVsU6iWThc','https://spotify.link/short','https://open.spotify.com/playlist/../../private','https://music.apple.com/us/album/discovery/697194953?i=123','https://user:secret@open.spotify.com/album/2noRn2Aes5aoNVsU6iWThc'])assert.throws(()=>albumLink(url));
});
test('Spotify import reads ordered full-song metadata without preview URLs',async()=>{
 const previous=globalThis.fetch;
 const entity={type:'album',uri:'spotify:album:2noRn2Aes5aoNVsU6iWThc',name:'Discovery',subtitle:'Daft Punk',trackList:[{entityType:'track',uri:'spotify:track:0DiWol3AO6WpXZgp0goxAV',title:'One More Time',subtitle:'Daft Punk',duration:320357,audioPreview:{url:'preview-secret'}}]};
 let requestId='2noRn2Aes5aoNVsU6iWThc';globalThis.fetch=async(input)=>{assert.equal(String(input),`https://open.spotify.com/embed/album/${requestId}`);return new Response(`<script id="__NEXT_DATA__">${JSON.stringify({props:{pageProps:{state:{data:{entity}}}}})}</script>`)};
 try{const album=await importAlbum('https://open.spotify.com/album/2noRn2Aes5aoNVsU6iWThc');assert.equal(album.tracks[0].duration,320357);assert.equal(album.tracks[0].artist,'Daft Punk');assert.equal(JSON.stringify(album).includes('preview-secret'),false);
 requestId='Z'.repeat(22);entity.uri=`spotify:album:${requestId}`;entity.trackList=[];await assert.rejects(importAlbum(`https://open.spotify.com/album/${requestId}`),/readable/);
 }finally{globalThis.fetch=previous}
});
test('Apple album imports sort discs/tracks and reject incomplete lists',async()=>{
 const previous=globalThis.fetch;
 const data={results:[{wrapperType:'collection',collectionType:'Album',collectionId:12,collectionName:'Album',artistName:'Artist',trackCount:2},{kind:'song',collectionId:12,trackId:2,trackName:'Second',artistName:'Artist',trackTimeMillis:180000,discNumber:1,trackNumber:2},{kind:'song',collectionId:12,trackId:1,trackName:'First',artistName:'Artist',trackTimeMillis:180000,discNumber:1,trackNumber:1}]};
 globalThis.fetch=async(input)=>{assert.ok(String(input).includes('country=FR'));return Response.json(data)};
 try{const album=await importAlbum('https://music.apple.com/fr/album/album/12');assert.deepEqual(album.tracks.map(t=>t.title),['First','Second']);assert.deepEqual(album.tracks.map(t=>t.id),['apple-FR-1','apple-FR-2']);data.results.pop();await assert.rejects(importAlbum('https://music.apple.com/fr/album/album/12'),/every track/)}finally{globalThis.fetch=previous}
});
