'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const providers = require('../lib/rating-providers.js');

function mockJsonResponse(body, ok = true, status = 200) {
  return {
    ok,
    status,
    async json() {
      return body;
    }
  };
}

test('parseOmdbResponse extracts IMDb rating, votes, RT, metascore, and URL', () => {
  const parsed = providers.parseOmdbResponse({
    Response: 'True',
    Title: 'Inception',
    Year: '2010',
    Type: 'movie',
    imdbID: 'tt1375666',
    imdbRating: '8.8',
    imdbVotes: '2,500,000',
    Metascore: '74',
    Ratings: [
      { Source: 'Internet Movie Database', Value: '8.8/10' },
      { Source: 'Rotten Tomatoes', Value: '87%' }
    ]
  });

  assert.equal(parsed.found, true);
  assert.equal(parsed.rating, '8.8');
  assert.equal(parsed.rottenTomatoes, '87%');
  assert.equal(parsed.metascore, '74');
  assert.equal(parsed.imdbUrl, 'https://www.imdb.com/title/tt1375666/');
  assert.equal(parsed.source, 'omdb');
});

test('lookupRating uses OMDb first when API key is provided', async () => {
  const calls = [];
  const fakeFetch = async (url) => {
    calls.push(url);
    return mockJsonResponse({
      Response: 'True',
      Title: 'Dark',
      Year: '2017–2020',
      Type: 'series',
      imdbID: 'tt5753856',
      imdbRating: '8.7',
      imdbVotes: '450,000',
      Ratings: []
    });
  };

  const result = await providers.lookupRating(
    { title: 'Dark', year: 2017, type: 'series' },
    { providerMode: 'auto', omdbApiKey: 'testkey', fetch: fakeFetch }
  );

  assert.equal(result.found, true);
  assert.equal(result.rating, '8.7');
  assert.equal(result.source, 'omdb');
  assert.equal(calls.length, 1);
  assert.match(calls[0], /omdbapi\.com/);
});

test('lookupRating falls back to Cinemeta when no OMDb key is configured', async () => {
  const fakeFetch = async (url) => {
    if (url.includes('/catalog/series/')) {
      return mockJsonResponse({
        metas: [
          {
            id: 'tt0903747',
            type: 'series',
            name: 'Breaking Bad',
            releaseInfo: '2008-2013',
            imdbRating: '9.5'
          }
        ]
      });
    }
    return mockJsonResponse({ metas: [] });
  };

  const result = await providers.lookupRating(
    { title: 'Breaking Bad', year: 2008, type: 'series' },
    { providerMode: 'auto', omdbApiKey: '', fetch: fakeFetch }
  );

  assert.equal(result.found, true);
  assert.equal(result.rating, '9.5');
  assert.equal(result.imdbId, 'tt0903747');
  assert.equal(result.source, 'cinemeta');
});

test('fetchFromCinemeta fetches meta endpoint when search result lacks imdbRating', async () => {
  const fakeFetch = async (url) => {
    if (url.includes('/catalog/movie/')) {
      return mockJsonResponse({
        metas: [{ id: 'tt0133093', type: 'movie', name: 'The Matrix', releaseInfo: '1999' }]
      });
    }
    if (url.includes('/meta/movie/tt0133093.json')) {
      return mockJsonResponse({
        meta: {
          id: 'tt0133093',
          type: 'movie',
          name: 'The Matrix',
          releaseInfo: '1999',
          imdbRating: '8.7'
        }
      });
    }
    return mockJsonResponse({ metas: [] });
  };

  const result = await providers.fetchFromCinemeta(
    { title: 'The Matrix', year: 1999, type: 'movie' },
    fakeFetch
  );

  assert.equal(result.found, true);
  assert.equal(result.rating, '8.7');
  assert.equal(result.imdbUrl, 'https://www.imdb.com/title/tt0133093/');
});

test('lookupRating handles OMDb invalid key error cleanly in omdb-only mode', async () => {
  const fakeFetch = async () =>
    mockJsonResponse({ Response: 'False', Error: 'Invalid API key!' });

  await assert.rejects(
    () =>
      providers.lookupRating(
        { title: 'Inception' },
        { providerMode: 'omdb', omdbApiKey: 'badkey', fetch: fakeFetch }
      ),
    /Invalid OMDb API key/
  );
});

