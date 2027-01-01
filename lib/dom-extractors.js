/* global module, require */
(function initDomExtractors(root) {
  'use strict';

  const titleUtils =
    root.NetflixImdbTitleUtils ||
    (typeof require === 'function' ? require('./title-utils.js') : null);

  function getAttr(el, name) {
    if (!el || typeof el.getAttribute !== 'function') return '';
    return (el.getAttribute(name) || '').trim();
  }

  function queryOne(el, selector) {
    if (!el || typeof el.querySelector !== 'function') return null;
    return el.querySelector(selector);
  }

  function getText(el) {
    if (!el) return '';
    return (el.textContent || '').trim();
  }

  const CARD_ANCHOR_SELECTOR = 'a[href*="/watch/"], a[href*="/title/"], a[href*="jbv="]';

  function extractFromCard(cardEl) {
    if (!cardEl) return null;

    // Skip episodic-card ("Hooked from the First Episode" etc.) where aria-label is the episode name (e.g. "Pilot")
    const cardUia = getAttr(cardEl, 'data-uia');
    if (cardUia === 'episodic-card') return null;

    const anchor =
      (cardEl.matches && cardEl.matches(CARD_ANCHOR_SELECTOR) ? cardEl : null) ||
      queryOne(cardEl, CARD_ANCHOR_SELECTOR);

    if (getAttr(anchor, 'data-uia') === 'episodic-card') return null;

    const ariaLabel = getAttr(anchor, 'aria-label') || getAttr(cardEl, 'aria-label');
    const fallbackTextEl = queryOne(cardEl, '.fallback-text');
    const imgEl = queryOne(cardEl, 'img[alt]');
    const imgAlt = getAttr(imgEl, 'alt');
    const fallbackText = getText(fallbackTextEl);
    const titleAttr = getAttr(anchor, 'title') || getAttr(cardEl, 'title');

    const candidates = [ariaLabel, fallbackText, imgAlt, titleAttr];
    let title = '';
    for (const candidate of candidates) {
      const cleaned = titleUtils.cleanTitle(candidate);
      if (titleUtils.isValidTitle(cleaned)) {
        title = cleaned;
        break;
      }
    }
    if (!title) return null;

    const href = getAttr(anchor, 'href');
    const netflixId = titleUtils.extractNetflixId(href);

    return {
      title,
      year: null,
      type: null,
      netflixId,
      surface: 'card'
    };
  }

  function extractFromPreviewModal(modalEl) {
    if (!modalEl) return null;

    const sectionStrongEl = queryOne(modalEl, '.previewModal--section-header strong');
    const storyArtImg = queryOne(modalEl, '.playerModel--player__storyArt[alt]');
    const logoImg = queryOne(
      modalEl,
      '.previewModal--player-titleTreatment-logo, .previewModal--boxart, .previewModal--player-titleTreatment img[alt], img[alt]'
    );
    const titleEl = queryOne(
      modalEl,
      '.previewModal--player-titleTreatmentWrapper [aria-label], .previewModal--detailsMetadata-left h3'
    );
    const playAnchor = queryOne(modalEl, CARD_ANCHOR_SELECTOR);

    const candidates = [
      getText(sectionStrongEl),
      getAttr(storyArtImg, 'alt'),
      getAttr(logoImg, 'alt'),
      getAttr(titleEl, 'aria-label'),
      getText(titleEl),
      getAttr(playAnchor, 'aria-label')
    ];
    let title = '';
    for (const candidate of candidates) {
      const cleaned = titleUtils.cleanTitle(candidate);
      if (titleUtils.isValidTitle(cleaned)) {
        title = cleaned;
        break;
      }
    }
    if (!title) return null;

    const metaEl = queryOne(
      modalEl,
      '[data-uia="videoMetadata--container"], .videoMetadata--container, .previewModal--detailsMetadata-info, .previewModal--metadatAndControls-container'
    );
    const metaText = getText(metaEl);

    const type = titleUtils.extractType(metaText);
    const year = type === 'series' ? null : titleUtils.extractYear(metaText);
    const netflixId = titleUtils.extractNetflixId(getAttr(playAnchor, 'href'));
    const isDetail = Boolean(
      (getAttr(modalEl, 'data-uia') === 'modal-motion-container-DETAIL_MODAL') ||
        (modalEl.classList &&
          (modalEl.classList.contains('detail-modal') || modalEl.classList.contains('previewModal--container')) &&
          queryOne(modalEl, '.previewModal--detailsMetadata-info, [data-uia="previewModal--detailsMetadata"]'))
    );

    return {
      title,
      year,
      type,
      netflixId,
      surface: isDetail ? 'detail' : 'preview'
    };
  }

  function extractFromBillboard(billboardEl) {
    if (!billboardEl) return null;

    const logoCandidates = [];
    // Primary source on Netflix's current hero banner: <section data-uia="billboard" aria-label="Featured Content: <Title>">
    const selfAria = getAttr(billboardEl, 'aria-label');
    if (selfAria) {
      logoCandidates.push(selfAria);
    }

    const primaryLogo = queryOne(
      billboardEl,
      '.title-logo[alt], .billboard-title img[alt], .billboard-title, [data-uia="billboard-logo"] img[alt], [data-uia*="title-logo"] img[alt], [data-uia*="hero-title"], img.logo[alt]'
    );
    if (primaryLogo) {
      logoCandidates.push(getAttr(primaryLogo, 'alt'), getAttr(primaryLogo, 'title'), getText(primaryLogo));
    }

    // Fallback: inspect all img[alt] and [aria-label] inside the billboard
    if (typeof billboardEl.querySelectorAll === 'function') {
      const imgs = billboardEl.querySelectorAll('img[alt]');
      for (const img of imgs) {
        const alt = getAttr(img, 'alt');
        if (alt) logoCandidates.push(alt);
      }
      const ariaEls = billboardEl.querySelectorAll('[aria-label]');
      for (const el of ariaEls) {
        const label = getAttr(el, 'aria-label');
        if (label) logoCandidates.push(label);
      }
    }

    let title = '';
    for (const candidate of logoCandidates) {
      const cleaned = titleUtils.cleanTitle(candidate);
      if (
        titleUtils.isValidTitle(cleaned) &&
        !/^(?:play|more info|mute|unmute|replay|audio|subtitles|new season|top 10|season\s+\d+|#\d+|watch in )/i.test(
          cleaned
        )
      ) {
        title = cleaned;
        break;
      }
    }
    if (!title) return null;

    const playAnchor = queryOne(billboardEl, CARD_ANCHOR_SELECTOR);
    const metaEl = queryOne(
      billboardEl,
      '[data-uia="attributes-elements"], [data-uia="billboard-metadata"], .synopsis-fade-in, .billboard-row .info, [data-uia*="metadata"], .info.meta-layer'
    );
    const metaText = getText(metaEl) || getText(billboardEl).slice(0, 400);
    const type = titleUtils.extractType(metaText);
    const year = type === 'series' ? null : titleUtils.extractYear(metaText);

    return {
      title,
      year,
      type,
      netflixId: titleUtils.extractNetflixId(getAttr(playAnchor, 'href')),
      surface: 'billboard'
    };
  }

  function extractFromWatchPage(doc) {
    if (!doc) return null;
    const titleEl = doc.querySelector && doc.querySelector('[data-uia="video-title"]');
    if (!titleEl) return null;

    const heading = queryOne(titleEl, 'h4') || titleEl;
    const title = titleUtils.cleanTitle(getText(heading));
    if (!titleUtils.isValidTitle(title)) return null;

    const allText = getText(titleEl);
    const hasEpisode = Boolean(queryOne(titleEl, 'span') && /S\d+:E\d+|Episode/i.test(allText));

    return {
      title,
      year: null,
      type: hasEpisode ? 'series' : null,
      netflixId: null,
      surface: 'watch'
    };
  }

  function extractFromMoreLikeThisCard(cardEl) {
    if (!cardEl) return null;

    const ariaLabel = getAttr(cardEl, 'aria-label');
    const imgEl = queryOne(cardEl, '.titleCard-imageWrapper img[alt], img[alt]');
    const imgAlt = getAttr(imgEl, 'alt');

    let title = '';
    for (const candidate of [ariaLabel, imgAlt]) {
      const cleaned = titleUtils.cleanTitle(candidate);
      if (titleUtils.isValidTitle(cleaned)) {
        title = cleaned;
        break;
      }
    }
    if (!title) return null;

    const durationText = getText(queryOne(cardEl, '.duration, span.ellipsized'));
    const yearText = getText(queryOne(cardEl, '.year, .titleCard--metadataWrapper'));
    const type = titleUtils.extractType(durationText) || titleUtils.extractType(yearText);
    const year = type === 'series' ? null : titleUtils.extractYear(yearText);

    return {
      title,
      year,
      type,
      netflixId: null,
      surface: 'mlt'
    };
  }

  const api = {
    extractFromCard,
    extractFromMoreLikeThisCard,
    extractFromPreviewModal,
    extractFromBillboard,
    extractFromWatchPage
  };

  root.NetflixImdbDomExtractors = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
