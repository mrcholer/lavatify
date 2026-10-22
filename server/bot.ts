import { Client, GatewayIntentBits, PermissionFlagsBits } from 'discord.js';
import { Connectors, Shoukaku, type Player, type Track as Recording, type LavalinkPlayer } from 'shoukaku';
import type { Track } from '../lib/music';
import { recordingScore } from '../lib/recordings';
import { PlaybackSession, RecordingUnavailableError, safeDiagnostic, selectRecordings } from '../lib/playback';
import { lookupTrack } from './catalogue';
import { recordingSources, searchRecordings } from '../lib/recording-search';

// Shoukaku 4.3 omits track from its exception declaration, although Lavalink
// 4 includes it. Keep that compatibility adjustment at the event boundary.
function eventTrack(event: unknown) { return (event as {track?:Recording})?.track; }

// Lavalink 4 reports connected on player.state; Shoukaku's REST declaration
// still describes the older voice.connected shape. Do not treat omission as false.
export function voiceConnected(player: LavalinkPlayer | undefined) {
  return (player as (LavalinkPlayer & {state?: {connected: boolean}}) | undefined)?.state?.connected ?? player?.voice?.connected ?? false;
}

export class MusicBot {
  client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
  nodes: Shoukaku;
  started: Promise<void> | null = null;
  stopping = false;
  joining = new Map<string, { channel: string; promise: Promise<Player> }>();
  recordings = new Map<string, { expires: number; tracks: Recording[] }>();
  searches = new Map<string, Promise<Recording[]>>();
  playback = new Map<string, PlaybackSession>();
  unavailable = new Map<string, number>();
  checking = new Set<string>();
  watchdog: ReturnType<typeof setInterval>;
  onInterruption: (guild: string, session: PlaybackSession) => void = () => {};
  onEnd: (guild: string, session: PlaybackSession) => void = () => {};
  onPlayerUpdate: (guild: string, position: number) => void = () => {};
  onVoiceChange: (guild: string) => void = () => {};
  onFailure: (guild: string, message: string) => void = () => {};
  constructor(private readonly token = process.env.LUDICORD_DISCORD_BOT_TOKEN || '') {
    this.nodes = new Shoukaku(new Connectors.DiscordJS(this.client), [{ name: 'main', url: process.env.LAVALINK_URL || '127.0.0.1:2333', auth: process.env.LAVALINK_PASSWORD || '', secure: process.env.LAVALINK_SECURE === 'true' }], { resume: true, reconnectTries: 5, restTimeout: 10, voiceConnectionTimeout: 10 });
    this.nodes.on('error', (name, error) => console.warn('Lavatify node error:', name, safeDiagnostic(error.message)));
    this.nodes.on('close', (name, code, reason) => console.warn('Lavatify node connection closed:', name, code, safeDiagnostic(reason)));
    this.nodes.on('ready', () => { this.unavailable.clear(); this.recordings.clear(); });
    this.client.on('error', () => {});
    this.client.on('voiceStateUpdate', (_, next) => { if (!this.stopping) this.onVoiceChange(next.guild.id); });
    this.watchdog=setInterval(()=>{if(!this.stopping)for(const guild of this.playback.keys())void this.checkPlayback(guild)},5000);this.watchdog.unref();
  }
  async start() {
    if (!this.token || !process.env.LAVALINK_PASSWORD) throw new Error('Set the bot token and Lavalink password in .env.local first.');
    if (!this.started) this.started = (async () => {
      await this.client.login(this.token);
      const deadline = Date.now() + 30000;
      while (Date.now() < deadline && (!this.client.isReady() || !this.nodes.getIdealNode())) await new Promise(resolve => setTimeout(resolve, 200));
      if (!this.client.isReady() || !this.nodes.getIdealNode()) throw new Error('Connection is not ready.');
    })().catch(() => { this.started = null; throw new Error('Could not connect the bot and Lavalink. Check credentials and node access.'); });
    await this.started;
    if (!this.client.isReady() || !this.nodes.getIdealNode()) throw new Error('The bot or music node is reconnecting. Try again shortly.');
  }
  async membership(guildId: string, channelId: string, userId: string) {
    await this.start();
    const guild = this.client.guilds.cache.get(guildId) || await this.client.guilds.fetch(guildId);
    const channel = guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId);
    if (!channel || !channel.isVoiceBased() || channel.type !== 2) throw new Error('Launch Lavatify in a server voice channel.');
    // Gateway voice state updates on every join/move/leave; avoid repeated REST.
    if (guild.voiceStates.cache.get(userId)?.channelId !== channelId) throw new Error('Join this voice channel to control its music.');
    const own = guild.members.me || await guild.members.fetchMe();
    if (!channel.permissionsFor(own)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak])) throw new Error('The bot needs View Channel, Connect and Speak permissions.');
    if (this.occupied(guildId, channelId)) throw new Error('The bot is playing in another voice channel in this server.');
    return channel.members.filter(m => !m.user.bot).map(m => ({ id: m.id, name: m.displayName, avatar: m.displayAvatarURL() }));
  }
  occupied(guildId: string, channelId: string) {
    const channels = [this.nodes.connections.get(guildId)?.channelId, this.joining.get(guildId)?.channel,
      this.client.user && this.client.guilds.cache.get(guildId)?.voiceStates.cache.get(this.client.user.id)?.channelId];
    return channels.some(channel => channel && channel !== channelId);
  }
  identity() {
    const user=this.client.user;
    return user ? {id:user.id,name:user.globalName||user.username,avatar:user.displayAvatarURL({size:64})} : null;
  }
  ready(){return !this.stopping&&this.client.isReady()&&!!this.nodes.getIdealNode();}
  async resolve(song: Track) {
    const pending = this.searches.get(song.id);
    if (pending) return pending;
    const search = this.findRecordings(song).finally(() => this.searches.delete(song.id));
    this.searches.set(song.id, search);
    return search;
  }
  private async findRecordings(song: Track) {
    // Search/album summaries often omit collaborators. Use authoritative track
    // credits before matching instead of accepting arbitrary uploader names.
    const identity = song.id.startsWith('dz-') && !song.performers?.length ? await lookupTrack(song.id) : song;
    const cached = this.recordings.get(song.id);
    if (cached && cached.expires > Date.now()) {
      const available=cached.tracks.filter(t => (this.unavailable.get(t.encoded) || 0) < Date.now());
      if(available.length)return available;
    }
    await this.start();
    const query = `${identity.artist} ${identity.title}`.slice(0, 180), node = this.nodes.getIdealNode()!;
    let matched = false;
    const loaded = await Promise.allSettled(recordingSources.map(source =>
      searchRecordings(identifier => node.rest.resolve(identifier), `${source}:${query}`, undefined, () => !matched)
        .then(tracks => { if (tracks.some(track => recordingScore(identity, track.info) >= .85)) matched = true; return tracks; })));
    const failures = loaded.flatMap((result, index) => result.status === 'rejected'
      ? [{ source: recordingSources[index], status: result.reason?.status, message: safeDiagnostic(result.reason?.message || 'Search failed') }] : []);
    if (failures.length) console.warn('Lavatify source search:', JSON.stringify({ song: identity.title, failures }));
    const candidates = loaded.flatMap(result => result.status === 'fulfilled' ? result.value : [])
      .map(track => ({ track, score: recordingScore(identity, track.info) })).filter(t => t.score >= .85).sort((a, b) => b.score - a.score).map(t => t.track);
    if (!candidates.length) {
      console.warn('Lavatify matching:',JSON.stringify({song:identity.title,artist:identity.artist,performers:identity.performers,sources:loaded.map(r=>r.status),results:loaded.flatMap(r=>r.status==='fulfilled'?r.value:[]).slice(0,8).map(t=>({title:t.info.title,artist:t.info.author,length:t.info.length,score:recordingScore(identity,t.info)}))}));
      // A successful but empty secondary source does not prove the original is
      // unavailable while another source is down. Preserve the album queue.
      if (failures.length) throw new Error('The music node is having trouble searching for this song. Your queue is saved; try Play again shortly.');
      throw new RecordingUnavailableError('An original full-length recording could not be matched on this node. Try the song’s original release or another available track.');
    }
    const available = candidates.filter(t => (this.unavailable.get(t.encoded) || 0) < Date.now());
    // Failures affect ordering, not permission to retry. A manual play must
    // reach the node after OAuth/config repairs, even if every cached copy failed.
    const unique = selectRecordings(available.length ? available : candidates);
    this.recordings.set(song.id, { expires: Date.now() + 1200000, tracks: unique });
    if (this.recordings.size > 300) this.recordings.delete(this.recordings.keys().next().value!);
    return unique;
  }
  async player(guildId: string, channelId: string): Promise<Player> {
    await this.start();
    if (this.occupied(guildId, channelId)) throw new Error('The bot is playing in another voice channel in this server.');
    const current = this.nodes.players.get(guildId);
    if (current) return current;
    const pending = this.joining.get(guildId);
    if (pending) {
      if (pending.channel !== channelId) throw new Error('The bot is joining another voice channel.');
      return pending.promise;
    }
    const promise = (async () => {
      const guild = this.client.guilds.cache.get(guildId);
      if (!guild) throw new Error('Add the bot to this server first.');
      let player: Player;
      try { player = await this.nodes.joinVoiceChannel({ guildId, channelId, shardId: guild.shardId, deaf: true }); }
      catch { throw new Error('The bot could not join voice. Check Connect and Speak permissions, then retry.'); }
      this.watch(guildId, player);
      player.on('closed', event => {
        if(this.stopping || !this.playback.has(guildId))return;
        this.diagnostic(guildId,'voice-closed',event.reason,{code:event.code,byRemote:event.byRemote});
        this.playback.delete(guildId);
        this.onFailure(guildId, `Discord voice disconnected (${event.code}). Retry playback to reconnect.`);
        void this.leave(guildId).catch(()=>{});
      });
      return player;
    })().finally(() => this.joining.delete(guildId));
    this.joining.set(guildId, { channel: channelId, promise });
    return promise;
  }
  watch(guild: string, player: Player) {
    player.on('update', event => {
      const session=this.playback.get(guild);
      if(!session || session.phase!=='playing')return;
      if(event.state.connected) {
        // Track-end updates can reset to zero; preserve the last confirmed
        // progress. Explicit seeks reset the position via seek() below.
        if(event.state.position>0 || session.position===0)session.update(event.state.position);
        this.onPlayerUpdate(guild,session.position);
      }
    });
    player.on('exception', event => {
      const session=this.playback.get(guild);if(!session?.matches(eventTrack(event)))return;
      if(session.recording?.info.sourceName==='youtube'&&/requires login|sign in|confirm.*not.*bot/i.test(`${event.exception.message} ${event.exception.cause}`))session.youtubeLoginRequired=true;
      if(session.recording?.info.sourceName==='youtube'&&/Client \[TVHTML5\] failed: The page needs to be reloaded/i.test(`${event.exception.message} ${event.exception.cause}`))session.youtubeClientRejected=true;
      if(session.recording?.info.sourceName==='youtube'&&/Must find sig function|Could not find.*(?:signature|cipher)|SignatureCipherManager/i.test(`${event.exception.message} ${event.exception.cause}`))session.youtubeCipherRequired=true;
      this.diagnostic(guild,'source-exception',event.exception.message,{severity:event.exception.severity,cause:safeDiagnostic(event.exception.cause)});
      this.interrupt(guild,session);
    });
    player.on('stuck', event => {
      const session=this.playback.get(guild);if(!session?.matches(event.track))return;
      this.diagnostic(guild,'source-stuck','Stream stopped supplying audio',{thresholdMs:event.thresholdMs});
      this.interrupt(guild,session);
    });
    player.on('end', event => {
      const session=this.playback.get(guild);if(!session?.matches(event.track))return;
      this.diagnostic(guild,'track-end',event.reason);
      if(event.reason==='loadFailed')this.interrupt(guild,session);
      else if(event.reason==='finished'&&session.phase==='playing') {
        // The end event can carry newer progress than the last periodic update.
        if(session.finishedEarly(event.track.info.position))this.interrupt(guild,session);
        else this.finish(guild,session);
      }
      // stopped/replaced/cleanup never advance the queue or trigger recovery.
    });
  }
  finish(guild: string, session: PlaybackSession) {
    if(this.playback.get(guild)!==session||session.phase!=='playing')return;
    session.phase='ended';this.onEnd(guild,session);
  }
  diagnostic(guild: string, event: string, message: unknown, extra: Record<string,unknown> = {}) {
    const session=this.playback.get(guild);
    console.log('Lavatify stream:',JSON.stringify({event,guild,song:session?.song.title,artist:session?.song.artist,source:session?.recording?.info.sourceName,recording:safeDiagnostic(session?.recording?.info.identifier),positionMs:Math.round(session?.position||0),lengthMs:session?.recording?.info.length,message:safeDiagnostic(message),...extra}));
  }
  interrupt(guild: string, session: PlaybackSession) {
    if(session.recording)this.markUnavailable(session.recording);
    if(session.interrupt())this.onInterruption(guild,session);
  }
  markUnavailable(recording: Recording) {
    this.unavailable.set(recording.encoded,Date.now()+30000);
    for(const [key,expires] of this.unavailable)if(expires<Date.now())this.unavailable.delete(key);
    if(this.unavailable.size>1000)this.unavailable.delete(this.unavailable.keys().next().value!);
  }
  async checkPlayback(guild: string, now=Date.now()) {
    const session=this.playback.get(guild),player=this.nodes.players.get(guild);
    if(!session||!player||session.phase!=='playing'||session.paused||now-session.lastAdvanceAt<15000||this.checking.has(guild))return;
    this.checking.add(guild);
    try {
      const state=await player.node.rest.getPlayer(guild);
      if(this.playback.get(guild)!==session||session.phase!=='playing'||session.paused)return;
      if(state?.paused){session.paused=true;return;}
      if(!voiceConnected(state)){
        session.phase='failed';this.diagnostic(guild,'voice-disconnected','Lavalink no longer has an active Discord voice connection');
        this.onFailure(guild,'The music node lost its Discord voice connection. Retry playback to reconnect.');return;
      }
      const position=(state as (LavalinkPlayer & {state?:{position?:number}}) | undefined)?.state?.position;
      // REST has no track after a natural finish. Recover a missed WebSocket end
      // only with confirmed near-end progress, never from elapsed wall time.
      if(!state?.track&&!session.finishedEarly(position)){
        this.diagnostic(guild,'track-end-reconciled','Node is idle after confirmed near-end playback');this.finish(guild,session);return;
      }
      if(state?.track&&session.matches(state.track)&&typeof position==='number'&&position>session.position){session.update(position);this.onPlayerUpdate(guild,position);return;}
      if((!state?.track||session.matches(state.track))&&Date.now()-session.lastAdvanceAt>=15000){
        this.diagnostic(guild,'source-frozen','Position stopped advancing despite an unpaused, connected player');this.interrupt(guild,session);
      }
    }catch(error){this.diagnostic(guild,'node-status-error',error instanceof Error?error.message:'Could not check node playback');}
    finally{this.checking.delete(guild);}
  }
  async play(guild: string, channel: string, song: Track, volume = 65) {
    const [player, candidates] = await Promise.all([this.player(guild, channel), this.resolve(song)]);
    const session=new PlaybackSession(song,candidates);this.playback.set(guild,session);
    await this.tryRecordings(guild,player,session,volume);
  }
  async recover(guild: string, session: PlaybackSession, volume: number) {
    if(this.playback.get(guild)!==session || session.phase!=='interrupted')return false;
    const player=this.nodes.players.get(guild);
    if(!player)throw new Error('The voice connection was lost. Retry playback to reconnect.');
    this.diagnostic(guild,'recover','Trying another matching recording');
    await this.tryRecordings(guild,player,session,volume);return true;
  }
  async tryRecordings(guild: string, player: Player, session: PlaybackSession, volume: number) {
    let candidate: Recording | null;
    while((candidate=session.next())) {
      try {
        await this.startRecording(guild,player,session,candidate,volume);
        session.phase='playing';session.lastAdvanceAt=Date.now();this.diagnostic(guild,'playing','Recording started');return;
      } catch (error) {
        if(this.playback.get(guild)!==session)throw new Error('Playback was replaced.');
        if (error instanceof Error && error.message.startsWith('Discord voice')) {session.phase='failed';throw error;}
        this.markUnavailable(candidate);this.diagnostic(guild,'candidate-failed',error instanceof Error?error.message:'Recording unavailable');
      }
    }
    await player.stopTrack();
    if(session.youtubeClientRejected)throw new Error('YouTube is rejecting this node\'s TV client, even with OAuth. Update the node\'s youtube-plugin to the build containing the TV client fix; no original recording could play.');
    if(session.youtubeCipherRequired)throw new Error('The music node could not decode YouTube\'s player signature. Configure its remote cipher service; signing in again will not fix this playback error.');
    if(session.youtubeLoginRequired)throw new Error('YouTube playback is blocked on this music node (login required). The node owner must configure its YouTube source; no full recording was available.');
    throw new RecordingUnavailableError('All matching recordings failed on the music node. Check its source/plugin logs, or try another song.');
  }
  async startRecording(guild: string, player: Player, session: PlaybackSession, candidate: Recording, volume: number) {
    let cleanup=()=>{};
    const started=new Promise<void>((resolve,reject)=>{
      const fail=()=>reject(new Error('Recording unavailable.'));
      const start=(event:{track:Recording})=>{if(session.matches(event.track))resolve()};
      const trackFailure=(event:unknown)=>{if(session.matches(eventTrack(event)))fail()};
      const end=(event:{track:Recording;reason:string})=>{if(session.matches(event.track)&&!['replaced','stopped'].includes(event.reason))fail()};
      const timer=setTimeout(fail,8000);
      player.on('start',start);player.on('exception',trackFailure);player.on('stuck',trackFailure);player.on('end',end);player.on('closed',fail);
      cleanup=()=>{clearTimeout(timer);player.off('start',start);player.off('exception',trackFailure);player.off('stuck',trackFailure);player.off('end',end);player.off('closed',fail)};
    });
    // Reject even if a source fails just after TrackStartEvent, while REST is
    // still acknowledging the request/voice connection.
    let failed=false;
    const lateFailure=(event:unknown)=>{if(session.matches(eventTrack(event)))failed=true};
    const lateEnd=(event:{track:Recording;reason:string})=>{if(session.matches(event.track)&&!['replaced','stopped'].includes(event.reason))failed=true};
    player.on('exception',lateFailure);player.on('stuck',lateFailure);
    player.on('end',lateEnd);
    try {
      await Promise.all([started,player.playTrack({track:{encoded:candidate.encoded,userData:{lavatifyAttempt:session.attempt}},paused:false,volume,position:Math.min(session.position,Math.max(0,candidate.info.length-1000))})]);
      let connected=false;
      for(let i=0;i<11;i++) {
        if(this.playback.get(guild)!==session)throw new Error('Playback was replaced.');
        if(failed)throw new Error('Recording unavailable.');
        if(voiceConnected(await player.node.rest.getPlayer(guild))){connected=true;break;}
        await new Promise(resolve=>setTimeout(resolve,300));
      }
      if(!connected)throw new Error('Discord voice is not connected. Check the music node voice connection and bot permissions.');
      if(failed)throw new Error('Recording unavailable.');
    }finally{cleanup();player.off('exception',lateFailure);player.off('stuck',lateFailure);player.off('end',lateEnd);}
  }
  async seek(guild: string, position: number) {
    await this.nodes.players.get(guild)?.seekTo(position);
    const session=this.playback.get(guild);if(session)session.update(position);
  }
  async pause(guild: string, paused: boolean) {
    await this.nodes.players.get(guild)?.setPaused(paused);
    const session=this.playback.get(guild);if(session){session.paused=paused;session.lastAdvanceAt=Date.now();}
  }
  async stopTrack(guild: string) { this.playback.delete(guild);await this.nodes.players.get(guild)?.stopTrack(); }
  async leave(guild: string) { this.playback.delete(guild);await this.nodes.leaveVoiceChannel(guild); }
  async stop() {
    this.stopping = true;
    clearInterval(this.watchdog);
    await Promise.allSettled([...this.nodes.players.keys()].map(guild => this.leave(guild)));
    // Shoukaku reconnects on a normal socket close, even during node removal.
    // Suppress reconnect listeners for an intentional application shutdown.
    this.nodes.options.reconnectTries = 0;
    for (const node of this.nodes.nodes.values()) {
      node.ws?.removeAllListeners(); node.ws?.on('error', () => {}); node.ws?.terminate();
    }
    this.nodes.nodes.clear();
    await this.client.destroy();
    this.started = null;
  }
}
