const assert = require('node:assert/strict');
const { chromium } = require(process.env.LAVATIFY_PLAYWRIGHT_PATH || '@playwright/test');
(async () => {
 const browser = await chromium.launch({headless:true,args:['--disable-gpu']});
 const page = await browser.newPage({viewport:{width:1280,height:720}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 // Layout checks need a scrollable list even without access to music providers.
 const offline = process.argv.includes('--offline');
 if (offline) {
  const tracks = Array.from({length: 24}, (_, i) => ({
   id: 'layout-' + i, title: 'Layout sample ' + i, artist: 'Sample artist', duration: 200000, color: '#685796'
  }));
  await page.route('**/api/search*', route => route.fulfill({json:{tracks, artists:[], albums:[]}}));
 }
 await page.goto('http://127.0.0.1:3217/');
 await page.addStyleTag({content:'ludicord-devtools{display:none!important}'});
 await page.getByRole('button',{name:'Search',exact:true}).click();
 if (offline) {
  await page.getByRole('button', {name:'Layout sample 0', exact:true}).waitFor();
 } else {
  await page.getByRole('textbox',{name:'Search songs, artists and albums'}).fill('Daft Punk');
  await page.getByRole('button',{name:'Daft Punk Artist',exact:true}).first().waitFor({timeout:30000});
 }
 const sizes=[[1440,900],[1280,720],[1024,576],[800,600],[640,360],[560,315],[390,844],[360,640],[320,568],[844,390]];
 const results=[];
 for (const [width,height] of sizes) {
  await page.setViewportSize({width,height});
  await page.locator('main').evaluate(el=>el.scrollTop=0);
  const initial=await page.evaluate(()=>{
   const main=document.querySelector('main'),player=document.querySelector('.player'),nav=document.querySelector('.sidebar nav');
   const bounds=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height}};
   return {main:bounds(main),player:bounds(player),nav:bounds(nav),bodyScroll:document.documentElement.scrollHeight-innerHeight,horizontal:main.scrollWidth-main.clientWidth,viewport:innerHeight};
  });
  assert.equal(initial.bodyScroll,0,`document scrolls at ${width}x${height}`);
  assert.ok(initial.horizontal<=1,`content overflows horizontally at ${width}x${height}`);
  assert.ok(initial.main.bottom<=initial.player.y+1,`player covers content at ${width}x${height}`);
  assert.ok(initial.main.height>=100,`content height too small at ${width}x${height}`);
  assert.ok(initial.player.bottom<=height+1,`player outside window at ${width}x${height}`);
  if(width<=600)assert.ok(initial.player.bottom<=initial.nav.y+1,`player covers navigation at ${width}x${height}`);
  const scrolled=await page.locator('main').evaluate(el=>{el.scrollTop=el.scrollHeight;return {position:el.scrollTop,max:el.scrollHeight-el.clientHeight}});
  assert.ok(scrolled.position>0);assert.ok(Math.abs(scrolled.position-scrolled.max)<2);
  const sticky=await page.locator('.browser-search').boundingBox();
  if(height>560)assert.ok(sticky.y>=initial.main.y-1&&sticky.y<initial.main.y+40,`search is not reachable at ${width}x${height}`);
  else assert.equal(await page.locator('.browser-search').evaluate(el=>getComputedStyle(el).position),'static',`short frames need the search toolbar to scroll away`);
  await page.getByRole('button',{name:'Open room details'}).click();
  const modal=await page.locator('.room-dialog').boundingBox();
  assert.ok(modal.x>=0&&modal.y>=0&&modal.x+modal.width<=width+1&&modal.y+modal.height<=height+1,`room panel out of frame at ${width}x${height}`);
  await page.locator('.room-panel').evaluate(el=>el.scrollTop=el.scrollHeight);
  await page.getByRole('tab',{name:'Playback',exact:true}).click();
  await page.getByRole('slider',{name:'Room volume in settings',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.room-dialog').evaluate(el=>el.open),false);
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'Open room details');
  await page.locator('main').evaluate(el=>el.scrollTop=0);
  await page.getByRole('button',{name:'Expand player',exact:true}).click();
  const expanded=page.getByRole('dialog',{name:'Now playing'});
  await expanded.waitFor();
  const overflow=await expanded.evaluate(el=>[el.scrollWidth-el.clientWidth,el.scrollHeight-el.clientHeight]);
  assert.deepEqual(overflow,[0,0],`expanded player overflows at ${width}x${height}`);
  await page.keyboard.press('Escape');
  await expanded.waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'Expand player');
  if(width===1280||width===390||width===640)await page.screenshot({path:`preview-layout-${width}.png`});
  results.push({width,height,contentHeight:Math.round(initial.main.height),scroll:scrolled.position});
 }
 for(const [width,height] of [[1280,720],[640,360],[390,844],[320,568]]) {
  await page.setViewportSize({width,height});
  for(const name of ['Listening room','Queue','Your library']) {
   await page.getByRole('button',{name,exact:true}).click();
   const bounds=await page.locator('main').evaluate(el=>({overflow:el.scrollWidth-el.clientWidth,bottom:el.getBoundingClientRect().bottom,scroll:el.scrollTop}));
   const player=await page.locator('.player').boundingBox();
   assert.ok(bounds.overflow<=1,`${name} overflows at ${width}x${height}`);
   assert.ok(bounds.bottom<=player.y+1,`${name} overlaps the player`);
   assert.equal(bounds.scroll,0,`${name} retained an old scroll position`);
   if(name==='Listening room'&&(width===1280||width===390))await page.screenshot({path:`preview-room-${width}.png`});
  }
 }
 await page.setViewportSize({width:390,height:844});
 await page.locator('.app-shell').evaluate(el=>{el.style.setProperty('--ludicord-safe-top','24px');el.style.setProperty('--ludicord-safe-bottom','20px');el.style.setProperty('--ludicord-safe-left','8px');el.style.setProperty('--ludicord-safe-right','8px')});
 const safe=await page.evaluate(()=>({header:document.querySelector('.topbar').getBoundingClientRect().top,nav:document.querySelector('.sidebar nav').getBoundingClientRect().bottom}));
 assert.ok(safe.header>=24);assert.ok(safe.nav<=824);
 await page.getByRole('button',{name:'Queue',exact:true}).click();assert.equal(await page.locator('main').evaluate(el=>el.scrollTop),0);
 assert.equal(errors.length,0);console.log(JSON.stringify({viewports:results,safeArea:safe,errors}));
 await browser.close();
})().catch(e=>{console.error(e.stack);process.exit(1)});
