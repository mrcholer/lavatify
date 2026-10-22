import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const root=fileURLToPath(new URL('../',import.meta.url));
const privateDir=path.join(root,'.run','youtube-oauth');
const statePath=path.join(privateDir,'device.json');
const statusPath=path.join(privateDir,'status.json');
const tokenPath=path.join(privateDir,'token.json');
const configPath=path.join(root,'.run','lavalink','application.yml');
const source='https://raw.githubusercontent.com/lavalink-devs/youtube-source/1.18.2/common/src/main/java/dev/lavalink/youtube/http/YoutubeOauth2Handler.java';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function save(file,data){await mkdir(path.dirname(file),{recursive:true});await writeFile(file,typeof data==='string'?data:JSON.stringify(data,null,2),{mode:0o600});}
async function jsonPost(url,body){
 const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 const data=await response.json().catch(()=>({}));
 return {response,data};
}
async function client() {
 // Use the exact OAuth client/scope supplied by the pinned plugin version.
 // These distributed client constants are public, not a user's credentials.
 const response=await fetch(source,{signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw new Error('Could not verify the plugin OAuth client.');
 const text=await response.text();
 const constant=name=>text.match(new RegExp(`String ${name} = "([^"]+)"`))?.[1];
 const clientId=constant('CLIENT_ID'),clientSecret=constant('CLIENT_SECRET'),scope=constant('SCOPES');
 if(!clientId||!clientSecret||!scope)throw new Error('The plugin OAuth definition was not recognized.');
 return {clientId,clientSecret,scope};
}
async function makeConfig(refreshToken) {
 if(typeof refreshToken!=='string'||!refreshToken)throw new Error('No refresh token was received.');
 const password=process.env.LAVALINK_PASSWORD;
 if(!password)throw new Error('Load .env.local so the current Lavalink password is preserved.');
 const template=await readFile(path.join(root,'config','lavalink.application.oauth.example.yml'),'utf8');
 const config=template.replace('__LAVALINK_PASSWORD_JSON__',JSON.stringify(password)).replace('__YOUTUBE_REFRESH_TOKEN_JSON__',JSON.stringify(refreshToken));
 if(config.includes('__YOUTUBE_REFRESH_TOKEN_JSON__')||config.includes('__LAVALINK_PASSWORD_JSON__'))throw new Error('Configuration substitution failed.');
 await save(configPath,config);return configPath;
}
async function applyNode(refreshToken) {
 const base=`${process.env.LAVALINK_SECURE==='true'?'https':'http'}://${process.env.LAVALINK_URL}`;
 try{
  const response=await fetch(`${base}/youtube`,{method:'POST',headers:{Authorization:process.env.LAVALINK_PASSWORD||'','Content-Type':'application/json'},body:JSON.stringify({refreshToken,skipInitialization:true}),signal:AbortSignal.timeout(20000)});
  return {applied:response.status===204,status:response.status};
 }catch{return {applied:false,status:'unavailable'};}
}
try {
 const command=process.argv[2];
 if(command==='begin') {
  const {clientId,clientSecret,scope}=await client();
  const {response,data}=await jsonPost('https://www.youtube.com/o/oauth2/device/code',{client_id:clientId,scope,device_id:randomUUID().replaceAll('-',''),device_model:'ytlr::'});
  if(!response.ok||!data.device_code||!data.user_code)throw new Error(`Google did not start device authorization (${response.status}, ${data.error||'no device code'}).`);
  const url=new URL(data.verification_url||data.verification_uri);
  if(url.protocol!=='https:'||!['google.com','www.google.com','accounts.google.com'].includes(url.hostname))throw new Error('Unexpected verification address.');
  await save(statePath,{clientId,clientSecret,deviceCode:data.device_code,expires:Date.now()+data.expires_in*1000,interval:Math.max(5,Number(data.interval)||5)});
  await save(statusPath,{phase:'waiting-for-google-login',verificationUrl:url.href,userCode:data.user_code});
  // Only the user-facing verification code is printed, never device/access/
  // refresh tokens or the generated private configuration.
  console.log(JSON.stringify({verificationUrl:url.href,userCode:data.user_code,expiresInSeconds:data.expires_in}));
 }else if(command==='poll') {
  const state=JSON.parse(await readFile(statePath,'utf8'));let interval=state.interval;
  while(Date.now()<state.expires) {
   await wait(interval*1000);
   let result;
   try{result=await jsonPost('https://www.youtube.com/o/oauth2/token',{client_id:state.clientId,client_secret:state.clientSecret,code:state.deviceCode,grant_type:'http://oauth.net/grant_type/device/1.0'});}catch{continue;}
   const {data}=result;
   if(data.error==='authorization_pending')continue;
   if(data.error==='slow_down'){interval+=5;continue;}
   if(data.error)throw new Error(`Google device authorization ended: ${data.error}.`);
   if(!data.refresh_token)throw new Error('Google returned no reusable refresh token.');
   await save(tokenPath,{refreshToken:data.refresh_token});
   await makeConfig(data.refresh_token);
   const node=process.argv.includes('--apply-node')?await applyNode(data.refresh_token):{applied:false,status:'not-requested'};
   await save(statusPath,{phase:'ready',configPath,node,tokenSaved:true});
   console.log(JSON.stringify({phase:'ready',configPath,node,tokenSaved:true}));process.exit(0);
  }
  throw new Error('Google device authorization expired. Start a new device login.');
 }else if(command==='status') {
  console.log(await readFile(statusPath,'utf8'));
 }else if(command==='config') {
  const {refreshToken}=JSON.parse(await readFile(tokenPath,'utf8'));
  await makeConfig(refreshToken);console.log(JSON.stringify({configPath,tokenSaved:true}));
 }else throw new Error('Use begin, poll [--apply-node], status, or config.');
}catch(error){
 const message=error instanceof Error?error.message:'OAuth helper failed.';
 await save(statusPath,{phase:'error',message});console.error(message);process.exitCode=1;
}
