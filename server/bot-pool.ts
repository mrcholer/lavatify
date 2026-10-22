import {MusicBot} from './bot';
import type {Listener} from '../lib/music';

export function configuredBotTokens(primary=process.env.LUDICORD_DISCORD_BOT_TOKEN || '', extra=process.env.LAVATIFY_EXTRA_BOT_TOKENS || '[]') {
  let additional:unknown;
  try { additional=JSON.parse(extra); } catch { throw Error('LAVATIFY_EXTRA_BOT_TOKENS must be a JSON array of bot tokens.'); }
  if(!Array.isArray(additional)||additional.some(token=>typeof token!=='string'||!token.trim()))throw Error('LAVATIFY_EXTRA_BOT_TOKENS must contain non-empty token strings.');
  const tokens=[primary,...additional].map(token=>token.trim()).filter(Boolean),seen=new Set<string>();
  const unique=tokens.filter(token=>{
    // Rotated tokens for one bot still identify the same Discord account.
    const id=Buffer.from(token.split('.')[0],'base64url').toString('utf8');
    const key=/^\d{17,20}$/.test(id)?id:token;
    if(seen.has(key))return false;seen.add(key);return true;
  });
  if(unique.length>20)throw Error('Configure at most 20 music bots per Lavatify process.');
  return unique;
}

export type BotLease = {guild:string;channel:string;bot:MusicBot};
export class BotPool {
  private leases=new Map<string,BotLease>();
  private pending=new Map<string,Promise<unknown>>();
  private retryAfter=new Map<MusicBot,number>();
  private stopping=false;
  constructor(readonly bots:MusicBot[]=(()=>{
    const tokens=configuredBotTokens();
    return tokens.length?tokens.map(token=>new MusicBot(token)):[new MusicBot()];
  })()){}
  private key(guild:string,channel:string){return `${guild}:${channel}`;}
  leaseFor(guild:string,channel:string){return this.leases.get(this.key(guild,channel));}
  forRoom(guild:string,channel:string){return this.leaseFor(guild,channel)?.bot;}
  private serial<T>(guild:string,action:()=>Promise<T>){
    const task=(this.pending.get(guild)||Promise.resolve()).then(action,action);
    const settled=task.catch(()=>{});this.pending.set(guild,settled);
    void settled.then(()=>{if(this.pending.get(guild)===settled)this.pending.delete(guild)});
    return task;
  }
  async start(){
    const results=await Promise.allSettled(this.bots.map(async bot=>{
      try{await bot.start();this.retryAfter.delete(bot)}
      catch(error){this.retryAfter.set(bot,Date.now()+30000);throw error;}
    }));
    return {ready:results.filter(r=>r.status==='fulfilled').length,total:this.bots.length};
  }
  async acquire(guild:string,channel:string,userId:string):Promise<{lease:BotLease;listeners:Listener[]}>{
    return this.serial(guild,async()=>{
      if(this.stopping)throw Error('Music bots are shutting down. Reconnect shortly.');
      const current=this.leaseFor(guild,channel);
      if(current)return {lease:current,listeners:await current.bot.membership(guild,channel,userId)};
      let busy=0;
      // A spare already connected to Discord/Lavalink should not wait behind
      // another token's slow login or reconnect attempt.
      const candidates=[...this.bots].sort((a,b)=>Number(b.ready())-Number(a.ready()));
      for(const bot of candidates){
        if([...this.leases.values()].some(lease=>lease.guild===guild&&lease.bot===bot)||bot.occupied(guild,channel)){busy++;continue;}
        if((this.retryAfter.get(bot)||0)>Date.now())continue;
        try{
          // Authorization and permissions are checked before a room can reserve
          // a bot. The guild lock prevents simultaneous joins stealing it.
          const listeners=await bot.membership(guild,channel,userId);
          const lease={guild,channel,bot};this.leases.set(this.key(guild,channel),lease);
          return {lease,listeners};
        }catch(error){
          if(error instanceof Error&&/Join this voice channel|Launch Lavatify in a server voice channel/.test(error.message))throw error;
          // A bot missing from this server, without permissions, or offline
          // does not prevent a healthy spare from serving the room.
        }
      }
      if(busy===this.bots.length)throw Error('All music bots are busy in this server. Retry when another room frees a bot.');
      throw Error('No available music bot can access this voice channel. Check bot invitations, voice permissions and node connectivity.');
    });
  }
  async release(guild:string,channel:string,expected?:BotLease){
    return this.serial(guild,async()=>{
      const lease=this.leaseFor(guild,channel);
      if(!lease||expected&&lease!==expected)return;
      // Keep the reservation until the voice leave is acknowledged. In
      // particular, wait for a pending join rather than leaving its new player
      // connected after returning the bot to the pool.
      await lease.bot.joining.get(guild)?.promise.catch(()=>{});
      await lease.bot.leave(guild);
      this.leases.delete(this.key(guild,channel));
    });
  }
  async stop(){
    this.stopping=true;
    await Promise.allSettled(this.pending.values());
    await Promise.allSettled(this.bots.map(bot=>bot.stop()));
    this.leases.clear();
  }
}
