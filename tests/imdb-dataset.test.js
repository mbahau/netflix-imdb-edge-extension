'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const dataset = require('../lib/imdb-dataset.js');

test('parseRatingsTsv parses unsorted TSV and lookupByImdbId finds exact ratings and votes', () => {
  const sampleTsv = [
    'tconst\taverageRating\tnumVotes',
    'tt49855692\t6.7\t4284',
    'tt1196946\t8.2\t270229',
    'tt0111161\t9.3\t2950000',
    'invalid\t5.0\t10',
    'tt31841170\t5.7\t1014'
  ].join('\n');

  const index = dataset.parseRatingsTsv(sampleTsv, { runDate: '2026-12-31', syncedAt: 1000 });
  assert.equal(index.count, 4);
  assert.equal(index.runDate, '2026-12-31');

  assert.ok(index.ids[0] < index.ids[1]);
  assert.ok(index.ids[1] < index.ids[2]);
  assert.ok(index.ids[2] < index.ids[3]);

  assert.deepEqual(dataset.lookupByImdbId(index, 'tt49855692'), {
    rating: '6.7',
    votes: 4284,
    votesFormatted: '4.3K'
  });
  assert.deepEqual(dataset.lookupByImdbId(index, 'tt1196946'), {
    rating: '8.2',
    votes: 270229,
    votesFormatted: '270.2K'
  });
  assert.deepEqual(dataset.lookupByImdbId(index, 'tt0111161'), {
    rating: '9.3',
    votes: 2950000,
    votesFormatted: '3.0M'
  });
  assert.equal(dataset.lookupByImdbId(index, 'tt99999999'), null);
  assert.equal(dataset.lookupByImdbId(index, 'bad-id'), null);
});

test('formatVoteCount formats thousands and millions cleanly', () => {
  assert.equal(dataset.formatVoteCount(0), null);
  assert.equal(dataset.formatVoteCount(420), '420');
  assert.equal(dataset.formatVoteCount(4284), '4.3K');
  assert.equal(dataset.formatVoteCount(1250000), '1.3M');
});

test('createImdbDatasetStore syncs, caches in memory, and serves lookups', async () => {
  const rows = ['tconst\taverageRating\tnumVotes'];
  for (let i = 1; i <= 120; i += 1) {
    rows.push(`tt${String(i).padStart(7, '0')}\t7.5\t${i * 10}`);
  }
  rows.push('tt49855692\t6.7\t4284');
  const tsv = rows.join('\n');

  const store = dataset.createImdbDatasetStore({
    useIdb: false,
    fetch: async () => ({
      ok: true,
      status: 200,
      headers: {
        get(name) {
          return name === 'x-amz-meta-run-date' ? '2026-12-31' : null;
        }
      }
    }),
    decompress: async () => tsv,
    now: () => 5000
  });

  const before = await store.getStatus();
  assert.equal(before.ready, false);

  const after = await store.sync({ force: true });
  assert.equal(after.ready, true);
  assert.equal(after.count, 121);
  assert.equal(after.runDate, '2026-12-31');

  assert.deepEqual(await store.lookup('tt49855692'), {
    rating: '6.7',
    votes: 4284,
    votesFormatted: '4.3K'
  });
});
