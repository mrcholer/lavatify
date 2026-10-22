import type { Track } from './music';
export interface Recording { title: string; author: string; length: number; isStream: boolean; isrc?: string | null; identifier?: string; uri?: string; }
// SoundCloud can report the full song duration while its actual identifier
// points at a ~30-second preview. Duration checks alone cannot catch this.
export function isPreviewRecording(recording: Pick<Recording,'identifier'|'uri'>) {
  return [recording.identifier,recording.uri].some(value=>typeof value==='string'&&/(?:\/preview(?:\/|\.|\?|$)|[?&](?:preview|is_preview)=true)/i.test(value));
}
const words = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\([^)]*\bfeat\.?[^)]*\)/g, '').replace(/\bfeat\.?\s+.*$/g, '').replace(/\b(official|audio|video|lyrics|topic|radio edit|vevo)\b/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const compactArtist = (text: string) => words(text.replace(/(?:\s*[-–]\s*Topic|\s*VEVO|\s+Official(?:\s+Channel)?)$/i, '')).replace(/\s/g, '');
const alternateVersions = /\b(cover|remix|karaoke|sped\s*up|slowed|reaction|podcast|tribute|instrumental|acoustic|live|nightcore|mashup|bootleg|hardstyle|remaster(?:ed)?|re[- ]?record(?:ed|ing)?|female version|piano version)\b/gi;
function versions(title: string) { return new Set((title.match(alternateVersions) || []).map(v => v.toLowerCase().replace(/[\s-]+/g, ''))); }
function feature(title: string) { const credit=title.match(/\b(?:feat\.?|ft\.?|featuring)\s+([^()[\]]+)|[\[(]with\s+([^()[\]]+)/i);return words(credit?.[1] || credit?.[2] || ''); }
function titleKey(title: string, artists: string[]) {
  let value = title.replace(/[\[(](?:official[^)\]]*|audio|lyrics?[^)\]]*|music video|visualizer[^)\]]*|from [^)\]]*|spider-man[^)\]]*)[\])]/gi,' ')
    .replace(/[\[(]with\s+[^)\]]*[\])]/gi,' ').replace(/\b(?:official\s+)?music\s+video\b/gi,' ').replace(/\b(?:feat\.?|ft\.?|featuring)\s+.*$/i,'');
  const pieces = value.split(/\s+[-–—]\s+/);
  if (pieces.length > 1 && artists.some(a => sameRecordingArtist(a,pieces[0]))) pieces.shift();
  if (pieces.length > 1 && artists.some(a => sameRecordingArtist(a,pieces.at(-1)!))) pieces.pop();
  value = words(pieces.join(' '));
  for (const artist of artists) {
    const prefix = words(artist);
    if (prefix && value.startsWith(prefix+' ')) { value = value.slice(prefix.length+1); break; }
  }
  return value;
}
export function sameRecordingArtist(artist: string, author: string) {
  const expected = compactArtist(artist), actual = compactArtist(author);
  if (!expected || !actual) return false;
  return actual === expected || author.split(/\s*(?:,|&|\band\b|\bx\b)\s*/i).some(name => compactArtist(name) === expected);
}
export function recordingScore(song: Track, recording: Recording) {
  const durationTolerance=song.duration<45000?Math.max(3000,song.duration*.12):Math.max(20000,song.duration*.12);
  // Real albums can contain short intros/interludes. Their catalogue duration
  // must match; a 30-second preview of a three-minute song still fails.
  if (isPreviewRecording(recording) || recording.isStream || recording.length <= 0 || Math.abs(recording.length - song.duration) > durationTolerance) return 0;
  const requestedVersions = versions(song.title), candidateVersions = versions(recording.title);
  if ([...candidateVersions].some(v => !requestedVersions.has(v)) || [...requestedVersions].some(v => !candidateVersions.has(v))) return 0;
  if (song.isrc && recording.isrc) return song.isrc.toUpperCase() === recording.isrc.toUpperCase() ? 1 : 0;
  const artists = [...new Set([song.artist,...(song.performers || [])])];
  const requestedFeature = feature(song.title), candidateFeature = feature(recording.title);
  const officialFeature = (name: string) => !!name && !!song.performers?.length && name.split(/\s+(?:and|x)\s+|[, &]+/).filter(Boolean).every(part => artists.some(a => words(a).split(' ').includes(part)));
  if (requestedFeature !== candidateFeature) {
    if (requestedFeature && candidateFeature) return 0;
    if (requestedFeature && !words(`${recording.title} ${recording.author}`).includes(requestedFeature)) return 0;
    if (!requestedFeature && !officialFeature(candidateFeature)) return 0;
  }
  // A title containing "Imagine Dragons" is not artist evidence: tribute,
  // karaoke and fan uploads routinely include the original performer's name.
  if (!artists.some(artist => sameRecordingArtist(artist, recording.author))) return 0;
  const title = titleKey(song.title,artists), candidate = titleKey(recording.title,artists);
  // Exact normalized title protects Alone from being replaced by Better Off
  // (Alone, Pt. III). Duration and a shared word cannot establish song identity.
  return title && title === candidate ? .9 + .1 * (1 - Math.abs(recording.length - song.duration) / song.duration) : 0;
}
