import { MusicBot, voiceConnected } from '../server/bot';
import { lookupTrack, searchMusic } from '../server/catalogue';
import {readFile} from 'node:fs/promises';
import type {Track} from '../lib/music';
const bot = new MusicBot();
let joined: string | undefined;
let recovery=Promise.resolve();let failure:string|undefined;
bot.onInterruption=(guild,session)=>{
 recovery=recovery.then(async()=>{await bot.recover(guild,session,35)}).catch(error=>{failure=error instanceof Error?error.message:'Recovery failed';});
};
bot.onFailure=(_guild,message)=>{failure=message;};
try {
  await bot.start();
  console.log('Discord Gateway and Lavalink connected.');
  const user = process.env.LAVATIFY_TEST_USER_ID;
  if (!user) throw new Error('Set LAVATIFY_TEST_USER_ID to the account requesting this voice test.');
  const guild = bot.client.guilds.cache.find(g => !!g.voiceStates.cache.get(user)?.channelId);
  const channel = guild?.voiceStates.cache.get(user)?.channelId;
  if (!guild || !channel) {
    console.log('Test account is not in an accessible voice channel. No voice channel joined.');
  } else {
    await bot.membership(guild.id, channel, user);
    const query=process.argv.slice(2).join(' ');
    const results=query&&!process.env.LAVATIFY_TEST_SONG_FILE?await searchMusic(query):null;
    const song:Track|undefined = process.env.LAVATIFY_TEST_SONG_FILE ? JSON.parse(await readFile(process.env.LAVATIFY_TEST_SONG_FILE,'utf8')) : results ? results.tracks.find(t=>t.artist.toLowerCase().includes('post malone')&&t.title.toLowerCase().includes('sunflower')) || results.tracks[0] : await lookupTrack('dz-3135556');
    if(!song)throw new Error('No song found for this test.');
    const candidates = await bot.resolve(song);
    console.log(`Matched ${candidates.length} full-length recordings for ${song.artist} — ${song.title}. Sources: ${candidates.map(t=>t.info.sourceName).join(', ')}.`);
    joined = guild.id;
    await bot.play(guild.id, channel, song, 35);
    const testSeconds=Math.min(180,Math.max(45,Number(process.env.LAVATIFY_TEST_SECONDS)||60));
    for(let elapsed=0;elapsed<testSeconds;elapsed+=5){
      await new Promise(resolve=>setTimeout(resolve,5000));await recovery;
      const active=bot.playback.get(guild.id);
      if(failure)throw new Error(failure);
      if(!active||active.phase==='failed'||active.phase==='ended')throw new Error('Playback ended before the verification window.');
      console.log(`Playback ${elapsed+5}s: ${active.phase}; position ${Math.round(active.position)}ms; source ${active.recording?.info.sourceName}.`);
    }
    const player = bot.nodes.players.get(guild.id)!;
    const state = await player.node.rest.getPlayer(guild.id);
    console.log(`Voice connected: ${voiceConnected(state)}; paused: ${state?.paused}; playback position: ${player.position}ms.`);
    if (!voiceConnected(state) || state?.paused || player.position < 30000) throw new Error('The voice stream did not remain connected and advance beyond 30 seconds.');
    console.log(`Real voice playback remained connected for ${testSeconds}s; test passed.`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Playback test failed.');
  process.exitCode = 1;
} finally {
  if (joined) await bot.leave(joined);
  await bot.stop();
  process.exit(process.exitCode || 0);
}
