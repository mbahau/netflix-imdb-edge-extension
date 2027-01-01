/* global chrome, importScripts, NetflixImdbTitleUtils, NetflixImdbCache, NetflixImdbDataset, NetflixImdbProviders */
'use strict';

importScripts('lib/title-utils.js', 'lib/cache.js', 'lib/imdb-dataset.js', 'lib/rating-providers.js');

const SETTINGS_KEY = 'netflixImdbSettings';
const DEFAULT_SETTINGS = {
  enabled: true,
  providerMode: 'auto', // 'auto' | 'imdb' | 'omdb' | 'cinemeta'
  omdbApiKey: '',
  showOnCards: true,
  showOnModals: true,
  showOnBillboard: true,
  showVotes: true,
  showRottenTomatoes: true,
  highlightHighRated: true,
  minRatingHighlight: 8.0,
  hideUnratedBadge: true
};

const MAX_CONCURRENT_REQUESTS = 8;
const ratingCache = NetflixImdbCache.createRatingCache({
  storage: chrome.storage.local
});
const datasetStore = NetflixImdbDataset.createImdbDatasetStore();

// Kick off non-blocking load / daily sync on worker start
datasetStore.ensureLoaded();

if (chrome.runtime && chrome.runtime.onInstalled) {
  chrome.runtime.onInstalled.addListener(() => {
    // Drop legacy v1 cache that could contain stale Cinemeta scores
    try {
      chrome.storage.local.remove('imdbRatingCacheV1');
    } catch {
      // Ignore cleanup errors
    }
    datasetStore.ensureLoaded();
  });
}

const inFlight = new Map();
const requestQueue = [];
let activeRequests = 0;

function sanitizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const providerMode =
    src.providerMode === 'imdb' ||
    src.providerMode === 'omdb' ||
    src.providerMode === 'cinemeta' ||
    src.providerMode === 'auto'
      ? src.providerMode
      : DEFAULT_SETTINGS.providerMode;

  const minRating = Number(src.minRatingHighlight);

  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_SETTINGS.enabled,
    providerMode,
    omdbApiKey: typeof src.omdbApiKey === 'string' ? src.omdbApiKey.trim() : '',
    showOnCards: typeof src.showOnCards === 'boolean' ? src.showOnCards : DEFAULT_SETTINGS.showOnCards,
    showOnModals: typeof src.showOnModals === 'boolean' ? src.showOnModals : DEFAULT_SETTINGS.showOnModals,
    showOnBillboard: typeof src.showOnBillboard === 'boolean' ? src.showOnBillboard : DEFAULT_SETTINGS.showOnBillboard,
    showVotes: typeof src.showVotes === 'boolean' ? src.showVotes : DEFAULT_SETTINGS.showVotes,
    showRottenTomatoes:
      typeof src.showRottenTomatoes === 'boolean' ? src.showRottenTomatoes : DEFAULT_SETTINGS.showRottenTomatoes,
    highlightHighRated:
      typeof src.highlightHighRated === 'boolean' ? src.highlightHighRated : DEFAULT_SETTINGS.highlightHighRated,
    minRatingHighlight: Number.isFinite(minRating) && minRating >= 1 && minRating <= 10 ? minRating : 8.0,
    hideUnratedBadge: typeof src.hideUnratedBadge === 'boolean' ? src.hideUnratedBadge : DEFAULT_SETTINGS.hideUnratedBadge
  };
}

