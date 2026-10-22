import { useEffect, useState } from 'react';
import { ArrowUpRight, Disc3, Headphones, Search } from '../lib/icons';
import type { Album, MusicResults } from '../lib/music';
import { Artwork } from './artwork';

let cached: { albums: Album[]; until: number } | null = null;
let request: Promise<Album[]> | null = null;
function discover() {
  if (cached && cached.until > Date.now()) return Promise.resolve(cached.albums);
  if (request) return request;
  request = fetch('/api/search').then(async response => {
    if (!response.ok) throw new Error('Discovery unavailable');
    const data = await response.json() as MusicResults;
    const albums = (data.featuredAlbums?.length ? data.featuredAlbums : data.albums || []).slice(0, 2);
    if (albums.length) cached = { albums, until: Date.now() + 300000 };
    return albums;
  }).finally(() => { request = null; });
  return request;
}

export function RoomDiscovery({ onAlbum, onSearch }: { onAlbum: (id: string) => void; onSearch: (query?: string) => void }) {
  const [albums, setAlbums] = useState<Album[]>(() => cached?.albums || []);
  const [loading, setLoading] = useState(() => !cached);
  useEffect(() => {
    let active = true;
    void discover().then(albums => { if (active) setAlbums(albums); })
      .catch(() => { /* The search shortcut remains available during catalogue outages. */ })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  return <section className="room-discovery" aria-labelledby="discovery-heading">
    <div className="section-heading"><h2 id="discovery-heading">Something to put on</h2><button onClick={() => onSearch()}>Explore music <ArrowUpRight /></button></div>
    <div className="discovery-layout">
      <div className="discovery-albums" aria-busy={loading}>
        {loading ? [0, 1].map(i => <div className="discovery-skeleton" key={i} aria-hidden="true"><div /><span /><span /></div>) : albums.length ? albums.map(album =>
          <button className="discovery-album" key={album.id} onClick={() => onAlbum(album.id)} aria-label={`Explore ${album.title}`}>
            <Artwork track={album} large /><span className="discovery-album-copy"><small>{album.trackCount ? `${album.trackCount} songs` : 'Album'}</small><strong dir="auto">{album.title}</strong><span dir="auto">{album.artist}</span></span><ArrowUpRight />
          </button>) : <div className="discovery-unavailable"><Disc3 /><strong>More music is a search away.</strong><span>Find an artist, song, or album for the room.</span><button className="text-link" onClick={() => onSearch()}>Browse music <ArrowUpRight /></button></div>}
      </div>
      <div className="discovery-shortcuts"><h3>Find your sound</h3>
        <button className="discovery-pick focus-pick" onClick={() => onSearch('Lofi Girl')}><Headphones aria-hidden="true"/><span><strong>Slow things down</strong><span>Lofi Girl & mellow beats</span></span><ArrowUpRight /></button>
        <button className="discovery-pick search-pick" onClick={() => onSearch('jazz')}><Disc3 aria-hidden="true"/><span><strong>After hours</strong><span>Find late-night jazz</span></span><ArrowUpRight /></button>
        <button className="discovery-pick" onClick={() => onSearch('dance')}><Search aria-hidden="true"/><span><strong>Turn it up</strong><span>Dance & electronic</span></span><ArrowUpRight/></button>
        <p>Everyone can add a request. The room DJ keeps things moving.</p>
      </div>
    </div>
  </section>;
}
