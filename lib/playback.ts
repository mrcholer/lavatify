import type { Track as Recording } from 'shoukaku';
import type { Track } from './music';

// Only recording-specific failures may be skipped automatically. Connection,
// permission and node configuration failures must leave the queue available.
export class RecordingUnavailableError extends Error {}

// A separate session for each requested song prevents late events from a
// replaced recording from stopping/recovering the DJ's newer selection.
export class PlaybackSession {
  readonly id = crypto.randomUUID();
  readonly tried = new Set<string>();
  recording: Recording | null = null;
  attempt = '';
  position: number;
  lastAdvanceAt = Date.now();
  paused = false;
  youtubeLoginRequired = false;
  youtubeClientRejected = false;
  youtubeCipherRequired = false;
  phase: 'loading' | 'playing' | 'interrupted' | 'ended' | 'failed' = 'loading';
  constructor(readonly song: Track, readonly candidates: Recording[], position = 0) { this.position = position; }
  next() {
    const remaining = this.candidates.filter(t => !this.tried.has(t.encoded));
    // Cross-source recovery matters: three YouTube videos can all fail for the
    // same node-side reason. Keep an equally matched SoundCloud alternative.
    const next = remaining.find(t => t.info.sourceName !== this.recording?.info.sourceName) || remaining[0];
    if (!next) { this.phase = 'failed'; return null; }
    this.tried.add(next.encoded); this.recording = next;
    this.attempt = crypto.randomUUID(); this.phase = 'loading';
    return next;
  }
  matches(track: Recording | undefined) {
    if (!track || !this.recording) return false;
    const data = (track as Recording & { userData?: { lavatifyAttempt?: string } }).userData;
    if (data?.lavatifyAttempt && data.lavatifyAttempt !== this.attempt) return false;
    if (track.encoded === this.recording.encoded) return true;
    // Lavalink serializes the current position into encoded tracks returned by
    // events and REST. A finished/seeked recording is not byte-identical to the
    // search result. Require our attempt tag and the stable source identity so
    // late events for a previous play of the same song cannot consume its queue.
    return data?.lavatifyAttempt === this.attempt
      && !!track.info.identifier && !!track.info.sourceName
      && track.info.identifier === this.recording.info.identifier
      && track.info.sourceName === this.recording.info.sourceName;
  }
  interrupt() {
    if (this.phase !== 'playing') return false;
    this.phase = 'interrupted'; return true;
  }
  update(position: number) {
    if(!Number.isFinite(position)||position<0)return;
    if(position!==this.position)this.lastAdvanceAt=Date.now();
    this.position=position;
  }
  finishedEarly(endPosition = this.position) {
    const length = this.recording?.info.length || this.song.duration;
    const confirmed = Number.isFinite(endPosition) ? Math.max(this.position, endPosition) : this.position;
    return length - confirmed > Math.max(10000, length * .08);
  }
}

export function selectRecordings(candidates: Recording[], limit = 5) {
  const unique = [...new Map(candidates.map(t => [t.info.uri || `${t.info.sourceName}:${t.info.identifier}`, t])).values()];
  const first = unique[0]; if (!first) return [];
  const other = unique.find(t => t.info.sourceName !== first.info.sourceName);
  return [first, ...(other ? [other] : []), ...unique.filter(t => t !== first && t !== other)].slice(0, limit);
}

export function safeDiagnostic(value: unknown) {
  let text = typeof value === 'string' ? value : '';
  for (const name of ['LAVALINK_PASSWORD','LUDICORD_DISCORD_BOT_TOKEN','LUDICORD_DISCORD_CLIENT_SECRET','LUDICORD_SESSION_SECRET']) {
    const secret = process.env[name]; if (secret) text = text.split(secret).join('[redacted]');
  }
  try {
    const tokens=JSON.parse(process.env.LAVATIFY_EXTRA_BOT_TOKENS||'[]');
    if(Array.isArray(tokens))for(const token of tokens)if(typeof token==='string'&&token)text=text.split(token).join('[redacted]');
  }catch{/* Malformed configuration is reported without echoing its values. */}
  return text.replace(/^\s*at\s+[^\r\n]+/gm,'').replace(/https?:\/\/\S+/g, '[url]').replace(/[\r\n]+/g, ' ').slice(0, 1200);
}
