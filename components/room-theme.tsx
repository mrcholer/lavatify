import { useEffect, useState, type CSSProperties } from 'react';
import { Palette } from '../lib/icons';
import type { Track } from '../lib/music';

const themes = { Classic: '#1ed760', Artwork: '', Midnight: '#c2a4ff', Sunset: '#ffae91', Aurora: '#72e8c2', Ocean: '#86d0ff' };
export type Theme = keyof typeof themes;
const key = 'lavatify:appearance';

function preferredTheme(): Theme {
  try {
    const saved = localStorage.getItem(key);
    if (saved && Object.hasOwn(themes, saved)) return saved as Theme;
  } catch { /* Storage may be unavailable in embedded contexts. */ }
  return 'Classic';
}

// Find a colorful midtone in the artwork, then normalize its lightness for dark UI.
function sample(image: HTMLImageElement, tile: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 16;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  if (tile < 0) ctx.drawImage(image, 0, 0, 16, 16);
  else {
    const w = image.naturalWidth / 3, h = image.naturalHeight / 2;
    ctx.drawImage(image, (tile % 3)*w, Math.floor(tile/3)*h, w, h, 0, 0, 16, 16);
  }
  const pixels = ctx.getImageData(0, 0, 16, 16).data;
  const bins = new Array<number>(24).fill(0);
  for (let i=0; i<pixels.length; i+=4) {
    const r=pixels[i], g=pixels[i+1], b=pixels[i+2];
    const max=Math.max(r,g,b), min=Math.min(r,g,b), range=max-min;
    if (range < 28 || max < 80 || pixels[i+3]<128) continue;
    const hue = max===r ? (g-b)/range : max===g ? 2+(b-r)/range : 4+(r-g)/range;
    bins[(Math.round(hue*4)+24)%24] += range;
  }
  const best = Math.max(...bins);
  if (best > 0) return `hsl(${bins.indexOf(best)*15} 88% 78%)`;
}

export function useRoomTheme(track: Track | null) {
  const [theme, setTheme] = useState<Theme>(preferredTheme);
  const [sampled, setSampled] = useState<{source:string; color:string}>();
  const id = track?.id ?? '';
  const tile = /^demo-[1-6]$/.test(id) ? Number(id.slice(-1))-1 : -1;
  const url = tile >= 0 ? '/covers.webp' : track?.artwork;
  const source = url + ':' + tile;
  useEffect(()=>{
    if (!url || theme !== 'Artwork' || !url.startsWith('/') || url.startsWith('//')) return;
    const image = new Image();
    image.onload = () => {
      const color = sample(image,tile);
      if (color) setSampled({source, color});
    };
    image.src = url;
    return ()=>{ image.onload = null; };
  }, [url, tile, source, theme]);
  const color = themes[theme] || (sampled?.source===source ? sampled.color : themes.Midnight);
  const style = { '--accent': color } as CSSProperties;
  const picker = <label className="theme-picker"><Palette/>
    <select aria-label="Color theme" value={theme} onChange={event=>{
      const value = event.target.value as Theme;
      setTheme(value);
      try { localStorage.setItem(key,value); } catch { /* Keep the choice for this session. */ }
    }}>
      {Object.keys(themes).map(name=><option key={name} value={name}>{name}</option>)}
    </select>
  </label>;
  return { style, picker };
}
