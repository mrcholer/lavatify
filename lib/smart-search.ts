import type { Album, Artist, MusicResults, Track } from './music';

// Preserve letters in non-Latin scripts while folding punctuation and accents.
export function normalizeSearch(input: string) {
  return input.toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '')
    .replace(/['’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}

// One insertion, deletion, substitution, or transposition. Do not guess short words.
function near(a: string, b: string) {
  if (a.length < 4 || b.length < 3 || Math.abs(a.length-b.length)>1) return false;
  let i=0;
  while (i<a.length && a[i]===b[i]) i++;
  if (a.length!==b.length) return a.length>b.length ? a.slice(i+1)===b.slice(i) : a.slice(i)===b.slice(i+1);
  return a.slice(i+1)===b.slice(i+1) ||
    (a[i]===b[i+1] && a[i+1]===b[i] && a.slice(i+2)===b.slice(i+2));
}

type Item = Track | Artist | Album;
export function score(query: string, item: Item) {
  const q=normalizeSearch(query);
  if (!q) return 0;
  const name=normalizeSearch('name' in item ? item.name : item.title);
  const artist='artist' in item ? normalizeSearch(item.artist) : '';
  if (q===name) return 100;
  if (q===name+' '+artist || q===artist+' '+name) return 98;
  if (q===artist) return 90;
  if (name.startsWith(q)) return 85;
  if (name.includes(q)) return 80;
  if (artist.includes(q)) return 75;
  const album='album' in item && item.album ? normalizeSearch(item.album) : '';
  const words=[name,artist,album].join(' ').split(' ').filter(Boolean);
  let fuzzy=false;
  for (const term of q.split(' ')) {
    if (words.some(word=>word.startsWith(term))) continue;
    if (!words.some(word=>near(term,word))) return 0;
    fuzzy=true;
  }
  return fuzzy?40:70;
}

export function ranked<T extends Item>(query: string, items: T[], matchesOnly=false): T[] {
  if(!query.trim()) return items;
  return items.map(item=>({item,value:score(query,item)}))
    .filter(row=>!matchesOnly||row.value>0)
    .sort((a,b)=>b.value-a.value).map(row=>row.item);
}

function recordingKey(track: Track) {
  return track.isrc && track.isrc.toUpperCase()+'|'+normalizeSearch(track.title);
}

// A provider may return the queued recording under a different catalogue ID.
export function sameSong(track: Track, other?: Track | null) {
  if (!other) return false;
  if (track.id===other.id) return true;
  return !!track.isrc && !!other.isrc && recordingKey(track)===recordingKey(other);
}

export function uniqueSongs(songs: Track[]) {
  const ids=new Set<string>(), recordings=new Set<string>();
  return songs.filter(track=>{
    const recording=recordingKey(track);
    if (ids.has(track.id) || (recording && recordings.has(recording))) return false;
    ids.add(track.id);
    if(recording) recordings.add(recording);
    return true;
  });
}

export function topResult(query: string, result: MusicResults) {
  const items=[result.tracks[0],result.artists[0],result.albums[0]].filter(Boolean);
  return items.sort((a,b)=>score(query,b)-score(query,a))[0] as Item|undefined;
}

// Offer one unambiguous spelling from the results, without overriding the input.
export function correctionFor(query: string, result: MusicResults) {
  const q=normalizeSearch(query);
  if (q.length<4) return;
  const labels=new Set<string>();
  for (const item of [...result.artists,...result.tracks,...result.albums]) {
    if (score(q,item)>=70) return;
    if ('name' in item) labels.add(item.name);
    else {
      labels.add(item.title);
      labels.add(item.artist);
    }
  }
  let candidate: string | undefined;
  for (const label of labels) {
    const name=normalizeSearch(label);
    if (!near(q,name)) continue;
    if (candidate && normalizeSearch(candidate)!==name) return;
    candidate=label;
  }
  return candidate;
}

export function rememberSearch(terms: string[], query: string) {
  const label=query.trim().slice(0,100);
  const key=normalizeSearch(label);
  if (!key || /https?:|:\/\//i.test(label)) return terms;
  return [label,...terms.filter(term=>normalizeSearch(term)!==key)].slice(0,8);
}
