/* global module */
(function initTitleUtils(root) {
  'use strict';

  const TRAILING_NOISE_PATTERNS = [
    /\s*[-–—|:]\s*(?:Official Trailer|Teaser|Trailer|Preview|Clip|Netflix)\s*$/i,
    /\s*\((?:U\.?S\.?|UK|Hindi|Tamil|Telugu|English|Limited Series|Series|Film|Movie)\)\s*$/i,
    /\s*:\s*(?:Season|Part|Volume|Book|Chapter)\s+\d+\s*$/i,
    /\s+(?:Season|Part)\s+\d+\s*$/i,
    /\s+\|\s*Netflix\s*$/i
  ];

  const NON_TITLE_LABELS = new Set([
    'netflix',
    'home',
    'tv shows',
    'movies',
    'new & popular',
    'my list',
    'browse by languages',
    'play',
    'more info',
    'resume',
    'add to my list',
    'remove from my list',
    'like',
    'dislike',
    'mute',
    'unmute',
    'close',
    'next episode',
    'episodes & info',
    'continue watching',
    'trending now',
    'top 10',
    'watch now',
    'film',
    'movie',
    'series',
    'show',
    'hd',
    '4k',
    'uhd',
    'recently added',
    'new season',
    'new episodes',
    'leaving soon',
    'audio',
    'subtitles',
    'more like this',
    'info',
    'details'
  ]);

  function cleanTitle(raw) {
    if (typeof raw !== 'string') return '';
    let value = raw
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!value) return '';

    for (const pattern of TRAILING_NOISE_PATTERNS) {
      value = value.replace(pattern, '').trim();
    }

    // Remove leading Netflix hero prefix like "Featured Content: "
    value = value.replace(/^Featured\s+Content:\s*/i, '').trim();

    // Remove leading rank prefixes like "1. " or "#1 "
    value = value.replace(/^(?:#\d+|\d+\.)\s+/, '').trim();

    // Remove surrounding quotes
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1).trim();
    }

    return value;
  }

  function isValidTitle(raw) {
    const cleaned = cleanTitle(raw);
    if (!cleaned || cleaned.length < 1 || cleaned.length > 140) return false;
    if (NON_TITLE_LABELS.has(cleaned.toLowerCase())) return false;
    if (/^LOGO_[A-Z0-9_]+\|/i.test(cleaned)) return false;
    if (/\|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\|/i.test(cleaned)) return false;
    if (/^\d{4}$/.test(cleaned)) return false;
    if (/^\d+\s*(?:h|hr|hrs)(?:\s*\d+\s*(?:m|min|mins))?$/i.test(cleaned)) return false;
    if (/^\d+\s*(?:m|min|mins|seasons?|episodes?)$/i.test(cleaned)) return false;
    return true;
  }

  function normalizeForMatch(raw) {
    return cleanTitle(raw)
      .toLowerCase()
      .replace(/[\u2018\u2019\u02BC]/g, "'")
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function extractYear(text) {
    if (typeof text !== 'string') return null;
    const match = text.match(/\b(19\d{2}|20\d{2})\b/);
    if (!match) return null;
    const year = Number(match[1]);
    return year >= 1900 && year <= 2100 ? year : null;
  }

  function extractType(text) {
    if (typeof text !== 'string') return null;
    const lower = text.toLowerCase();
    if (/\b(season|seasons|limited series|episodes?|miniseries|tv show|series)\b/.test(lower)) {
      return 'series';
    }
    if (/\b(\d+\s*h\s*\d*\s*m|\d+\s*min|movie|film)\b/.test(lower)) {
      return 'movie';
    }
    return null;
  }

  function makeCacheKey(title, year, type) {
    const normTitle = normalizeForMatch(title);
    const normYear = year ? String(year) : '';
    const normType = type === 'movie' || type === 'series' ? type : '';
    return `${normTitle}|${normYear}|${normType}`;
  }

  function scoreCandidateMatch(queryTitle, candidateTitle, queryYear, candidateYear, queryType, candidateType) {
    const q = normalizeForMatch(queryTitle);
    const c = normalizeForMatch(candidateTitle);
    if (!q || !c) return 0;

    let score = 0;
    if (q === c) {
      score += 100;
    } else if (c.startsWith(q) || q.startsWith(c)) {
      const ratio = Math.min(q.length, c.length) / Math.max(q.length, c.length);
      score += Math.round(70 * ratio);
    } else if (c.includes(q) || q.includes(c)) {
      const ratio = Math.min(q.length, c.length) / Math.max(q.length, c.length);
      score += Math.round(50 * ratio);
    } else {
      const qTokens = new Set(q.split(' ').filter(Boolean));
      const cTokens = new Set(c.split(' ').filter(Boolean));
      let overlap = 0;
      for (const token of qTokens) {
        if (cTokens.has(token)) overlap += 1;
      }
      if (overlap === 0) return 0;
      score += Math.round((overlap / Math.max(qTokens.size, cTokens.size)) * 45);
    }

    if (queryYear && candidateYear) {
      const diff = Math.abs(Number(queryYear) - Number(candidateYear));
      if (diff === 0) score += 25;
      else if (diff === 1) score += 12;
      else if (diff > 3) score -= 20;
    }

    if (queryType && candidateType) {
      if (queryType === candidateType) score += 15;
      else score -= 10;
    }

    return score;
  }

  function extractNetflixId(urlOrHref) {
    if (typeof urlOrHref !== 'string') return null;
    const match = urlOrHref.match(/(?:\/title\/|\/watch\/|[?&]jbv=)(\d{5,12})/);
    return match ? match[1] : null;
  }

  function formatRating(rating) {
    const num = Number(rating);
    if (!Number.isFinite(num) || num <= 0 || num > 10) return null;
    return num.toFixed(1);
  }

  function formatVoteCount(votes) {
    if (votes === null || votes === undefined || votes === '') return null;
    if (typeof votes === 'string') {
      const trimmed = votes.trim();
      if (!trimmed || trimmed.toUpperCase() === 'N/A') return null;
      if (/^\d+(?:\.\d+)?[KM]$/i.test(trimmed)) return trimmed.toUpperCase();
      const cleaned = Number(trimmed.replace(/,/g, ''));
      if (!Number.isFinite(cleaned) || cleaned <= 0) return null;
      if (cleaned >= 1000000) return `${(cleaned / 1000000).toFixed(1)}M`;
      if (cleaned >= 1000) return `${(cleaned / 1000).toFixed(1)}K`;
      return String(Math.round(cleaned));
    }
    const num = Number(votes);
    if (!Number.isFinite(num) || num <= 0) return null;
    if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
    if (num >= 1000) return `${(num / 1000).toFixed(1)}K`;
    return String(Math.round(num));
  }

  function getRatingTier(rating) {
    const num = Number(rating);
    if (!Number.isFinite(num) || num <= 0) return 'none';
    if (num >= 8.0) return 'high';
    if (num >= 6.5) return 'good';
    return 'low';
  }

  const api = {
    cleanTitle,
    isValidTitle,
    normalizeForMatch,
    extractYear,
    extractType,
    makeCacheKey,
    scoreCandidateMatch,
    extractNetflixId,
    formatRating,
    formatVoteCount,
    getRatingTier
  };

  root.NetflixImdbTitleUtils = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
