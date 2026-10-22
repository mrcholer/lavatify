import { artworkSources, lookupTrack } from '../../../server/catalogue';
import {spotifyTrackArtwork} from '../../../server/spotify-artwork';
export const auth = false;
const images = new Map<string, { bytes: Uint8Array; type: string }>();
const pending = new Map<string,Promise<{bytes:Uint8Array;type:string}>>();
const missing=(status:number)=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  let key = params.get('key') || '';
  const songId = params.get('track');
  if (songId && /^(?:dz-[1-9]\d{0,15}|apple-[A-Z]{2}-[1-9]\d{0,15}|sp-(?:[A-Z]{2}-)?[A-Za-z0-9]{22})$/.test(songId)) {
    try {
      const spotify=songId.match(/^sp-(?:[A-Z]{2}-)?([A-Za-z0-9]{22})$/);
      const artwork=spotify?await spotifyTrackArtwork(spotify[1]):(await lookupTrack(songId)).artwork;
      key=artwork?new URL(artwork,'https://local.invalid').searchParams.get('key')||'':'';
    }catch { return missing(502); }
  }
  const source = artworkSources.get(key);
  if (!source || !/^[a-f0-9]{64}$/.test(key)) return missing(404);
  let image = images.get(key);
  if (!image) {
    try {
      let request=pending.get(key);
      if(!request){
        request=(async()=>{
          // Only server-registered CDN images. Redirects, SVG and oversized
          // payloads are rejected; this is not a client-controlled URL proxy.
          const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(8000) });
          const type = response.headers.get('content-type')?.split(';')[0] || '';
          if (!response.ok || !['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(type) || !response.body) throw Error('Artwork image is unavailable.');
          const reader = response.body.getReader(), chunks: Uint8Array[] = [];
          let size = 0;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 3_000_000) { await reader.cancel(); throw Error('Artwork image too large.'); }
            chunks.push(value);
          }
          const result = { bytes: new Uint8Array(Buffer.concat(chunks)), type };
          images.set(key, result);
          if (images.size > 150) images.delete(images.keys().next().value!);
          return result;
        })().finally(()=>pending.delete(key));
        pending.set(key,request);
      }
      image=await request;
    } catch { return missing(502); }
  }
  return new Response(image.bytes as BodyInit, { headers: { 'Content-Type': image.type, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' } });
}
