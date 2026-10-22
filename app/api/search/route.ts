import type { LudicordRequest } from 'ludicord/server';
import { rooms } from '../../../server/rooms';
import { searchMusic, musicDetail } from '../../../server/catalogue';
import {isFeaturedAlbum} from '../../../server/featured-albums';
export async function GET(request:LudicordRequest){
  if(!request.ludicord)return Response.json({error:'Sign in first.'},{status:401});
  const params=new URL(request.url).searchParams;
  const query=params.get('q')?.trim()||'';
  if(query.length>100||/https?:|:\/\//i.test(query))return Response.json({error:'Search by track or artist name.'},{status:400});
  try{
    const kind=params.get('kind'), id=params.get('id');
    if(kind && kind!=='artist' && kind!=='album')return Response.json({error:'Invalid search type.'},{status:400});
    if(kind && !id)return Response.json({error:'Choose an artist or album.'},{status:400});
    const filter=params.get('filter')?.trim()||'';
    if(filter.length>100||/https?:|:\/\//i.test(filter))return Response.json({error:'Search by song or album name.'},{status:400});
    const provider=params.get('provider')||'all',country=params.get('country')||'US';
    if(!['all','deezer','apple','spotify'].includes(provider)||!/^[A-Z]{2}$/.test(country))return Response.json({error:'Choose a valid music catalogue and region.'},{status:400});
    if(kind&&id&&!(kind==='album'&&isFeaturedAlbum(id))&&!/^(?:[1-9]\d{0,15}|apple:[A-Z]{2}:[1-9]\d{0,15}|spotify:[A-Z]{2}:[A-Za-z0-9]{22})$/.test(id))return Response.json({error:'Choose a valid artist or album.'},{status:400});
    const values=['tracksOffset','albumsOffset','artistsOffset'].map(name=>params.get(name)||'0');
    if(values.some(value=>!/^\d{1,5}$/.test(value)||Number(value)>10000))return Response.json({error:'Invalid catalogue page.'},{status:400});
    const options={filter,tracksOffset:Number(values[0]),albumsOffset:Number(values[1]),artistsOffset:Number(values[2]),provider:provider as 'all'|'deezer'|'apple'|'spotify',country};
    const data=kind&&id?await musicDetail(kind as 'artist'|'album',id,options):await searchMusic(query,options);
    rooms.remember(data.tracks);
    return Response.json(data);
  }
  catch{return Response.json({error:'The music catalogue is temporarily unavailable. Try again.'},{status:503})}
}
