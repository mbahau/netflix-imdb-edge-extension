'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const utils = require('../lib/title-utils.js');

test('cleanTitle strips Netflix noise, ranks, and quotes', () => {
  assert.equal(utils.cleanTitle('  Breaking Bad: Season 5  '), 'Breaking Bad');
  assert.equal(utils.cleanTitle('Stranger Things - Official Trailer'), 'Stranger Things');
  assert.equal(utils.cleanTitle('1. Squid Game'), 'Squid Game');
  assert.equal(utils.cleanTitle('#3 "Wednesday"'), 'Wednesday');
  assert.equal(utils.cleanTitle('The Crown (Limited Series)'), 'The Crown');
  assert.equal(utils.cleanTitle('Featured Content: Chiranjeevi’s Megaverse'), 'Chiranjeevi’s Megaverse');
});

test('isValidTitle rejects UI labels and durations', () => {
  assert.equal(utils.isValidTitle('Play'), false);
  assert.equal(utils.isValidTitle('More Info'), false);
  assert.equal(utils.isValidTitle('2024'), false);
  assert.equal(utils.isValidTitle('1h 45m'), false);
  assert.equal(utils.isValidTitle('LOGO_UNBRANDED_STACKED|68e97e20-f918-11f1-b9dd-12ffc8aaacf1|en'), false);
  assert.equal(utils.isValidTitle('Dark'), true);
  assert.equal(utils.isValidTitle('Everything Everywhere All at Once'), true);
});

test('extractYear and extractType detect metadata accurately', () => {
  assert.equal(utils.extractYear('2023 • 2 Seasons • Drama'), 2023);
  assert.equal(utils.extractType('2023 • 2 Seasons • Drama'), 'series');
  assert.equal(utils.extractType('2021 • 2h 14m • Sci-Fi'), 'movie');
  assert.equal(utils.extractYear('No year here'), null);
});

test('makeCacheKey normalizes accents, punctuation, and case', () => {
  const k1 = utils.makeCacheKey('Amélie', 2001, 'movie');
  const k2 = utils.makeCacheKey('amelie', 2001, 'movie');
  assert.equal(k1, k2);
  assert.equal(utils.makeCacheKey('Law & Order', 1990, 'series'), 'law and order|1990|series');
});

test('scoreCandidateMatch prefers exact title, year, and type match', () => {
  const exact = utils.scoreCandidateMatch('Dune', 'Dune', 2021, 2021, 'movie', 'movie');
  const wrongYear = utils.scoreCandidateMatch('Dune', 'Dune', 2021, 1984, 'movie', 'movie');
  const unrelated = utils.scoreCandidateMatch('Dune', 'Inception', 2021, 2010, 'movie', 'movie');
  assert.ok(exact > wrongYear);
  assert.equal(unrelated, 0);
});

test('extractNetflixId handles watch, title, and jbv URLs', () => {
  assert.equal(utils.extractNetflixId('/watch/80057281?trackId=123'), '80057281');
  assert.equal(utils.extractNetflixId('https://www.netflix.com/title/70143836'), '70143836');
  assert.equal(utils.extractNetflixId('/browse?jbv=81040344'), '81040344');
  assert.equal(utils.extractNetflixId('/browse'), null);
});

test('formatRating and getRatingTier handle edge values', () => {
  assert.equal(utils.formatRating('8.7'), '8.7');
  assert.equal(utils.formatRating('9'), '9.0');
  assert.equal(utils.formatRating('N/A'), null);
  assert.equal(utils.formatRating(0), null);
  assert.equal(utils.formatRating(12), null);
  assert.equal(utils.getRatingTier(8.5), 'high');
  assert.equal(utils.getRatingTier(7.2), 'good');
  assert.equal(utils.getRatingTier(5.4), 'low');
  assert.equal(utils.getRatingTier('N/A'), 'none');
});

test('formatVoteCount handles numbers, OMDb comma strings, preformatted values, and invalid inputs', () => {
  assert.equal(utils.formatVoteCount(4284), '4.3K');
  assert.equal(utils.formatVoteCount(270229), '270.2K');
  assert.equal(utils.formatVoteCount(2500000), '2.5M');
  assert.equal(utils.formatVoteCount('2,500,000'), '2.5M');
  assert.equal(utils.formatVoteCount('4.3k'), '4.3K');
  assert.equal(utils.formatVoteCount(420), '420');
  assert.equal(utils.formatVoteCount(0), null);
  assert.equal(utils.formatVoteCount('N/A'), null);
  assert.equal(utils.formatVoteCount(null), null);
});
