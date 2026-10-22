import { useSyncExternalStore } from 'react';
import type { RoomSnapshot } from './music';

export interface NowPlayingView {
  room: RoomSnapshot | null;
  connected: boolean;
  pending: boolean;
  dj: boolean;
  message: string;
  action: ((data: Record<string, unknown>) => Promise<boolean>) | null;
}
const empty: NowPlayingView = { room: null, connected: false, pending: false, dj: false, message: '', action: null };
let current = empty;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
// The full embed remains mounted in PiP. Share its existing room connection;
// a second WebSocket would duplicate room membership and playback actions.
export function publishNowPlaying(view: NowPlayingView | null) {
  current = view || empty;
  for (const listener of listeners) listener();
}
export function useNowPlaying() { return useSyncExternalStore(subscribe, () => current, () => empty); }
