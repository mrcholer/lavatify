import { useEffect, useState } from 'react';
import { moods } from '../lib/discovery';
import { ArrowUpRight } from '../lib/icons';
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
    <div className="section-heading">
      <h2 id="discovery-heading">Discover</h2>
      <button onClick={() => onSearch()}>Browse <ArrowUpRight/></button>
    </div>
    <div className="mood-picks">
      {moods.map(mood => <button className="mood-pick" key={mood.query} onClick={() => onSearch(mood.query)}>
        <Artwork track={{ id: mood.cover }} />
        <span><strong>{mood.name}</strong><small>{mood.query}</small></span>
        <ArrowUpRight/>
      </button>)}
    </div>
    {(loading || albums.length > 0) && <div className="discovery-albums" aria-busy={loading}>
      {loading ? <span className="muted">Loading albums…</span> : albums.map(album =>
        <button className="discovery-album" key={album.id} onClick={() => onAlbum(album.id)} aria-label={`Explore ${album.title}`}>
          <Artwork track={album} large /><strong dir="auto">{album.title}</strong><span dir="auto">{album.artist}</span>
        </button>)}
    </div>}
  </section>;
}