async function getSettings() {
  try {
    const result = await chrome.storage.sync.get(SETTINGS_KEY);
    return sanitizeSettings(result && result[SETTINGS_KEY]);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

async function saveSettings(partial) {
  const current = await getSettings();
  const next = sanitizeSettings({ ...current, ...(partial || {}) });
  await chrome.storage.sync.set({ [SETTINGS_KEY]: next });
  return next;
}

function drainQueue() {
  while (activeRequests < MAX_CONCURRENT_REQUESTS && requestQueue.length > 0) {
    const job = requestQueue.shift();
    activeRequests += 1;
    job
      .run()
      .then(job.resolve, job.reject)
      .finally(() => {
        activeRequests -= 1;
        drainQueue();
      });
  }
}

function enqueue(run) {
  return new Promise((resolve, reject) => {
    requestQueue.push({ run, resolve, reject });
    drainQueue();
  });
}

async function handleGetRating(payload) {
  const settings = await getSettings();
  if (!settings.enabled) {
    return { ok: true, disabled: true, data: null };
  }

  const cleanedTitle = NetflixImdbTitleUtils.cleanTitle(payload && payload.title);
  if (!NetflixImdbTitleUtils.isValidTitle(cleanedTitle)) {
    return { ok: true, data: { found: false, title: cleanedTitle, rating: null } };
  }

  const year = payload && payload.year ? payload.year : null;
  const type = payload && (payload.type === 'movie' || payload.type === 'series') ? payload.type : null;

  const exactKey = NetflixImdbTitleUtils.makeCacheKey(cleanedTitle, year, type);
  const cachedExact = await ratingCache.get(exactKey);
  if (cachedExact !== undefined) {
    return { ok: true, cached: true, data: cachedExact };
  }

  if (inFlight.has(exactKey)) {
    const shared = await inFlight.get(exactKey);
    return { ok: true, cached: false, data: shared };
  }

  const promise = enqueue(async () => {
    const datasetIndex = await datasetStore.ensureLoaded();
    const result = await NetflixImdbProviders.lookupRating(
      { title: cleanedTitle, year, type },
      {
        providerMode: settings.providerMode,
        omdbApiKey: settings.omdbApiKey,
        datasetStore: datasetIndex ? datasetStore : null
      }
    );

    // Don't permanently cache Cinemeta fallback results while the official IMDb dataset is still syncing
    const isTemporaryFallback = result.source === 'cinemeta' && settings.providerMode === 'auto' && !datasetIndex;
    if (!isTemporaryFallback && (!result.error || result.found)) {
      await ratingCache.set(exactKey, result);
      if (result.found && (year || type)) {
        const genericKey = NetflixImdbTitleUtils.makeCacheKey(cleanedTitle, null, null);
        const existingGeneric = await ratingCache.get(genericKey);
        if (existingGeneric === undefined) {
          await ratingCache.set(genericKey, result);
        }
      }
    }
    return result;
  }).finally(() => {
    inFlight.delete(exactKey);
  });

  inFlight.set(exactKey, promise);
  const data = await promise;
  return { ok: true, cached: false, data };
}

async function handleTestOmdbKey(apiKey) {
  const cleanedKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!cleanedKey) {
    return { ok: false, error: 'Please enter an OMDb API key first.' };
  }
  try {
    const result = await NetflixImdbProviders.fetchFromOmdb(
      { title: 'Inception', year: 2010, type: 'movie' },
      cleanedKey,
      fetch.bind(globalThis)
    );
    if (result && result.found) {
      return {
        ok: true,
        sample: `${result.title} (${result.year}): ${result.rating}/10`
      };
    }
    return { ok: false, error: 'Key responded, but test lookup returned no rating.' };
  } catch (err) {
    return { ok: false, error: err.message || 'OMDb request failed.' };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false;

  (async () => {
    try {
      switch (message.type) {
        case 'GET_RATING':
          sendResponse(await handleGetRating(message.payload));
          break;
        case 'GET_SETTINGS':
          sendResponse({ ok: true, settings: await getSettings() });
          break;
        case 'SAVE_SETTINGS':
          sendResponse({ ok: true, settings: await saveSettings(message.payload) });
          break;
        case 'CLEAR_CACHE':
          await ratingCache.clear();
          sendResponse({ ok: true, stats: await ratingCache.stats() });
          break;
        case 'GET_STATS':
          sendResponse({ ok: true, stats: await ratingCache.stats() });
          break;
        case 'GET_DATASET_STATUS':
          sendResponse({ ok: true, dataset: await datasetStore.getStatus() });
          break;
        case 'SYNC_DATASET': {
          const dataset = await datasetStore.sync({ force: true });
          if (dataset.ready) {
            await ratingCache.clear();
          }
          sendResponse({ ok: true, dataset, stats: await ratingCache.stats() });
          break;
        }
        case 'TEST_OMDB_KEY':
          sendResponse(await handleTestOmdbKey(message.apiKey));
          break;
        default:
          sendResponse({ ok: false, error: `Unknown message type: ${message.type}` });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err && err.message ? err.message : 'Unexpected error' });
    }
  })();

  return true;
});
