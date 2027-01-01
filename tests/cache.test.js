'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRatingCache } = require('../lib/cache.js');

function createMemoryStorage() {
  const data = {};
  return {
    data,
    async get(key) {
      return { [key]: data[key] };
    },
    async set(obj) {
      Object.assign(data, obj);
    },
    async remove(key) {
      delete data[key];
    }
  };
}

test('cache stores, retrieves, persists, and clears values', async () => {
  const storage = createMemoryStorage();
  const cache = createRatingCache({ storage, now: () => 1000 });

  await cache.set('dark||series', { found: true, rating: '8.7' });
  await cache.set('unknown||', { found: false, rating: null });
  await cache.flush();

  const stats = await cache.stats();
  assert.deepEqual(stats, { total: 2, found: 1, misses: 1 });

  const reloaded = createRatingCache({ storage, now: () => 1500 });
  assert.deepEqual(await reloaded.get('dark||series'), { found: true, rating: '8.7' });

  await reloaded.clear();
  assert.equal(await reloaded.get('dark||series'), undefined);
  assert.deepEqual(await reloaded.stats(), { total: 0, found: 0, misses: 0 });
});

test('cache expires misses faster than found ratings', async () => {
  let now = 1000;
  const cache = createRatingCache({
    foundTtlMs: 1000,
    missTtlMs: 200,
    now: () => now
  });

  await cache.set('hit||', { found: true, rating: '8.1' });
  await cache.set('miss||', { found: false, rating: null });

  now = 1250;
  assert.equal(await cache.get('miss||'), undefined);
  assert.deepEqual(await cache.get('hit||'), { found: true, rating: '8.1' });

  now = 2100;
  assert.equal(await cache.get('hit||'), undefined);
});

test('cache enforces maxEntries by evicting oldest entries', async () => {
  let now = 100;
  const cache = createRatingCache({ maxEntries: 2, now: () => now });

  await cache.set('a||', { found: true, rating: '7.0' });
  now = 200;
  await cache.set('b||', { found: true, rating: '7.5' });
  now = 300;
  await cache.set('c||', { found: true, rating: '8.0' });

  assert.equal(await cache.get('a||'), undefined);
  assert.deepEqual(await cache.get('b||'), { found: true, rating: '7.5' });
  assert.deepEqual(await cache.get('c||'), { found: true, rating: '8.0' });
});
