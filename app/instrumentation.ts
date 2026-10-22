import { defineInstrumentation } from 'ludicord/server';
import { rooms } from '../server/rooms';

export default defineInstrumentation({
  register() {
    if (!rooms.live) return;
    const pool = rooms.engines();
    void pool.start().then(({ready,total}) => {
      console.log(`Lavatify music bots online: ${ready}/${total} · Discord Gateway and Lavalink.`);
      if(!ready)console.error('No music bots are ready. Check private bot tokens and node connectivity.');
    }).catch(() => {
      console.error('Lavatify bot could not connect. Run npm run check:bot for connection diagnostics.');
    });
    return async () => {
      await pool.stop();
      rooms.pool = null;
    };
  },
});
