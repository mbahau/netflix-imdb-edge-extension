/* global module, require */
(function initRatingProviders(root) {
  'use strict';

  const titleUtils =
    root.NetflixImdbTitleUtils ||
    (typeof require === 'function' ? require('./title-utils.js') : null);

  const DEFAULT_TIMEOUT_MS = 7000;

  async function fetchJsonWithTimeout(fetchImpl, url, timeoutMs) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs || DEFAULT_TIMEOUT_MS) : null;
    try {
      const response = await fetchImpl(url, controller ? { signal: controller.signal } : undefined);
      if (!response || !response.ok) {
        const status = response ? response.status : 'unknown';
        throw new Error(`HTTP ${status}`);
      }
      return await response.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function extractRottenTomatoes(omdbData) {
    if (!omdbData || !Array.isArray(omdbData.Ratings)) return null;
    const rt = omdbData.Ratings.find((r) => r && r.Source === 'Rotten Tomatoes' && r.Value);
    return rt ? rt.Value : null;
  }

  function parseOmdbResponse(data) {
    if (!data || data.Response === 'False') {
      return null;
    }
    const rating = titleUtils.formatRating(data.imdbRating);
    if (!rating) {
      return {
        found: false,
        title: data.Title || '',
        year: data.Year || '',
        imdbId: data.imdbID || null,
        rating: null,
        votes: null,
        source: 'omdb',
        imdbUrl: data.imdbID ? `https://www.imdb.com/title/${data.imdbID}/` : null
      };
    }

    return {
      found: true,
      title: data.Title || '',
      year: data.Year || '',
      type: data.Type || null,
      imdbId: data.imdbID || null,
      rating,
      votes: data.imdbVotes && data.imdbVotes !== 'N/A' ? data.imdbVotes : null,
      rottenTomatoes: extractRottenTomatoes(data),
      metascore: data.Metascore && data.Metascore !== 'N/A' ? data.Metascore : null,
      source: 'omdb',
      imdbUrl: data.imdbID ? `https://www.imdb.com/title/${data.imdbID}/` : null
    };
  }

  async function fetchFromOmdb(query, apiKey, fetchImpl) {
    const cleanedKey = typeof apiKey === 'string' ? apiKey.trim() : '';
    if (!cleanedKey) return null;

    const params = new URLSearchParams({
      apikey: cleanedKey,
      t: query.title
    });
    if (query.year) params.set('y', String(query.year));
    if (query.type === 'movie' || query.type === 'series') params.set('type', query.type);

    const url = `https://www.omdbapi.com/?${params.toString()}`;
    const data = await fetchJsonWithTimeout(fetchImpl, url);

    if (data && data.Response === 'False' && (data.Error || '').toLowerCase().includes('invalid api key')) {
      const err = new Error('Invalid OMDb API key');
      err.code = 'INVALID_API_KEY';
      throw err;
    }

    const parsed = parseOmdbResponse(data);
    if (parsed && parsed.found) return parsed;

    // Retry once without year/type constraints if constrained query missed
    if (query.year || query.type) {
      const fallbackParams = new URLSearchParams({
        apikey: cleanedKey,
        t: query.title
      });
      const fallbackData = await fetchJsonWithTimeout(fetchImpl, `https://www.omdbapi.com/?${fallbackParams.toString()}`);
      return parseOmdbResponse(fallbackData);
    }

    return parsed;
  }

  function rankCinemetaCandidates(metas, query) {
    if (!Array.isArray(metas) || metas.length === 0) return [];
    const scored = [];

    for (const meta of metas) {
      if (!meta || !meta.name) continue;
      const candidateYear = titleUtils.extractYear(String(meta.releaseInfo || meta.year || ''));
      const candidateType = meta.type === 'series' ? 'series' : meta.type === 'movie' ? 'movie' : null;
      const score = titleUtils.scoreCandidateMatch(
        query.title,
        meta.name,
        query.year,
        candidateYear,
        query.type,
        candidateType
      );
      if (score >= 45) {
        scored.push({ meta, score });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored;
  }

  function pickBestCinemetaCandidate(metas, query) {
    const ranked = rankCinemetaCandidates(metas, query);
    return ranked.length > 0 ? ranked[0].meta : null;
  }

  function getPopularityScore(meta) {
    if (!meta || typeof meta !== 'object') return 0;
    let pop = Number(meta.popularity) || 0;
    if (meta.popularities && typeof meta.popularities === 'object') {
      pop = Math.max(pop, Number(meta.popularities.stremio) || 0);
      pop += (Number(meta.popularities.moviedb) || 0) * 0.05;
      pop += (Number(meta.popularities.trakt) || 0) * 0.01;
    }
    if (meta.awards) pop += 0.5;
    return pop;
  }

  function parseCinemetaMeta(meta) {
    if (!meta) return null;
    const imdbId = meta.imdb_id || (typeof meta.id === 'string' && meta.id.startsWith('tt') ? meta.id : null);
    const rating = titleUtils.formatRating(meta.imdbRating);
    if (!rating) return null;

    return {
      found: true,
      title: meta.name || '',
      year: meta.releaseInfo || (meta.year ? String(meta.year) : ''),
      type: meta.type || null,
      imdbId,
      rating,
      votes: null,
      rottenTomatoes: null,
      metascore: null,
      source: 'cinemeta',
      imdbUrl: imdbId ? `https://www.imdb.com/title/${imdbId}/` : null
    };
  }

  async function fetchFromCinemeta(query, fetchImpl) {
    const encoded = encodeURIComponent(query.title);
    const types =
      query.type === 'series'
        ? ['series', 'movie']
        : query.type === 'movie'
          ? ['movie', 'series']
          : ['movie', 'series'];

    const candidates = [];
    const results = await Promise.all(
      types.map(async (mediaType) => {
        try {
          const url = `https://v3-cinemeta.strem.io/catalog/${mediaType}/top/search=${encoded}.json`;
          const data = await fetchJsonWithTimeout(fetchImpl, url);
          if (data && Array.isArray(data.metas)) {
            return data.metas.slice(0, 6).map((item) => ({ ...item, type: item.type || mediaType }));
          }
        } catch {
          return [];
        }
        return [];
      })
    );
    for (const group of results) {
      candidates.push(...group);
    }

    const ranked = rankCinemetaCandidates(candidates, query);
    if (ranked.length === 0) return null;

    const topScore = ranked[0].score;
    const tied = ranked.filter((item) => topScore - item.score <= 5).slice(0, 3);

    if (tied.length === 1) {
      const best = tied[0].meta;
      const directParsed = parseCinemetaMeta(best);
      if (directParsed && directParsed.found) return directParsed;

      const id = best.imdb_id || best.id;
      const metaType = best.type || 'movie';
      if (!id) return null;
      try {
        const metaUrl = `https://v3-cinemeta.strem.io/meta/${metaType}/${encodeURIComponent(id)}.json`;
        const metaData = await fetchJsonWithTimeout(fetchImpl, metaUrl);
        if (metaData && metaData.meta) {
          return parseCinemetaMeta({ ...metaData.meta, type: metaData.meta.type || metaType });
        }
      } catch {
        return null;
      }
      return null;
    }

    // Multiple exact/near-exact matches (e.g., movie vs. TV series with same title):
    // fetch full metadata in parallel and pick the most popular title with a valid rating.
    const resolved = await Promise.all(
      tied.map(async ({ meta, score }) => {
        const directParsed = parseCinemetaMeta(meta);
        if (directParsed && directParsed.found) {
          return { parsed: directParsed, score, popularity: getPopularityScore(meta) };
        }
        const id = meta.imdb_id || meta.id;
        const metaType = meta.type || 'movie';
        if (!id) return null;
        try {
          const metaUrl = `https://v3-cinemeta.strem.io/meta/${metaType}/${encodeURIComponent(id)}.json`;
          const metaData = await fetchJsonWithTimeout(fetchImpl, metaUrl);
          if (metaData && metaData.meta) {
            const fullMeta = { ...metaData.meta, type: metaData.meta.type || metaType };
            const parsed = parseCinemetaMeta(fullMeta);
            if (parsed && parsed.found) {
              return { parsed, score, popularity: getPopularityScore(fullMeta) };
            }
          }
        } catch {
          return null;
        }
        return null;
      })
    );

    const valid = resolved.filter(Boolean);
    if (valid.length === 0) return null;

    valid.sort((a, b) => {
      if (Math.abs(b.popularity - a.popularity) > 0.01) {
        return b.popularity - a.popularity;
      }
      return b.score - a.score;
    });

    return valid[0].parsed;
  }

  const ALLOWED_IMDB_QIDS = new Set([
    'movie',
    'tvSeries',
    'tvMiniSeries',
    'tvMovie',
    'tvSpecial',
    'tvShort',
    'short'
  ]);

  function mapImdbQidToType(qid) {
    if (!qid) return null;
    if (qid === 'tvSeries' || qid === 'tvMiniSeries' || qid === 'tvSpecial') return 'series';
    if (qid === 'movie' || qid === 'tvMovie' || qid === 'short' || qid === 'tvShort') return 'movie';
    return null;
  }

  function rankImdbSuggestions(items, query) {
    if (!Array.isArray(items) || items.length === 0) return [];
    const scored = [];

    for (const item of items) {
      if (!item || typeof item.id !== 'string' || !item.id.startsWith('tt') || !item.l) continue;
      if (item.qid && !ALLOWED_IMDB_QIDS.has(item.qid)) continue;

      const candidateType = mapImdbQidToType(item.qid);
      const candidateYear = item.y ? Number(item.y) : null;
      const score = titleUtils.scoreCandidateMatch(
        query.title,
        item.l,
        query.year,
        candidateYear,
        query.type,
        candidateType
      );
      if (score >= 45) {
        scored.push({
          item,
          score,
          rank: Number.isFinite(Number(item.rank)) ? Number(item.rank) : 9999999,
          candidateType,
          candidateYear
        });
      }
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.rank - b.rank;
    });
    return scored;
  }

  async function fetchFromImdbOfficial(query, datasetStore, fetchImpl) {
    if (!datasetStore || typeof datasetStore.lookup !== 'function') return null;

    const cleanQuery = query.title.trim().toLowerCase();
    const encoded = encodeURIComponent(cleanQuery);
    const url = `https://v3.sg.media-imdb.com/suggestion/x/${encoded}.json`;
    const data = await fetchJsonWithTimeout(fetchImpl, url);
    if (!data || !Array.isArray(data.d) || data.d.length === 0) return null;

    const ranked = rankImdbSuggestions(data.d, query);
    if (ranked.length === 0) return null;

    const topScore = ranked[0].score;
    const candidates = ranked.filter((c) => topScore - c.score <= 8).slice(0, 6);

    const resolved = [];
    for (const c of candidates) {
      const stats = await datasetStore.lookup(c.item.id);
      if (stats && stats.rating) {
        resolved.push({
          ...c,
          rating: stats.rating,
          votes: stats.votes || 0,
          votesFormatted: stats.votesFormatted || null
        });
      }
    }

    if (resolved.length === 0) return null;

    resolved.sort((a, b) => {
      // Exact title score difference > 5 takes priority; otherwise prefer IMDb's live popularity rank,
      // then vote count as secondary tie-breaker.
      if (Math.abs(b.score - a.score) > 5) return b.score - a.score;
      if (a.rank !== b.rank) return a.rank - b.rank;
      return b.votes - a.votes;
    });

    const winner = resolved[0];
    return {
      found: true,
      title: winner.item.l || query.title,
      year: winner.candidateYear ? String(winner.candidateYear) : '',
      type: winner.candidateType || null,
      imdbId: winner.item.id,
      rating: winner.rating,
      votes: winner.votesFormatted,
      votesRaw: winner.votes,
      rottenTomatoes: null,
      metascore: null,
      source: 'imdb',
      imdbUrl: `https://www.imdb.com/title/${winner.item.id}/`
    };
  }

  async function lookupRating(rawQuery, options) {
    const opts = options || {};
    const fetchImpl = opts.fetch || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!fetchImpl) throw new Error('Fetch implementation is required');

    const cleanedTitle = titleUtils.cleanTitle(rawQuery && rawQuery.title);
    if (!titleUtils.isValidTitle(cleanedTitle)) {
      return { found: false, title: cleanedTitle, rating: null, source: null };
    }

    const query = {
      title: cleanedTitle,
      year: rawQuery.year || null,
      type: rawQuery.type || null
    };

    const providerMode = opts.providerMode || 'auto';
    const omdbApiKey = (opts.omdbApiKey || '').trim();
    const datasetStore = opts.datasetStore || null;
    const errors = [];

    if (omdbApiKey && (providerMode === 'auto' || providerMode === 'omdb')) {
      try {
        const omdbResult = await fetchFromOmdb(query, omdbApiKey, fetchImpl);
        if (omdbResult && omdbResult.found) return omdbResult;
        if (providerMode === 'omdb') {
          return omdbResult || { found: false, title: query.title, rating: null, source: 'omdb' };
        }
      } catch (err) {
        errors.push(err.message);
        if (providerMode === 'omdb') {
          throw err;
        }
      }
    }

    if (datasetStore && (providerMode === 'auto' || providerMode === 'imdb')) {
      try {
        const imdbResult = await fetchFromImdbOfficial(query, datasetStore, fetchImpl);
        if (imdbResult && imdbResult.found) return imdbResult;
        if (providerMode === 'imdb') {
          return { found: false, title: query.title, rating: null, source: 'imdb' };
        }
      } catch (err) {
        errors.push(err.message);
        if (providerMode === 'imdb') {
          throw err;
        }
      }
    }

    if (providerMode === 'auto' || providerMode === 'cinemeta') {
      try {
        const cinemetaResult = await fetchFromCinemeta(query, fetchImpl);
        if (cinemetaResult && cinemetaResult.found) return cinemetaResult;
      } catch (err) {
        errors.push(err.message);
      }
    }

    return {
      found: false,
      title: query.title,
      year: query.year || '',
      rating: null,
      source: null,
      error: errors.length > 0 ? errors.join('; ') : null
    };
  }

  const api = {
    lookupRating,
    fetchFromImdbOfficial,
    fetchFromOmdb,
    fetchFromCinemeta,
    parseOmdbResponse,
    parseCinemetaMeta,
    pickBestCinemetaCandidate,
    rankImdbSuggestions
  };

  root.NetflixImdbProviders = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
