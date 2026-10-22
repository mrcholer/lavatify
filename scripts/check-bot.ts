import {BotPool} from '../server/bot-pool';
import {safeDiagnostic} from '../lib/playback';

// Run with the Activity stopped: this opens its own Discord Gateway clients.
const pool=new BotPool();
const timeout=setTimeout(()=>{
  console.error('Bot pool connection check timed out.');
  void pool.stop().finally(()=>process.exit(1));
},45000);
try{
  const {ready,total}=await pool.start();
  console.log(`Music bots connected to Discord and Lavalink: ${ready}/${total}.`);
  for(let index=0;index<pool.bots.length;index++){
    const bot=pool.bots[index],online=bot.client.isReady()&&!!bot.nodes.getIdealNode();
    console.log(`Bot ${index+1}: ${online?'ready':'unavailable'}.`);
  }
  if(ready!==total)process.exitCode=1;
}catch(error){console.error(safeDiagnostic(error instanceof Error?error.message:'Bot pool connection check failed.'));process.exitCode=1;}
finally{clearTimeout(timeout);await pool.stop();process.exit(process.exitCode||0);}
