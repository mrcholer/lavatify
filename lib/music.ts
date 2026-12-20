export type CatalogueProvider = 'deezer' | 'apple' | 'spotify';
export const catalogueNames = {deezer:'Deezer',apple:'Apple Music',spotify:'Spotify'};
export interface Track { id: string; title: string; artist: string; duration: number; artwork?: string; color: string; artistId?: string; albumId?: string; album?: string; isrc?: string; sourceUrl?: string; performers?: string[]; provider?:CatalogueProvider; }
export interface Artist { id: string; name: string; artwork?: string; sourceUrl?: string; provider?:CatalogueProvider; }
export interface Album { id: string; title: string; artist: string; artistId?: string; artwork?: string; year?: string; sourceUrl?: string; trackCount?:number; provider?:CatalogueProvider; }
export interface MusicPage { nextTracksOffset?: number; nextArtistsOffset?:number; nextAlbumsOffset?: number; unavailable?: ('songs' | 'artists' | 'albums')[]; unavailableSources?:CatalogueProvider[]; sources?:CatalogueProvider[]; spotifyConfigured?:boolean; notice?:string; }
export interface MusicResults extends MusicPage { tracks: Track[]; artists: Artist[]; albums: Album[]; featuredAlbums?:Album[]; }
export interface MusicDetail extends MusicPage { artist?: Artist; album?: Album; tracks: Track[]; albums: Album[]; }
export interface AlbumCollection { id: string; provider: 'deezer' | 'spotify' | 'apple'; title: string; artist: string; artwork?: string; sourceUrl: string; tracks: Track[]; kind?:'album'|'playlist'; completeness?:'complete'|'public-snapshot'; totalTracks?:number; notice?:string; }
export interface UserProfile { liked: Track[]; albums: AlbumCollection[]; config: { volume: number; shuffle: boolean; repeat: boolean }; updatedAt: number; }
export interface UserLibrary extends Omit<UserProfile, 'albums'> { albums: (Omit<AlbumCollection, 'tracks'> & { trackCount: number })[]; }
export interface QueueItem { priority?: boolean; id: string; track: Track; requestedBy: string; }
export interface Listener { id: string; name: string; avatar: string | null; }
export interface RoomSnapshot {
  mode: 'demo' | 'live'; name: string; dj: string | null; current: Track | null;
  queue: QueueItem[]; recent?: Track[]; listeners: Listener[]; playing: boolean; position: number;
  updatedAt: number; votes: string[]; volume: number; muted?: boolean; repeat: boolean; shuffle: boolean;
  activity: string[]; backend: string; playbackStatus?: 'idle' | 'connecting' | 'loading' | 'playing' | 'paused' | 'error';
  bot?: {id:string;name:string;avatar:string} | null;
}
export const catalogue: Track[] = [
  {id:'demo-1',title:'A softer kind of evening',artist:'Low Tide Club',duration:224000,color:'#8eaf83'},
  {id:'demo-2',title:'Night windows',artist:'Mira Sol',duration:198000,color:'#a296b1'},
  {id:'demo-3',title:'Golden hour, again',artist:'The Sunday People',duration:253000,color:'#d6a381'},
  {id:'demo-4',title:'Somewhere by the sea',artist:'Coastline',duration:207000,color:'#89a6b9'},
  {id:'demo-5',title:'Take the long way',artist:'Low Tide Club',duration:185000,color:'#728c73'},
  {id:'demo-6',title:'Blue apartment',artist:'Mira Sol',duration:231000,color:'#b3a0a7'},
];
export function formatTime(ms: number) { const s=Math.max(0,Math.floor(ms/1000)); return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`; }
export function skipThreshold(listeners: number) { return Math.max(1,Math.ceil(listeners/2)); }
export function roomKey(applicationId: string, guild: string, channel: string) { return `${applicationId}:${guild}:${channel}`; }
export function advanceQueue(snapshot: RoomSnapshot) {
  const i = snapshot.shuffle && !snapshot.queue[0]?.priority ? Math.floor(Math.random()*snapshot.queue.length) : 0;
  snapshot.current = snapshot.queue.splice(i,1)[0]?.track ?? null;
  snapshot.position=0; snapshot.updatedAt=Date.now(); snapshot.votes=[];
  if (!snapshot.current) snapshot.playing=false;
}

// Only confirmed starts are recorded. Repeats move a track to the top.
export function recordPlayed(state: RoomSnapshot, track: Track) {
  state.recent = [track, ...(state.recent ?? []).filter(item => item.id !== track.id)].slice(0, 12);
}
