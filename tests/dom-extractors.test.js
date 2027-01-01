'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const extractors = require('../lib/dom-extractors.js');

function makeEl({ attrs = {}, text = '', classes = [], children = {} } = {}) {
  return {
    textContent: text,
    classList: {
      contains(cls) {
        return classes.includes(cls);
      }
    },
    getAttribute(name) {
      return attrs[name] ?? null;
    },
    matches(selector) {
      if (selector.includes('a[href*="/watch/"]') && attrs.href && attrs.href.includes('/watch/')) return true;
      return false;
    },
    querySelector(selector) {
      for (const [key, val] of Object.entries(children)) {
        if (selector.includes(key)) return val;
      }
      return null;
    }
  };
}

test('extractFromCard extracts title and netflixId from anchor aria-label', () => {
  const card = makeEl({
    children: {
      'a[href*="/watch/"]': makeEl({
        attrs: { 'aria-label': 'Stranger Things', href: '/watch/80057281?trackId=999' }
      })
    }
  });

  const result = extractors.extractFromCard(card);
  assert.deepEqual(result, {
    title: 'Stranger Things',
    year: null,
    type: null,
    netflixId: '80057281',
    surface: 'card'
  });
});

test('extractFromPreviewModal extracts title, year, type, and detail surface', () => {
  const modal = makeEl({
    classes: ['previewModal--container', 'detail-modal'],
    children: {
      '.previewModal--player-titleTreatment-logo': makeEl({ attrs: { alt: 'Ozark' } }),
      '.videoMetadata--container': makeEl({ text: '2017 4 Seasons HD' }),
      '.previewModal--detailsMetadata-info': makeEl({ text: 'Details' }),
      'a[href*="/watch/"]': makeEl({ attrs: { href: '/watch/80117552' } })
    }
  });

  const result = extractors.extractFromPreviewModal(modal);
  assert.deepEqual(result, {
    title: 'Ozark',
    year: null,
    type: 'series',
    netflixId: '80117552',
    surface: 'detail'
  });
});

test('extractFromBillboard extracts title and metadata', () => {
  const billboard = makeEl({
    children: {
      '.title-logo[alt]': makeEl({ attrs: { alt: 'Extraction 2' } }),
      '.synopsis-fade-in': makeEl({ text: '2023 • 2h 3m • Action movie' }),
      'a[href*="/watch/"]': makeEl({ attrs: { href: '/watch/81098494' } })
    }
  });

  const result = extractors.extractFromBillboard(billboard);
  assert.deepEqual(result, {
    title: 'Extraction 2',
    year: 2023,
    type: 'movie',
    netflixId: '81098494',
    surface: 'billboard'
  });
});

test('extractFromCard returns null for UI-only labels', () => {
  const card = makeEl({
    children: {
      '.fallback-text': makeEl({ text: 'More Info' })
    }
  });
  assert.equal(extractors.extractFromCard(card), null);
});

test('extractFromCard handles browse?jbv= links and skips UI noise aria-labels', () => {
  const card = makeEl({
    attrs: { href: '/browse?jbv=81948261', 'aria-label': 'Recently added' },
    children: {
      'img[alt]': makeEl({ attrs: { alt: 'Nobody 2' } })
    }
  });
  card.matches = (selector) => selector.includes('jbv=');

  const result = extractors.extractFromCard(card);
  assert.deepEqual(result, {
    title: 'Nobody 2',
    year: null,
    type: null,
    netflixId: '81948261',
    surface: 'card'
  });
});

test('extractFromBillboard handles new hero banner layout and skips latest-season year for series', () => {
  const billboard = makeEl({
    text: 'Series • Comedy • 2026 • 9 Seasons • A Play More Info New Season #9 in Shows'
  });
  billboard.querySelectorAll = (selector) => {
    if (selector === 'img[alt]') return [makeEl({ attrs: { alt: 'Rick and Morty' } })];
    return [];
  };

  const result = extractors.extractFromBillboard(billboard);
  assert.deepEqual(result, {
    title: 'Rick and Morty',
    year: null,
    type: 'series',
    netflixId: null,
    surface: 'billboard'
  });
});

