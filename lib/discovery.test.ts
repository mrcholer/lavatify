import test from 'node:test';
import assert from 'node:assert/strict';
import { demoMatches, moods } from './discovery';
import { catalogue } from './music';

test('demo search covers every local track and matches titles and artists', () => {
  assert.deepEqual(demoMatches(''), catalogue);
  assert.deepEqual(demoMatches('  Mira SOL '), [catalogue[1], catalogue[5]]);
  assert.deepEqual(demoMatches('somewhere'), [catalogue[3]]);
  assert.deepEqual(demoMatches('unknown song'), []);
});

test('every discovery shortcut maps to playable demo IDs without inventing results', () => {
  for (const mood of moods) {
    const ids = demoMatches(mood.query).map(track => track.id);
    assert.deepEqual(new Set(ids), new Set(mood.tracks));
    assert.ok(ids.includes(mood.cover));
    assert.deepEqual(demoMatches(mood.name), demoMatches(mood.query));
  }
});
