import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Music2 } from '../lib/icons';
export function Artwork({ track, large = false, round = false }: { track: { id?: string; artwork?: string; color?: string; sourceUrl?:string } | null; large?: boolean; round?: boolean }) {
  const [attempts,setAttempts]=useState<Record<string,number>>({}),[retrying,setRetrying]=useState(false);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  useEffect(()=>{setAttempts({});setRetrying(false);return()=>{if(timer.current)clearTimeout(timer.current);timer.current=null}},[track?.id,track?.artwork,track?.sourceUrl]);
  // Saved tracks survive server restarts; recover their artwork by stable song ID.
  const country=track?.sourceUrl?.match(/^https:\/\/music\.apple\.com\/([a-z]{2})\//)?.[1]?.toUpperCase()||'US';
  const id=track?.id?.replace(/^apple-(\d+)$/,`apple-${country}-$1`);
  const fallback = id && /^(?:dz-|apple-[A-Z]{2}-|sp-)/.test(id) ? `/api/artwork?track=${encodeURIComponent(id)}` : undefined;
  const src = [track?.artwork, fallback].find(value => value && (attempts[value]||0)<3);
  const attempt=src?attempts[src]||0:0;
  const imageSrc=src&&attempt?`${src}${src.includes('?')?'&':'?'}retry=${attempt}`:src;
  function failed(){
    if(!src||timer.current)return;
    // An expired saved key should go straight to stable-ID recovery. Temporary
    // lookup failures get two retries instead of a permanently missing cover.
    if(src!==fallback){setAttempts(previous=>({...previous,[src]:3}));return;}
    setRetrying(true);
    timer.current=setTimeout(()=>{timer.current=null;setAttempts(previous=>({...previous,[src]:attempt+1}));setRetrying(false)},[600,1800,0][attempt]);
  }
  if (id && /^demo-[1-6]$/.test(id)) {
    const tile = Number(id.slice(-1)) - 1;
    return <div className={`artwork demo-cover ${large ? 'large' : ''}`} aria-hidden="true"
      style={{ backgroundPosition: `${(tile % 3) * 50}% ${Math.floor(tile / 3) * 100}%` }} />;
  }
  return <div className={`artwork ${large ? 'large' : ''} ${round ? 'round' : ''}`} style={{ '--art': track?.color || '#333' } as CSSProperties}>
    {src&&!retrying ? <img src={imageSrc} alt="" loading="lazy" onError={failed} /> : <Music2 aria-hidden="true" />}
  </div>;
}
