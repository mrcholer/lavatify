import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {UserStore,library} from '../server/users';
import {catalogue} from './music';
async function store(){return new UserStore(join(await mkdtemp(join(tmpdir(),'lavatify-accounts-')),'users.json'))}
test('likes and preferences survive reload and remain isolated by account',async()=>{
 const s=await store();await s.like('100',catalogue[0],true);await s.config('100',{volume:0,shuffle:true,repeat:true});
 const reloaded=new UserStore(s.filename),p=await reloaded.get('100');
 assert.equal(p.liked[0].id,'demo-1');assert.deepEqual(p.config,{volume:0,shuffle:true,repeat:true});assert.equal((await reloaded.get('200')).liked.length,0);
 p.liked=[];assert.equal((await reloaded.get('100')).liked.length,1);
});
test('concurrent likes and volume writes preserve every change',async()=>{
 const s=await store();await Promise.all([s.like('100',catalogue[0],true),s.like('100',catalogue[1],true),s.config('100',{volume:42})]);
 const p=await new UserStore(s.filename).get('100');assert.equal(p.liked.length,2);assert.equal(p.config.volume,42);
 await s.like('100',catalogue[0],false);assert.deepEqual((await s.get('100')).liked.map(t=>t.id),['demo-2']);
});
test('saved albums persist full metadata while client libraries use summaries',async()=>{
 const s=await store(),album={id:'spotify:test',provider:'spotify' as const,title:'An album',artist:'An artist',sourceUrl:'https://open.spotify.com/album/test',tracks:catalogue.slice(0,3)};
 await s.saveAlbum('100',album);await s.saveAlbum('100',album);
 const p=await new UserStore(s.filename).get('100');assert.equal(p.albums.length,1);assert.equal(p.albums[0].tracks.length,3);
 const summary=library(p);assert.equal(summary.albums[0].trackCount,3);assert.equal('tracks' in summary.albums[0],false);
 await s.removeAlbum('100',album.id);assert.equal((await s.get('100')).albums.length,0);
});
test('corrupt storage is never silently overwritten; invalid preferences rejected',async()=>{
 const s=await store();await writeFile(s.filename,'broken');await assert.rejects(s.like('100',catalogue[0],true),/preserved/);assert.equal(await readFile(s.filename,'utf8'),'broken');
 const clean=await store();await assert.rejects(clean.config('100',{volume:101}),/volume/);await assert.rejects(clean.get('__proto__'),/account/);
});
