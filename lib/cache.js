/* global module */
(function initCache(root) {
  'use strict';

  const DEFAULT_FOUND_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
  const DEFAULT_MISS_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
  const DEFAULT_MAX_ENTRIES = 1500;
  const DEFAULT_STORAGE_KEY = 'imdbRatingCacheV2';

  function createRatingCache(options) {
    const opts = options || {};
    const foundTtlMs = opts.foundTtlMs || DEFAULT_FOUND_TTL_MS;
    const missTtlMs = opts.missTtlMs || DEFAULT_MISS_TTL_MS;
    const maxEntries = opts.maxEntries || DEFAULT_MAX_ENTRIES;
    const storageKey = opts.storageKey || DEFAULT_STORAGE_KEY;
    const storage = opts.storage || null;
    const nowFn = opts.now || (() => Date.now());

    const map = new Map();
    let loaded = false;
    let persistTimer = null;

    function isExpired(entry) {
      if (!entry || typeof entry.expiresAt !== 'number') return true;
      return nowFn() >= entry.expiresAt;
    }

    function pruneIfNeeded() {
      const now = nowFn();
      for (const [key, entry] of map.entries()) {
        if (!entry || now >= entry.expiresAt) {
          map.delete(key);
        }
      }
      if (map.size <= maxEntries) return;

      const entries = Array.from(map.entries()).sort((a, b) => (a[1].savedAt || 0) - (b[1].savedAt || 0));
      const excess = map.size - maxEntries;
      for (let i = 0; i < excess; i += 1) {
        map.delete(entries[i][0]);
      }
    }

    async function load() {
      if (loaded) return;
      loaded = true;
      if (!storage || typeof storage.get !== 'function') return;

      try {
        const result = await storage.get(storageKey);
        const raw = result && result[storageKey];
        if (!raw || typeof raw !== 'object') return;
        for (const [key, entry] of Object.entries(raw)) {
          if (entry && typeof entry === 'object' && !isExpired(entry)) {
            map.set(key, entry);
          }
        }
      } catch {
        // Ignore storage read errors and continue with in-memory cache
      }
    }

    function serialize() {
      pruneIfNeeded();
      const obj = {};
      for (const [key, entry] of map.entries()) {
        obj[key] = entry;
      }
      return obj;
    }

    async function flush() {
      if (persistTimer) {
        clearTimeout(persistTimer);
        persistTimer = null;
      }
      if (!storage || typeof storage.set !== 'function') return;
      try {
        await storage.set({ [storageKey]: serialize() });
      } catch {
        // Ignore storage write quota errors gracefully
      }
    }

    function schedulePersist() {
      if (!storage || typeof storage.set !== 'function') return;
      if (persistTimer) return;
      persistTimer = setTimeout(() => {
        persistTimer = null;
        flush();
      }, 300);
    }

    async function get(key) {
      await load();
      const entry = map.get(key);
      if (!entry) return undefined;
      if (isExpired(entry)) {
        map.delete(key);
        schedulePersist();
        return undefined;
      }
      return entry.value;
    }

    async function set(key, value) {
      await load();
      const now = nowFn();
      const hasRating = Boolean(value && value.rating);
      const ttl = hasRating ? foundTtlMs : missTtlMs;
      map.set(key, {
        value,
        savedAt: now,
        expiresAt: now + ttl
      });
      pruneIfNeeded();
      schedulePersist();
      return value;
    }

    async function clear() {
      loaded = true;
      map.clear();
      if (persistTimer) {
        clearTimeout(persistTimer);
        persistTimer = null;
      }
      if (storage && typeof storage.remove === 'function') {
        try {
          await storage.remove(storageKey);
        } catch {
          // Ignore remove error
        }
      }
    }

    async function stats() {
      await load();
      pruneIfNeeded();
      let foundCount = 0;
      let missCount = 0;
      for (const entry of map.values()) {
        if (entry && entry.value && entry.value.rating) foundCount += 1;
        else missCount += 1;
      }
      return {
        total: map.size,
        found: foundCount,
        misses: missCount
      };
    }

    return {
      load,
      get,
      set,
      flush,
      clear,
      stats
    };
  }

  const api = {
    createRatingCache,
    DEFAULT_FOUND_TTL_MS,
    DEFAULT_MISS_TTL_MS,
    DEFAULT_MAX_ENTRIES,
    DEFAULT_STORAGE_KEY
  };

  root.NetflixImdbCache = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
