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
    const rows = page.locator('.room-queue .track-row');
    await page.route('**/api/search*', route => route.fulfill({ status: 503, json: { error: 'Offline' } }));
    await page.goto('http://127.0.0.1:3217/');
    await page.getByText('Local demo', { exact: true }).waitFor();
    await page.locator('.room-hero').waitFor();
    await page.addStyleTag({ content: 'ludicord-devtools { display:none!important }' });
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
    await page.mouse.move(1, 1); // Hover replaces the row number with a play icon.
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
    assert.deepEqual(errors, []);
    console.log('Demo search, requests, queue filtering and ordering, playback, and focus restoration passed.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
