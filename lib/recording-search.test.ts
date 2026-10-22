import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LavalinkResponse, Track as Recording } from 'shoukaku';
import { searchRecordings } from './recording-search';
import { MusicBot } from '../server/bot';
import { RecordingUnavailableError } from './playback';

const song = { id: 'search-test', title: 'Sunflower', artist: 'Post Malone', duration: 158000, color: '#333' };
const original: Recording = { encoded: 'original', info: { identifier: 'original', sourceName: 'youtube', title: song.title,
  author: song.artist, length: song.duration, isSeekable: true, isStream: false, position: 0, uri: 'https://example.test/original' }, pluginInfo: {} };
const search: LavalinkResponse = { loadType: 'search' as any, data: [original] };
const empty: LavalinkResponse = { loadType: 'empty' as any, data: {} };

test('temporary proxy failures and unreadable HTML recover within three searches', async () => {
  const delays: number[] = [], identifiers: string[] = [];
  const result = await searchRecordings(async id => {
    identifiers.push(id);
    if (identifiers.length === 1) throw Object.assign(new Error('Bad gateway'), { status: 502 });
    if (identifiers.length === 2) return undefined;
    return search;
  }, 'ytsearch:Post Malone Sunflower', async ms => { delays.push(ms); });
  assert.deepEqual(result, [original]);
  assert.equal(identifiers.length, 3);
  assert.equal(new Set(identifiers).size, 1);
  assert.deepEqual(delays, [350, 1000]);
});

test('source exceptions remain failures; valid empty results and bad credentials are not retried', async () => {
  let calls = 0;
  await assert.rejects(searchRecordings(async () => {
    calls++;
    return { loadType: 'error' as any, data: { message: 'Source unavailable', severity: 'fault', cause: 'Upstream timeout' } };
  }, 'ytsearch:test', async () => {}), /Source unavailable/);
  assert.equal(calls, 3);
  calls = 0;
  assert.deepEqual(await searchRecordings(async () => { calls++; return empty; }, 'scsearch:test'), []);
  assert.equal(calls, 1);
  calls = 0;
  await assert.rejects(searchRecordings(async () => {
    calls++; throw Object.assign(new Error('Unauthorized'), { status: 401 });
  }, 'ytsearch:test', async () => {}), /Unauthorized/);
  assert.equal(calls, 1);
});

test('another successful source cancels unnecessary retries during backoff', async () => {
  let calls = 0, matched = false;
  await assert.rejects(searchRecordings(async () => {
    calls++; throw new Error('Temporary outage');
  }, 'scsearch:test', async () => { matched = true; }, () => !matched), /Temporary outage/);
  assert.equal(calls, 1);
});

test('simultaneous requests share a search and successful matches work despite another source failing', async () => {
  const bot = new MusicBot(); const identifiers: string[] = [];
  bot.start = async () => {};
  bot.nodes.getIdealNode = (() => ({ rest: { resolve: async (id: string) => {
    identifiers.push(id);
    if (id.startsWith('scsearch:')) throw Object.assign(new Error('Forbidden'), { status: 403 });
    return search;
  } } })) as any;
  try {
    const results = await Promise.all([bot.resolve(song), bot.resolve(song), bot.resolve(song)]);
    assert.deepEqual(results, [[original], [original], [original]]);
    assert.equal(identifiers.length, 3);
    assert.equal(bot.searches.size, 0);
    await bot.resolve(song);
    assert.equal(identifiers.length, 3);
  } finally { clearInterval(bot.watchdog); await bot.client.destroy(); }
});

test('an empty secondary source cannot turn a node outage into an unavailable recording', async () => {
  const bot = new MusicBot(); bot.start = async () => {};
  let repaired = false;
  bot.nodes.getIdealNode = (() => ({ rest: { resolve: async (id: string) => {
    if (repaired) return search;
    if (id.startsWith('scsearch:')) return empty;
    throw Object.assign(new Error('Unauthorized'), { status: 401 });
  } } })) as any;
  try {
    await assert.rejects(bot.resolve(song), error => error instanceof Error && !(error instanceof RecordingUnavailableError) && /queue is saved/.test(error.message));
    assert.equal(bot.searches.size, 0);
    assert.equal(bot.recordings.size, 0);
    repaired = true;
    assert.deepEqual(await bot.resolve(song), [original]);
  } finally { clearInterval(bot.watchdog); await bot.client.destroy(); }
});
