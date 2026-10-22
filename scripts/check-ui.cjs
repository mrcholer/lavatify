const assert = require('node:assert/strict');
const { chromium } = require(process.env.LAVATIFY_PLAYWRIGHT_PATH || '@playwright/test');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--disable-gpu']});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[];page.on('console',m=>{if(m.type()==='error')console.log('Console error',m.text())});page.on('pageerror',e=>{errors.push(e.message);console.log('Page error:',e.message)});page.on('response',async r=>{if(r.url().includes('/api/search'))console.log('Search response',r.url(),r.status(),(await r.text()).slice(0,150))});
 await page.goto('http://127.0.0.1:3217/');await page.addStyleTag({content:'ludicord-devtools{display:none!important}'});await page.getByRole('button',{name:'Search',exact:true}).click();
 await page.getByRole('textbox',{name:'Search songs, artists and albums'}).fill('Daft Punk');
 await page.getByRole('button',{name:'Daft Punk Artist',exact:true}).first().waitFor({timeout:20000});
 await page.screenshot({path:'preview-search.png',fullPage:true});
 await page.getByRole('button',{name:'Daft Punk Artist',exact:true}).first().click();
 await page.getByRole('heading',{name:'Albums & releases'}).waitFor({timeout:15000});
 await page.getByRole('textbox',{name:'Search this artist’s music'}).fill('Discovery');
 await page.screenshot({path:'preview-artist.png',fullPage:true});console.log('Artist albums',await page.locator('.catalogue-card').count());const album=page.locator('.catalogue-card').filter({has:page.locator('strong',{hasText:/^Discovery$/})}).first();await album.click();
 try{await page.getByRole('textbox',{name:'Search this album only'}).waitFor({timeout:15000})}catch(e){console.log('Failure body',await page.locator('body').innerText());await page.screenshot({path:'preview-failure.png',fullPage:true});throw e;}
 const songCount=await page.locator('.music-browser .track-row').count();await page.getByRole('textbox',{name:'Search this album only'}).fill('Harder');
 const filtered=await page.locator('.music-browser .track-row').count();await page.screenshot({path:'preview-album.png',fullPage:true});
 const images=await page.locator('.music-browser img').evaluateAll(images=>images.map(i=>({loaded:i.complete&&i.naturalWidth>0,src:i.getAttribute('src')})));
 await page.getByRole('button',{name:'Harder, Better, Faster, Stronger',exact:true}).click();
 await page.waitForTimeout(800);const player=await page.locator('.player-track strong').textContent();
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'preview-mobile.png',fullPage:true});
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
 assert.equal(errors.length,0);assert.equal(songCount,14);assert.equal(filtered,1);assert.equal(player,'Harder, Better, Faster, Stronger');assert.ok(images.length>0&&images.every(i=>i.loaded));assert.equal(overflow,false);console.log(JSON.stringify({errors,songCount,filtered,player,images,overflow}));await browser.close();
})().catch(e=>{console.error(e.message);process.exit(1)});
