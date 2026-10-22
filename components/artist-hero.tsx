import type { Artist, Track } from '../lib/music';
import { catalogueNames } from '../lib/music';
import { Play, ChevronRight } from '../lib/icons';
import { Artwork } from './artwork';

type Props = {
  artist: Artist;
  firstSong?: Track;
  songCount: number;
  releaseCount: number;
  disabled: boolean;
  onPlay?: (track: Track) => void;
  onReleases: () => void;
};

export function ArtistHero({ artist, firstSong, songCount, releaseCount, disabled, onPlay, onReleases }: Props) {
  return <header className="artist-hero">
    <div className="artist-backdrop" aria-hidden="true"><Artwork track={artist} large /></div>
    <div className="artist-hero-content">
      <div className="artist-identity">
        <p className="artist-kind">Artist</p>
        <h1 dir="auto">{artist.name}</h1>
        <div className="artist-actions">
          <button className="primary-button" disabled={disabled || !firstSong || !onPlay} title={firstSong ? `Play ${firstSong.title}` : 'No songs loaded'} onClick={() => { if (firstSong) onPlay?.(firstSong); }}><Play />Play first song</button>
          <button className="secondary-button" disabled={!releaseCount} onClick={onReleases}>Explore releases <ChevronRight /></button>
        </div>
      </div>
      <aside className="artist-summary" aria-label="Artist information">
        <h3>Songs & releases</h3>
        <p>{songCount} {songCount === 1 ? 'song' : 'songs'} loaded</p>
        <p>{releaseCount} {releaseCount === 1 ? 'release' : 'releases'} loaded</p>
        {artist.sourceUrl && <a href={artist.sourceUrl} target="_blank" rel="noreferrer">View on {catalogueNames[artist.provider || 'deezer']} <span aria-hidden="true">↗</span></a>}
      </aside>
    </div>
  </header>;
}
