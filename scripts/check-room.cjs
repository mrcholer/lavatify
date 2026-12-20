// Run against a fresh, isolated demo room. No catalogue or Discord login is required.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.LAVATIFY_PLAYWRIGHT_PATH || '@playwright/test');

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const button = name => page.getByRole('button', { name, exact: true });
    const rows = page.locator('.room-queue .queue-track-row');
    await page.route('**/api/search*', route => route.fulfill({ status: 503, json: { error: 'Offline' } }));
    await page.goto('http://127.0.0.1:3217/');
    await page.getByText('Local demo', { exact: true }).waitFor();
    await page.locator('.room-hero').waitFor();
    await page.addStyleTag({ content: 'ludicord-devtools { display:none!important }' });
    assert.equal(await page.locator('html').getAttribute('lang'),'en');
    assert.equal(await page.title(),'Lavatify · Listening room');
    await page.keyboard.press('/');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Search music for the room');
    await page.keyboard.type('Mira Sol');
    await page.keyboard.press('Enter');
    await page.getByText('Demo songs', { exact: true }).waitFor();
    assert.equal(await page.locator('.music-browser .track-row').count(), 2);
    await button('Listening room').click();
    await page.getByRole('button', { name: /Road trip/ }).click();
    await button('Add Take the long way to queue').click();
    await button('Queue').click();
    await button('Remove Take the long way').waitFor();
    assert.equal(await rows.count(), 4);
    const filter = page.getByRole('searchbox', { name: 'Filter queue' });
    await filter.fill('low tide');
    assert.equal(await rows.count(), 1);
    assert.equal(await rows.locator('.track-number span').innerText(), '4');
    await button('Move Take the long way up').click();
    await page.mouse.move(1, 1); // Hover replaces the row number with the drag handle.
    await rows.locator('.track-number span').filter({ hasText: /^3$/ }).waitFor();
    await filter.fill('Local Player');
    await button('Remove Take the long way').click();
    await button('Clear filter').click();
    assert.equal(await rows.count(), 3);
    await button('Listening room').click();
    await page.getByText('3 songs · 10:58', { exact:true }).waitFor();
    await page.locator('.room-hero .primary-button').click();
    await page.locator('.player').getByRole('button', {name:'Pause',exact:true}).click();
    await page.locator('.hero-status').filter({hasText:'Paused'}).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await button('Open room details').click();
    await page.getByRole('tab', { name: 'Playback' }).click();
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Open room details');
    await button('Expand player').click();
    const expanded=page.getByRole('dialog',{name:'Now playing'});
    await expanded.waitFor();
    const theme=expanded.getByRole('combobox',{name:'Color theme'});
    await theme.selectOption('Ocean');
    const accent=()=>page.locator('.app-shell').evaluate(el=>el.style.getPropertyValue('--accent'));
    assert.equal(await accent(),'#86d0ff');
    const volume=expanded.getByRole('slider',{name:'Room volume'});
    const level=await volume.inputValue();
    await expanded.getByRole('button',{name:'Mute room',exact:true}).click();
    await expanded.getByRole('button',{name:'Unmute room'}).waitFor();
    assert.equal(await volume.inputValue(),'0');
    await expanded.getByRole('button',{name:'Unmute room'}).click();
    await expanded.getByRole('button',{name:'Mute room',exact:true}).waitFor();
    assert.equal(await volume.inputValue(),level);
    await page.reload();
    await page.locator('.room-hero').waitFor();
    await page.addStyleTag({content:'ludicord-devtools { display:none!important }'});
    assert.equal(await accent(),'#86d0ff');
    await button('Expand player').click();
    await expanded.waitFor();
    await page.keyboard.press('Space');
    await expanded.getByRole('button',{name:'Pause',exact:true}).waitFor();
    await page.keyboard.press('Space');
    await expanded.getByRole('button',{name:'Play',exact:true}).waitFor();
    await theme.selectOption('Artwork');
    await page.waitForFunction(()=>document.querySelector('.app-shell').style.getPropertyValue('--accent').startsWith('hsl'));
    const color=await accent();
    await expanded.getByRole('button',{name:'Queue · 3'}).click();
    await page.setViewportSize({width:1280,height:800});
    await button('Reorder Somewhere by the sea').dragTo(button('Reorder Night windows'));
    const first=rows.first().locator('.track-title');
    await first.filter({hasText:'Somewhere by the sea'}).waitFor();
    await button('Reorder Somewhere by the sea').press('ArrowDown');
    await first.filter({hasText:'Night windows'}).waitFor();
    await button('Play Golden hour, again next').click();
    await rows.first().locator('.next-label').waitFor();
    assert.equal(await first.innerText(),'Golden hour, again');
    await button('Remove Golden hour, again').click();
    await button('Undo').click();
    await rows.first().locator('.next-label').waitFor();
    await first.click();
    await page.locator('.player-track-copy strong').filter({hasText:'Golden hour, again'}).waitFor();
    await page.waitForFunction(old=>{
      const next=document.querySelector('.app-shell').style.getPropertyValue('--accent');
      return next.startsWith('hsl') && old!==next;
    },color);
    assert.equal(await rows.count(),2);
    await button('Queue A softer kind of evening again').click();
    await button('Remove A softer kind of evening').waitFor();
    await button('Queue A softer kind of evening again').click();
    await button('Add anyway').waitFor();
    assert.equal(await rows.count(),3);
    await button('Add anyway').click();
    await rows.nth(3).waitFor();
    assert.equal(await rows.count(),4);
    // Exercise touch events on the same room and confirm reduced motion while playing.
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({reducedMotion:'reduce'});
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
    async function swipe(locator, distance){
      const box=await locator.boundingBox();
      const move=(type,offset)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[
        {x:box.x+box.width/2,y:box.y+box.height/2+offset}
      ]});
      await move('touchStart',0);
      await move('touchMove',distance/2);
      await move('touchMove',distance);
      await move('touchEnd',0);
    }
    await swipe(button('Expand player'),-100);
    await expanded.waitFor();
    assert.equal(await expanded.locator('.vinyl.spinning').evaluate(el=>getComputedStyle(el).animationName),'none');
    await swipe(expanded.locator('.record-sleeve'),100);
    await expanded.waitFor({state:'hidden'});
    await rows.first().scrollIntoViewIfNeeded();
    const expected=await rows.nth(1).locator('.track-title').innerText();
    await swipe(rows.first().locator('.drag-handle'),60);
    await first.filter({hasText:expected}).waitFor();
    await page.locator('.player').getByRole('button',{name:'Pause',exact:true}).click();
    assert.deepEqual(errors, []);
    console.log('Demo search, ordering, undo, duplicates, recent requests, theme, volume, playback, focus, touch and reduced motion passed.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
