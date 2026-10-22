import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { AlbumCollection, Track, UserProfile, UserLibrary } from '../lib/music';
import { artworkSources, registerArtwork } from './catalogue';

type Document = { version: 1; users: Record<string, UserProfile>; artwork: Record<string,string> };
const fresh = ():UserProfile => ({liked:[],albums:[],config:{volume:65,shuffle:false,repeat:false},updatedAt:Date.now()});
export function library(profile:UserProfile):UserLibrary {return {...profile,albums:profile.albums.map(({tracks,...album})=>({...album,trackCount:tracks.length}))};}
export class UserStore {
  private document:Document = {version:1,users:{},artwork:{}};
  private loaded:Promise<void>|null = null;
  private pending:Promise<unknown> = Promise.resolve();
  constructor(readonly filename = resolve('data/users.json')) {}
  private async load() {
    this.loaded ??= (async()=>{
      try {
        const data=JSON.parse(await readFile(this.filename,'utf8'));
        if(data.version!==1||!data.users||typeof data.users!=='object'||Array.isArray(data.users))throw new Error('Invalid account data.');
        for(const profile of Object.values(data.users) as UserProfile[])if(!Array.isArray(profile.liked)||!Array.isArray(profile.albums)||!profile.config||!Number.isFinite(profile.config.volume))throw new Error('Invalid account data.');
        this.document=data;
        for(const url of Object.values(data.artwork||{}))registerArtwork(url);
      }catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw new Error('Account data could not be read. Existing data was preserved.');}
    })();
    await this.loaded;
  }
  private identity(id:string) { if(!/^[A-Za-z0-9_-]{1,64}$/.test(id)||['__proto__','constructor','prototype'].includes(id))throw new Error('Invalid account.'); }
  async get(id:string) {
    this.identity(id);await this.load();await this.pending;
    const profile=Object.hasOwn(this.document.users,id)?this.document.users[id]:fresh();
    for(const item of [...profile.liked,...profile.albums,...profile.albums.flatMap(a=>a.tracks)]){
      const key=item.artwork?.match(/^\/api\/artwork\?key=([a-f0-9]{64})$/)?.[1];if(key&&this.document.artwork?.[key])registerArtwork(this.document.artwork[key]);
    }
    return structuredClone(profile);
  }
  private async update(id:string,change:(profile:UserProfile)=>void) {
    this.identity(id);await this.load();
    const run=this.pending.then(async()=>{
      const profile=structuredClone(Object.hasOwn(this.document.users,id)?this.document.users[id]:fresh());change(profile);profile.updatedAt=Date.now();
      const document={...this.document,users:{...this.document.users,[id]:profile},artwork:{...this.document.artwork}};
      // Keep artwork registrations durable across server restarts, without
      // storing any account tokens, bot secrets or encoded audio recordings.
      for(const user of Object.values(document.users))for(const item of [...user.liked,...user.albums,...user.albums.flatMap(a=>a.tracks)]){
        const key=item.artwork?.match(/^\/api\/artwork\?key=([a-f0-9]{64})$/)?.[1];
        const url=key&&artworkSources.get(key);if(key&&url)document.artwork[key]=url;
      }
      await mkdir(dirname(this.filename),{recursive:true});
      const temporary=`${this.filename}.${process.pid}.${crypto.randomUUID()}.tmp`;
      await writeFile(temporary,JSON.stringify(document,null,2),{encoding:'utf8',mode:0o600});
      await rename(temporary,this.filename);
      this.document=document;
      return structuredClone(profile);
    });this.pending=run.catch(()=>{});return run;
  }
  async like(id:string,track:Track,liked:boolean) {return this.update(id,p=>{p.liked=p.liked.filter(t=>t.id!==track.id);if(liked){if(p.liked.length>=500)throw new Error('You can save up to 500 liked songs.');p.liked.unshift(track);}});}
  async mergeLikes(id:string,tracks:Track[]){return this.update(id,p=>{p.liked=[...new Map([...p.liked,...tracks].map(t=>[t.id,t])).values()];if(p.liked.length>500)throw new Error('You can save up to 500 liked songs.');});}
  async config(id:string,values:Partial<UserProfile['config']>) {return this.update(id,p=>{
    if(values.volume!==undefined&&(!Number.isInteger(values.volume)||values.volume<0||values.volume>100))throw new Error('Invalid volume.');
    if(values.shuffle!==undefined&&typeof values.shuffle!=='boolean'||values.repeat!==undefined&&typeof values.repeat!=='boolean')throw new Error('Invalid playback preference.');
    p.config={...p.config,...values};
  });}
  async saveAlbum(id:string,album:AlbumCollection) {return this.update(id,p=>{p.albums=p.albums.filter(a=>a.id!==album.id);if(p.albums.length>=50)throw new Error('You can save up to 50 imported albums and playlists.');p.albums.unshift(album);});}
  async removeAlbum(id:string,albumId:string) {return this.update(id,p=>{p.albums=p.albums.filter(a=>a.id!==albumId)});}
}
const root=globalThis as typeof globalThis & {lavatifyUsers?:UserStore};
export const users=root.lavatifyUsers??=new UserStore();
