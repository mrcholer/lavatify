// Read-only diagnostics. Credentials and encoded tracks never enter the output.
const nodeUrl = `${process.env.LAVALINK_SECURE === 'true' ? 'https' : 'http'}://${process.env.LAVALINK_URL}`;
async function read(path: string) {
  const response = await fetch(`${nodeUrl}${path}`, { headers: { Authorization: process.env.LAVALINK_PASSWORD || '' }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Node request failed (${response.status})`);
  return response.json();
}
try {
  const [info, stats] = await Promise.all([read('/v4/info'), read('/v4/stats')]);
  const youtube=await read('/youtube').then(data=>({oauthTokenConfigured:!!data.refreshToken})).catch(()=>({authenticationStatus:'unavailable'}));
  console.log(JSON.stringify({version:info.version,plugins:info.plugins,sources:info.sourceManagers,youtube,players:stats.players,playingPlayers:stats.playingPlayers,uptime:stats.uptime,cpu:stats.cpu,memory:stats.memory},null,2));
} catch { console.error('Could not read node diagnostics. Check connectivity and authentication.'); process.exitCode=1; }
