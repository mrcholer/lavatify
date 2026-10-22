// Probe the node's source endpoint without another bot/voice connection.
const base = `${process.env.LAVALINK_SECURE === 'true' ? 'https' : 'http'}://${process.env.LAVALINK_URL}`;
const headers = {Authorization:process.env.LAVALINK_PASSWORD || ''};
const query=process.argv.slice(2).join(' ') || 'Daft Punk One More Time';
try {
 const response=await fetch(`${base}/v4/loadtracks?identifier=${encodeURIComponent(`ytmsearch:${query}`)}`,{headers,signal:AbortSignal.timeout(15000)});
 const result=await response.json();
 const track=result.loadType==='search'?result.data[0]:null;
 if(!track)throw new Error('No search result');
 console.log(JSON.stringify({title:track.info.title,author:track.info.author,length:track.info.length,source:track.info.sourceName}));
 const started=Date.now(),controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),60000);
 let bytes=0;
 try {
  const stream=await fetch(`${base}/youtube/stream/${encodeURIComponent(track.info.identifier)}`,{headers,signal:controller.signal});
  console.log(`Source HTTP ${stream.status}; content type: ${stream.headers.get('content-type')}`);
  if(!stream.ok)throw new Error(`Source endpoint returned ${stream.status}`);
  const reader=stream.body!.getReader();
  while(true){const chunk=await reader.read();if(chunk.done)break;bytes+=chunk.value.length;}
  console.log(`Source ended after ${Math.round((Date.now()-started)/1000)}s; received ${bytes} bytes.`);
 } catch {console.log(`Source interrupted after ${Math.round((Date.now()-started)/1000)}s; received ${bytes} bytes.`);} finally{clearTimeout(timer);}
}catch{console.error('Source probe unavailable. Check the node logs.');process.exitCode=1;}
