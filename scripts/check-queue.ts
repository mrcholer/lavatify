import {RoomService} from '../server/rooms';
import {UserStore} from '../server/users';
import {lookupTrack} from '../server/catalogue';
import {safeDiagnostic} from '../lib/playback';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {LudicordWebSocketClient} from 'ludicord/ws/server';

// Run with the production process stopped: this owns a separate Discord bot
// connection. Account preferences/library are isolated in a temporary file.
const service=new RoomService(new UserStore(join(tmpdir(),'lavatify-tests',crypto.randomUUID(),'users.json')));
service.live=true;
const bot=service.engine();
try{
  await bot.start();
  const userId=process.env.LAVATIFY_TEST_USER_ID;
  if(!userId)throw Error('Set LAVATIFY_TEST_USER_ID to the requesting account.');
  const guild=bot.client.guilds.cache.find(g=>!!g.voiceStates.cache.get(userId)?.channelId);
  const channel=guild?.voiceStates.cache.get(userId)?.channelId;
  if(!guild||!channel){
    console.log('VOICE_TEST_SKIPPED: requesting account is not in an accessible voice channel.');
  }else{
    const songs=await Promise.all(['dz-598905622','dz-14408104'].map(id=>lookupTrack(id)));
    // Use fresh catalogue identity; no fabricated song metadata or audio previews.
    if(songs.some(song=>!song))throw Error('Queue test song metadata is unavailable.');
    const tracks=songs.filter(song=>!!song);
    await Promise.all(tracks.map(song=>bot.resolve(song)));
    const client={id:crypto.randomUUID(),ludicord:{kind:'development',authenticated:true,applicationId:process.env.LUDICORD_DISCORD_CLIENT_ID!,guildId:guild.id,channelId:channel,user:{id:userId,displayName:'Queue test',username:'queue-test',avatar:null},scopes:['identify'],issuedAt:Date.now(),expiresAt:Date.now()+180000},emit:()=>{}} as unknown as LudicordWebSocketClient;
    await service.connect(client);
    const room=service.get(client.ludicord);
    const album={id:'spotify:queue-test',provider:'spotify' as const,title:'Automatic album playback test',artist:'Queue test',sourceUrl:'https://open.spotify.com/album/test',tracks:[tracks[0],tracks[1],tracks[1]]};
    await service.accounts.saveAlbum(userId,album);
    await service.action(client,{type:'playAlbum',albumId:album.id});
    bot.nodes.players.get(guild.id)!.on('end',event=>{
      const session=bot.playback.get(guild.id);
      console.log('VOICE_END_EVENT:',JSON.stringify({reason:event.reason,position:event.track.info.position,encodingChanged:event.track.encoded!==session?.recording?.encoded,matched:session?.matches(event.track)}));
    });
    for(const expected of [tracks[1].id,tracks[1].id,null]){
      const previous=bot.playback.get(guild.id)!;
      const length=previous.recording!.info.length;
      await service.action(client,{type:'seek',position:length-8000});
      const deadline=Date.now()+45000;
      while(Date.now()<deadline){
        await new Promise(resolve=>setTimeout(resolve,500));
        if(room.state.playbackStatus==='error')throw Error(room.state.backend);
        if(bot.playback.get(guild.id)!==previous&&room.state.playbackStatus!=='loading')break;
      }
      await room.pending;
      if(room.state.current?.id!==expected&&!(expected===null&&room.state.current===null))throw Error('Natural end did not advance to the expected queue entry.');
      if(expected){
        const active=bot.playback.get(guild.id);
        if(!active||active===previous||active.phase!=='playing'||!room.state.playing)throw Error('Next recording did not start.');
        await new Promise(resolve=>setTimeout(resolve,5500));
        if(active.phase!=='playing'||active.position<3000)throw Error('Next song did not continue supplying audio.');
        console.log(`VOICE_QUEUE_PASS: ${room.state.current!.title}; next recording advancing; ${room.state.queue.length} queued.`);
      }else{
        if(room.state.playing||room.state.playbackStatus!=='idle'||bot.playback.has(guild.id))throw Error('Empty queue did not stop playback.');
        console.log('VOICE_QUEUE_PASS: queue completed and playback is idle.');
      }
    }
    console.log('Real Discord queue test passed: two automatic transitions, a repeated entry, and empty queue.');
  }
}catch(error){console.error(safeDiagnostic(error instanceof Error?error.message:'Queue test failed'));process.exitCode=1;}
finally{await bot.stop();process.exit(process.exitCode||0);}