test('extractFromBillboard reads Featured Content aria-label and ignores LOGO_UNBRANDED asset key', () => {
  const billboard = makeEl({
    attrs: {
      'data-uia': 'billboard',
      'aria-label': 'Featured Content: Chiranjeevi’s Megaverse'
    },
    children: {
      '[data-uia="billboard-logo"]': makeEl({
        attrs: { alt: 'LOGO_UNBRANDED_STACKED|68e97e20-f918-11f1-b9dd-12ffc8aaacf1|en' }
      }),
      '[data-uia="attributes-elements"]': makeEl({
        text: 'Series • Talk Show • 2026 • 3 Episodes • U/A 13+'
      })
    }
  });
  billboard.querySelectorAll = (selector) => {
    if (selector === 'img[alt]') {
      return [makeEl({ attrs: { alt: 'LOGO_UNBRANDED_STACKED|68e97e20-f918-11f1-b9dd-12ffc8aaacf1|en' } })];
    }
    return [];
  };

  const result = extractors.extractFromBillboard(billboard);
  assert.deepEqual(result, {
    title: 'Chiranjeevi’s Megaverse',
    year: null,
    type: 'series',
    netflixId: null,
    surface: 'billboard'
  });
});

test('extractFromCard skips episodic-card where aria-label is episode title like Pilot', () => {
  const card = makeEl({
    attrs: {
      href: '/browse?jbv=81666170',
      'data-uia': 'episodic-card',
      'aria-label': 'Pilot'
    }
  });
  card.matches = (selector) => selector.includes('jbv=');
  assert.equal(extractors.extractFromCard(card), null);
});

test('extractFromPreviewModal extracts title from About <strong> header on live detail modal', () => {
  const modal = makeEl({
    attrs: { 'data-uia': 'modal-motion-container-DETAIL_MODAL' },
    classes: ['previewModal--container', 'detail-modal'],
    children: {
      '.previewModal--section-header strong': makeEl({ text: 'Chiranjeevi’s Megaverse' }),
      '[data-uia="videoMetadata--container"]': makeEl({ text: '2026 3 Episodes HD' }),
      'a[href*="/watch/"]': makeEl({ attrs: { href: '/watch/83242059?trackId=123' } })
    }
  });

  const result = extractors.extractFromPreviewModal(modal);
  assert.deepEqual(result, {
    title: 'Chiranjeevi’s Megaverse',
    year: null,
    type: 'series',
    netflixId: '83242059',
    surface: 'detail'
  });
});

test('extractFromMoreLikeThisCard extracts film title, year, and type', () => {
  const card = makeEl({
    attrs: { 'data-uia': 'titleCard--container', 'aria-label': 'Minnal Murali' },
    children: {
      '.duration': makeEl({ text: '2h 39m' }),
      '.year': makeEl({ text: '2021' }),
      'img[alt]': makeEl({ attrs: { alt: 'Minnal Murali' } })
    }
  });

  const result = extractors.extractFromMoreLikeThisCard(card);
  assert.deepEqual(result, {
    title: 'Minnal Murali',
    year: 2021,
    type: 'movie',
    netflixId: null,
    surface: 'mlt'
  });
});

test('extractFromMoreLikeThisCard extracts series title and skips year for Limited Series', () => {
  const card = makeEl({
    attrs: { 'data-uia': 'titleCard--container', 'aria-label': 'Tooth Pari: When Love Bites' },
    children: {
      '.duration': makeEl({ text: 'Limited Series' }),
      '.year': makeEl({ text: '2023' }),
      'img[alt]': makeEl({ attrs: { alt: 'Tooth Pari: When Love Bites' } })
    }
  });

  const result = extractors.extractFromMoreLikeThisCard(card);
  assert.deepEqual(result, {
    title: 'Tooth Pari: When Love Bites',
    year: null,
    type: 'series',
    netflixId: null,
    surface: 'mlt'
  });
});
