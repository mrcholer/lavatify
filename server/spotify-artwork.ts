import {registerArtwork} from './catalogue-store';
import {spotifyPublic} from './spotify-public';

const root=globalThis as typeof globalThis & {lavatifySpotifyArtwork?:{
  cache:Map<string,{artwork:string;expires:number}>;pending:Map<string,Promise<string|undefined>>;
  active:number;waiting:(()=>void)[];
}};
const store:NonNullable<typeof root.lavatifySpotifyArtwork>=root.lavatifySpotifyArtwork??={cache:new Map(),pending:new Map(),active:0,waiting:[]};
async function slot(){
  if(store.active>=8)await new Promise<void>(resolve=>store.waiting.push(resolve));
  else store.active++;
  return ()=>{const next=store.waiting.shift();if(next)next();else store.active--};
}
export async function spotifyTrackArtwork(id:string):Promise<string|undefined>{
  if(!/^[A-Za-z0-9]{22}$/.test(id))throw Error('Invalid Spotify track.');
  const cached=store.cache.get(id);if(cached&&cached.expires>Date.now())return cached.artwork;
  const pending=store.pending.get(id);if(pending)return pending;
  if(store.pending.size>=200)throw Error('Artwork lookup is busy.');
  const request=(async()=>{
    const release=await slot();
    try{
      let artwork:string|undefined;
      try{
        // Spotify's public oEmbed endpoint supplies the exact track's thumbnail
        // without downloading/parsing a full player or requiring audio metadata.
        const url=new URL('https://open.spotify.com/oembed');url.searchParams.set('url',`https://open.spotify.com/track/${id}`);
        const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(8000)});
        if(!response.ok||!response.body)throw Error('Spotify artwork is unavailable.');
        const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
        try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>64000)throw Error('Artwork metadata too large.');chunks.push(value)}}finally{await reader.cancel().catch(()=>{})}
        const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if(data.provider_name==='Spotify'&&data.type==='rich'&&typeof data.html==='string'&&data.html.includes(`https://open.spotify.com/embed/track/${id}`))artwork=registerArtwork(data.thumbnail_url);
      }catch{/* Exact-ID public player metadata is a second source of the cover. */}
      if(!artwork)artwork=(await spotifyPublic('track',id)).artwork;
      if(artwork){store.cache.set(id,{artwork,expires:Date.now()+86400000});if(store.cache.size>2000)store.cache.delete(store.cache.keys().next().value!)}
      return artwork;
    }finally{release()}
  })().finally(()=>store.pending.delete(id));store.pending.set(id,request);return request;
}
