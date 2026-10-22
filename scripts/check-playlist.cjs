const assert=require('node:assert/strict');
const {chromium}=require(process.env.LAVATIFY_PLAYWRIGHT_PATH||'@playwright/test');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--disable-gpu']});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:3217/#/home');await page.addStyleTag({content:'ludicord-devtools{display:none!important}'});
  await page.getByRole('button',{name:'Your library',exact:true}).click();
  await page.getByRole('textbox',{name:'Album or playlist link'}).fill('https://open.spotify.com/playlist/2WtI7A6rrigEJNkv2kiQBm?si=3161ae656ead4ec2');
  await page.getByRole('button',{name:'Read link',exact:true}).click();
  const review=page.getByRole('region',{name:'Review music import'});await review.waitFor({timeout:30000});
  assert.equal(await review.locator('li').count(),100);assert.match(await review.innerText(),/may expose only part/);
  assert.equal(await review.locator('li span').first().textContent(),'Dracula (with JENNIE)');
  await page.screenshot({path:'.run/playlist-review.png'});
  await page.getByRole('button',{name:'Save playlist',exact:true}).click();
  const card=page.getByRole('button',{name:'Open peak shhhhh🎀 playlist',exact:true});await card.waitFor({timeout:15000});await card.click();
  await page.getByRole('button',{name:'Play playlist',exact:true}).waitFor({timeout:15000});
  assert.equal(await page.locator('main .track-row').count(),100);
  await page.getByRole('button',{name:'Play playlist',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.player-track strong')?.textContent==='Dracula (with JENNIE)');
  await page.setViewportSize({width:390,height:844});await page.locator('main').evaluate(el=>el.scrollTop=0);await page.screenshot({path:'.run/playlist-mobile.png'});
  assert.equal(await page.evaluate(()=>document.querySelector('main').scrollWidth>document.querySelector('main').clientWidth),false);
  const art=page.locator('.player-track img');await art.waitFor({timeout:20000});await page.waitForFunction(()=>{const img=document.querySelector('.player-track img');return img?.complete&&img.naturalWidth>0});
  await page.getByRole('button',{name:'Queue',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('main .track-row').length===99);
  assert.equal(await page.locator('main .track-title').first().textContent(),'Fair Trade (with Travis Scott)');
  await page.getByRole('button',{name:'Next track',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.player-track strong')?.textContent==='Fair Trade (with Travis Scott)');
  // A fresh browser has no local storage from the first session.
  const second=await browser.newPage({viewport:{width:1024,height:640}});await second.goto('http://127.0.0.1:3217/#/home');await second.addStyleTag({content:'ludicord-devtools{display:none!important}'});
  await second.getByRole('button',{name:'Your library',exact:true}).click();await second.getByRole('button',{name:'Open peak shhhhh🎀 playlist',exact:true}).waitFor();
  assert.equal(errors.length,0);
  console.log(JSON.stringify({playlist:'peak shhhhh🎀',reviewSongs:100,snapshotNotice:true,queuedAfterFirst:99,nextSong:'Fair Trade (with Travis Scott)',trackArtwork:true,freshBrowserLibrary:true,mobileOverflow:false,pageErrors:errors}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
