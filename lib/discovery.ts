import { catalogue } from './music';
import { normalizeSearch, ranked } from './smart-search';

export const moods = [
  { name:'Deep focus', query:'lofi', genre:'Lo-fi & chill', color:'#ffc881', tracks:['demo-6','demo-1'], cover:'demo-6' },
  { name:'Road trip', query:'indie rock', genre:'Indie rock', color:'#8dddff', tracks:['demo-5','demo-3'], cover:'demo-5' },
  { name:'After hours', query:'late night jazz', genre:'Late-night jazz', color:'#ff94c2', tracks:['demo-2','demo-4'], cover:'demo-2' },
  { name:'Club lights', query:'electronic', genre:'Electronic', color:'#cba2ff', tracks:['demo-2','demo-6'], cover:'demo-2' },
  { name:'On repeat', query:'hip hop', genre:'Hip-hop', color:'#d4f861', tracks:['demo-4','demo-5'], cover:'demo-4' },
  { name:'Pop pulse', query:'pop', genre:'Pop', color:'#9aaeff', tracks:['demo-1','demo-3'], cover:'demo-3' },
];

export function moodFor(query:string) {
  const term=normalizeSearch(query);
  return moods.find(m=>[m.name,m.query,m.genre].some(label=>normalizeSearch(label)===term));
}

export function demoMatches(query: string) {
  const mood=moodFor(query);
  return mood ? catalogue.filter(track=>mood.tracks.includes(track.id)) : ranked(query,catalogue,true);
}
