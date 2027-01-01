/* global module, indexedDB, DecompressionStream, Response */
(function initImdbDataset(root) {
  'use strict';

  const DATASET_URL = 'https://datasets.imdbws.com/title.ratings.tsv.gz';
  const DB_NAME = 'netflixImdbDatasetV2';
  const STORE_NAME = 'bundle';
  const RECORD_KEY = 'ratingsIndex';
  const DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

  function parseNumericImdbId(imdbId) {
    if (typeof imdbId !== 'string') return -1;
    if (!imdbId.startsWith('tt')) return -1;
    const num = Number(imdbId.slice(2));
    if (!Number.isInteger(num) || num <= 0 || num > 0xffffffff) return -1;
    return num;
  }

  function formatVoteCount(votes) {
    const num = Number(votes);
    if (!Number.isFinite(num) || num <= 0) return null;
    if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
    if (num >= 1000) return `${(num / 1000).toFixed(1)}K`;
    return String(Math.round(num));
  }

  function parseRatingsTsv(tsvText, meta) {
    if (typeof tsvText !== 'string' || tsvText.length === 0) {
      throw new Error('Empty IMDb ratings TSV data');
    }

    const totalLen = tsvText.length;
    let estimated = 0;
    let lineStart = 0;
    while (lineStart < totalLen) {
      if (tsvText.charCodeAt(lineStart) === 116 && tsvText.charCodeAt(lineStart + 1) === 116) {
        estimated += 1;
      }
      const nl = tsvText.indexOf('\n', lineStart);
      if (nl === -1) break;
      lineStart = nl + 1;
    }

    const ids = new Uint32Array(estimated);
    const ratings = new Uint8Array(estimated);
    const votes = new Uint32Array(estimated);

    let count = 0;
    let isSorted = true;
    let prevId = -1;

    lineStart = 0;
    while (lineStart < totalLen) {
      const nl = tsvText.indexOf('\n', lineStart);
      const lineEnd = nl === -1 ? totalLen : nl;

      if (
        lineEnd - lineStart > 5 &&
        tsvText.charCodeAt(lineStart) === 116 &&
        tsvText.charCodeAt(lineStart + 1) === 116
      ) {
        const tab1 = tsvText.indexOf('\t', lineStart + 2);
        const tab2 = tab1 !== -1 && tab1 < lineEnd ? tsvText.indexOf('\t', tab1 + 1) : -1;
        if (tab1 !== -1 && tab2 !== -1 && tab2 < lineEnd) {
          const numId = Number(tsvText.slice(lineStart + 2, tab1));
          const ratingVal = Number(tsvText.slice(tab1 + 1, tab2));
          const voteVal = Number(tsvText.slice(tab2 + 1, lineEnd).trim());

          if (
            Number.isInteger(numId) &&
            numId > 0 &&
            numId <= 0xffffffff &&
            Number.isFinite(ratingVal) &&
            ratingVal > 0 &&
            ratingVal <= 10 &&
            Number.isFinite(voteVal) &&
            voteVal >= 0
          ) {
            ids[count] = numId;
            ratings[count] = Math.round(ratingVal * 10);
            votes[count] = Math.min(Math.round(voteVal), 0xffffffff);
            if (numId < prevId) isSorted = false;
            prevId = numId;
            count += 1;
          }
        }
      }

      if (nl === -1) break;
      lineStart = nl + 1;
    }

    const finalIds = count === ids.length ? ids : ids.slice(0, count);
    const finalRatings = count === ratings.length ? ratings : ratings.slice(0, count);
    const finalVotes = count === votes.length ? votes : votes.slice(0, count);

    if (!isSorted && count > 1) {
      const order = new Uint32Array(count);
      for (let i = 0; i < count; i += 1) order[i] = i;
      order.sort((a, b) => finalIds[a] - finalIds[b]);

      const sortedIds = new Uint32Array(count);
      const sortedRatings = new Uint8Array(count);
      const sortedVotes = new Uint32Array(count);
      for (let i = 0; i < count; i += 1) {
        const src = order[i];
        sortedIds[i] = finalIds[src];
        sortedRatings[i] = finalRatings[src];
        sortedVotes[i] = finalVotes[src];
      }
      return {
        ids: sortedIds,
        ratings: sortedRatings,
        votes: sortedVotes,
        count,
        runDate: (meta && meta.runDate) || null,
        syncedAt: (meta && meta.syncedAt) || Date.now()
      };
    }

    return {
      ids: finalIds,
      ratings: finalRatings,
      votes: finalVotes,
      count,
      runDate: (meta && meta.runDate) || null,
      syncedAt: (meta && meta.syncedAt) || Date.now()
    };
  }

  function lookupByImdbId(index, imdbId) {
    if (!index || !index.ids || !index.count) return null;
    const target = parseNumericImdbId(imdbId);
    if (target <= 0) return null;

    const ids = index.ids;
    let lo = 0;
    let hi = index.count - 1;

    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const val = ids[mid];
      if (val === target) {
        const ratingTenths = index.ratings[mid];
        if (!ratingTenths || ratingTenths <= 0) return null;
        return {
          rating: (ratingTenths / 10).toFixed(1),
          votes: index.votes[mid] || 0,
          votesFormatted: formatVoteCount(index.votes[mid] || 0)
        };
      }
      if (val < target) lo = mid + 1;
      else hi = mid - 1;
    }

    return null;
  }

  function openDb() {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function readFromIdb() {
    try {
      const db = await openDb();
      if (!db) return null;
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(RECORD_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  async function writeToIdb(record) {
    try {
      const db = await openDb();
      if (!db) return false;
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(record, RECORD_KEY);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      });
    } catch {
      return false;
    }
  }

  async function decompressGzipResponse(response) {
    if (typeof DecompressionStream === 'function' && response.body) {
      const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
      return await new Response(stream).text();
    }
    throw new Error('Browser does not support DecompressionStream("gzip")');
  }

  function createImdbDatasetStore(options) {
    const opts = options || {};
    const fetchImpl = opts.fetch || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    const datasetUrl = opts.url || DATASET_URL;
    const maxAgeMs = opts.maxAgeMs || DEFAULT_MAX_AGE_MS;
    const nowFn = opts.now || (() => Date.now());
    const useIdb = opts.useIdb !== false;
    const decompressFn = opts.decompress || decompressGzipResponse;

    let memoryIndex = null;
    let loadPromise = null;
    let syncPromise = null;
    let lastError = null;
    let syncing = false;

    async function load() {
      if (memoryIndex) return memoryIndex;
      if (!useIdb) return null;
      if (loadPromise) return loadPromise;

      loadPromise = (async () => {
        const stored = await readFromIdb();
        if (stored && stored.ids && stored.ratings && stored.votes && stored.count > 0) {
          memoryIndex = stored;
          return stored;
        }
        return null;
      })().finally(() => {
        loadPromise = null;
      });

      return loadPromise;
    }

    function isStale(index) {
      if (!index || !index.syncedAt) return true;
      return nowFn() - index.syncedAt >= maxAgeMs;
    }

    async function sync(syncOpts) {
      const force = Boolean(syncOpts && syncOpts.force);
      if (syncPromise) return syncPromise;

      const existing = await load();
      if (!force && existing && !isStale(existing)) {
        return getStatus();
      }

      if (!fetchImpl) {
        lastError = 'Fetch unavailable';
        return getStatus();
      }

      syncing = true;
      lastError = null;
      syncPromise = (async () => {
        try {
          const response = await fetchImpl(datasetUrl);
          if (!response || !response.ok) {
            throw new Error(`Dataset HTTP ${response ? response.status : 'error'}`);
          }
          const runDate =
            (response.headers && (response.headers.get('x-amz-meta-run-date') || response.headers.get('last-modified'))) ||
            null;
          const tsvText = await decompressFn(response);
          const parsed = parseRatingsTsv(tsvText, {
            runDate,
            syncedAt: nowFn()
          });
          if (parsed.count < 100) {
            throw new Error(`Unexpected dataset size: ${parsed.count}`);
          }
          memoryIndex = parsed;
          if (useIdb) {
            await writeToIdb(parsed);
          }
        } catch (err) {
          lastError = err && err.message ? err.message : 'Dataset sync failed';
        } finally {
          syncing = false;
          syncPromise = null;
        }
        return getStatus();
      })();

      return syncPromise;
    }

    async function ensureLoaded() {
      const idx = await load();
      if (!idx && !syncPromise) {
        sync({ force: false });
      } else if (idx && isStale(idx) && !syncPromise) {
        sync({ force: false });
      }
      return idx;
    }

    async function lookup(imdbId) {
      const idx = await load();
      if (!idx) return null;
      return lookupByImdbId(idx, imdbId);
    }

    async function getStatus() {
      const idx = await load();
      return {
        ready: Boolean(idx && idx.count > 0),
        count: idx ? idx.count : 0,
        runDate: idx ? idx.runDate : null,
        syncedAt: idx ? idx.syncedAt : null,
        syncing,
        lastError
      };
    }

    return {
      load,
      sync,
      ensureLoaded,
      lookup,
      getStatus
    };
  }

  const api = {
    DATASET_URL,
    DB_NAME,
    parseNumericImdbId,
    formatVoteCount,
    parseRatingsTsv,
    lookupByImdbId,
    createImdbDatasetStore
  };

  root.NetflixImdbDataset = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
