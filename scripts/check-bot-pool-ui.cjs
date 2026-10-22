const assert=require('node:assert/strict');
const {chromium}=require(process.env.LAVATIFY_PLAYWRIGHT_PATH||'@playwright/test');

(async()=>{
 const browser=await chromium.launch({headless:true,args:['--disable-gpu']});
 const errors=[],results=[];
 try{
  for(const [width,height] of [[1280,720],[640,360],[390,844],[320,568]]){
   const page=await browser.newPage({viewport:{width,height}});let busy=true,retries=0;
   page.on('pageerror',error=>errors.push(error.message));
   // Exercise real React/WS UI on the isolated silent demo. Only presentation
   // data is transformed; these checks never connect a bot to Discord voice.
   await page.routeWebSocket('**/ws/music*',socket=>{
    const server=socket.connectToServer();
    server.onMessage(message=>{
     let frame;try{frame=JSON.parse(String(message))}catch{socket.send(message);return;}
     if(frame.event==='snapshot'){
      frame.data.mode='live';frame.data.bot=busy?null:{id:'display-test',name:'Lavatify music 2',avatar:''};
      frame.data.playbackStatus=busy?'error':'idle';
      frame.data.backend=busy?'All music bots are busy in this server. Retry when another room frees a bot.':'Bot ready · choose a song';
     }
     socket.send(JSON.stringify(frame));
    });
    socket.onMessage(message=>{
     let frame;try{frame=JSON.parse(String(message))}catch{}
     if(frame?.event==='sync'&&retries>0)busy=false;
     server.send(message);
    });
   });
   await page.goto('http://127.0.0.1:3217/#/home');
   await page.addStyleTag({content:'ludicord-devtools{display:none!important}'});
   const button=page.getByRole('button',{name:'Find available bot',exact:true});await button.waitFor({timeout:90000});
   assert.ok((await button.boundingBox()).height>=44);
   assert.ok(await page.locator('main').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   if(width===390)await page.screenshot({path:'.run/bot-pool-busy-mobile.png'});
   retries++;await button.click();
   await page.getByText('Lavatify music 2',{exact:true}).waitFor();
   assert.equal(await button.count(),0);
   assert.equal(await page.getByText('Reserved for this voice channel',{exact:true}).count(),1);
   if(width===390)await page.screenshot({path:'.run/bot-pool-assigned-mobile.png'});
   results.push({width,height,retryRecovered:true});await page.close();
  }
  assert.equal(errors.length,0);console.log(JSON.stringify({results,pageErrors:errors}));
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exit(1)});
