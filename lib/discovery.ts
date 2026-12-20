import { catalogue } from './music';

export const moods = [
  { name: 'Deep focus', query: 'lofi', cover: 'demo-6', tracks: ['demo-6', 'demo-1'] },
  { name: 'Road trip', query: 'indie rock', cover: 'demo-5', tracks: ['demo-5', 'demo-3'] },
  { name: 'After hours', query: 'late night jazz', cover: 'demo-2', tracks: ['demo-2', 'demo-4'] },
];

export function demoMatches(query: string) {
  const term = query.trim().toLowerCase();
  const mood = moods.find(m => m.query === term || m.name.toLowerCase() === term);
  return catalogue.filter(track => mood ? mood.tracks.includes(track.id) :
    [track.title, track.artist].some(value => value.toLowerCase().includes(term)));
}
