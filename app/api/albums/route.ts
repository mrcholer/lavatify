import type { LudicordRequest } from 'ludicord/server';
import { importAlbum } from '../../../server/album-import';
import { users } from '../../../server/users';
import { rooms } from '../../../server/rooms';
export async function GET(request:LudicordRequest){
  if(!request.ludicord)return Response.json({error:'Sign in first.'},{status:401});
  const id=new URL(request.url).searchParams.get('id');
  const album=(await users.get(request.ludicord.user.id)).albums.find(a=>a.id===id);
  if(!album)return Response.json({error:'This collection is not in your library.'},{status:404});
  rooms.remember(album.tracks);return Response.json(album,{headers:{'Cache-Control':'private, no-store'}});
}
export async function POST(request:LudicordRequest){
  if(!request.ludicord)return Response.json({error:'Sign in first.'},{status:401});
  try{
    const body=await request.json(),album=await importAlbum(body?.url);
    for(const [key,draft] of rooms.albumDrafts)if(draft.expires<Date.now())rooms.albumDrafts.delete(key);
    if(rooms.albumDrafts.size>=200)throw new Error('Collection imports are busy. Try again shortly.');
    const importId=crypto.randomUUID();rooms.albumDrafts.set(importId,{userId:request.ludicord.user.id,expires:Date.now()+900000,album});
    return Response.json({album,importId},{headers:{'Cache-Control':'private, no-store'}});
  }catch(e){return Response.json({error:e instanceof Error?e.message:'Could not read this collection.'},{status:400});}
}
