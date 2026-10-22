import { defineWS } from 'ludicord/ws/server';
import { rooms } from '../../../server/rooms';
export default defineWS({
  async connect(client){try{await rooms.connect(client)}catch(e){client.emit('problem',e instanceof Error?e.message:'Could not open the room.')}},
  events:{
    async sync(client){try{await rooms.connect(client)}catch(e){client.emit('problem',e instanceof Error?e.message:'Could not open the room.')}},
    async action(client,data){try{await rooms.action(client,data)}catch(e){client.emit('problem',e instanceof Error?e.message:'Could not complete the action.');throw new Error('Action rejected');}},
  },
  disconnect(client){rooms.disconnect(client)},
});
