const assert=require('node:assert/strict');
const {chromium}=require(process.env.LAVATIFY_PLAYWRIGHT_PATH||'@playwright/test');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--disable-gpu']});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];let requests=0;
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.url().includes('/api/artwork?track=sp-5yvVYFDUpbnjcnRBgjwTzM'))console.log('Cover response',r.status(),new URL(r.url()).search)});
  // Reproduce a temporary failed cover request without changing saved music.
  await page.route('**/api/artwork?track=sp-5yvVYFDUpbnjcnRBgjwTzM*',async route=>{requests++;if(requests===1)await route.fulfill({status:502,headers:{'Cache-Control':'no-store'},body:''});else await route.continue()});
  await page.goto('http://127.0.0.1:3217/#/home');await page.addStyleTag({content:'ludicord-devtools{display:none!important}'});
  await page.getByRole('button',{name:'Your library',exact:true}).click();
  await page.getByRole('button',{name:'Open peak shhhhh🎀 playlist',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('main .track-row').length===100);
  const rows=page.locator('main .track-row'),covers=[];
  for(let index=0;index<12;index++){
   const row=rows.nth(index);await row.scrollIntoViewIfNeeded();
   try{await page.waitForFunction(index=>{const img=document.querySelectorAll('main .track-row')[index]?.querySelector('.artwork img');return img?.complete&&img.naturalWidth>0},index,{timeout:45000})}
   catch(error){console.log('Missing cover',index,await row.innerText(),await row.locator('.artwork').innerHTML());await page.screenshot({path:'.run/cover-failure.png'});throw error}
   covers.push(await row.locator('.track-title').innerText());
  }
  assert.ok(requests>=2,'temporary image failure must retry');assert.equal(errors.length,0);
  await rows.first().scrollIntoViewIfNeeded();await page.screenshot({path:'.run/imported-track-covers.png'});
  console.log(JSON.stringify({covers,temporaryFailureRecovered:true,requests,pageErrors:errors}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