test('fetchFromCinemeta breaks exact title ties using popularity (e.g. The Mentalist series over obscure movie)', async () => {
  const fakeFetch = async (url) => {
    if (url.includes('/catalog/movie/')) {
      return mockJsonResponse({
        metas: [{ id: 'tt2111458', type: 'movie', name: 'The Mentalist', releaseInfo: '2011' }]
      });
    }
    if (url.includes('/catalog/series/')) {
      return mockJsonResponse({
        metas: [{ id: 'tt1196946', type: 'series', name: 'The Mentalist', releaseInfo: '2008–2015' }]
      });
    }
    if (url.includes('/meta/movie/tt2111458.json')) {
      return mockJsonResponse({
        meta: { id: 'tt2111458', type: 'movie', name: 'The Mentalist', releaseInfo: '2011', imdbRating: '7.2', popularity: 0.02 }
      });
    }
    if (url.includes('/meta/series/tt1196946.json')) {
      return mockJsonResponse({
        meta: { id: 'tt1196946', type: 'series', name: 'The Mentalist', releaseInfo: '2008–2015', imdbRating: '8.2', popularity: 6.75, awards: 'Nominated' }
      });
    }
    return mockJsonResponse({ metas: [] });
  };

  const result = await providers.fetchFromCinemeta({ title: 'The Mentalist' }, fakeFetch);
  assert.equal(result.found, true);
  assert.equal(result.imdbId, 'tt1196946');
  assert.equal(result.type, 'series');
  assert.equal(result.rating, '8.2');
});

test('lookupRating uses Official IMDb suggestion + daily dataset before Cinemeta', async () => {
  const calls = [];
  const fakeFetch = async (url) => {
    calls.push(url);
    if (url.includes('v3.sg.media-imdb.com/suggestion/')) {
      return mockJsonResponse({
        d: [
          { id: 'tt49855692', l: 'John Doe', y: 2026, qid: 'movie', rank: 1753 },
          { id: 'tt42171078', l: 'John Doe', qid: 'movie', rank: 13008 }
        ]
      });
    }
    throw new Error(`Unexpected fallback call: ${url}`);
  };

  const fakeDatasetStore = {
    async lookup(id) {
      if (id === 'tt49855692') return { rating: '6.7', votes: 4284, votesFormatted: '4.3K' };
      return null;
    }
  };

  const result = await providers.lookupRating(
    { title: 'John Doe' },
    { providerMode: 'auto', omdbApiKey: '', datasetStore: fakeDatasetStore, fetch: fakeFetch }
  );

  assert.equal(result.found, true);
  assert.equal(result.imdbId, 'tt49855692');
  assert.equal(result.rating, '6.7');
  assert.equal(result.votes, '4.3K');
  assert.equal(result.source, 'imdb');
  assert.equal(calls.length, 1);
});

test('fetchFromImdbOfficial breaks exact title ties using IMDb live popularity rank (John Doe 2026 over 2002 series)', async () => {
  const fakeFetch = async () =>
    mockJsonResponse({
      d: [
        { id: 'tt49855692', l: 'John Doe', y: 2026, qid: 'movie', rank: 1753 },
        { id: 'tt0320038', l: 'John Doe', y: 2002, qid: 'tvSeries', rank: 12000 }
      ]
    });

  const fakeDatasetStore = {
    async lookup(id) {
      if (id === 'tt49855692') return { rating: '6.7', votes: 4284, votesFormatted: '4.3K' };
      if (id === 'tt0320038') return { rating: '7.8', votes: 8600, votesFormatted: '8.6K' };
      return null;
    }
  };

  const result = await providers.fetchFromImdbOfficial({ title: 'John Doe' }, fakeDatasetStore, fakeFetch);
  assert.equal(result.found, true);
  assert.equal(result.imdbId, 'tt49855692');
  assert.equal(result.type, 'movie');
  assert.equal(result.rating, '6.7');
  assert.equal(result.votes, '4.3K');
});
