/* global chrome, NetflixImdbTitleUtils, NetflixImdbDomExtractors */
(function initContentScript() {
  'use strict';

  const BADGE_CLASS = 'nimdb-badge';
  const PROCESSED_ATTR = 'data-nimdb-key';
  const SETTINGS_KEY = 'netflixImdbSettings';

  const DEFAULT_SETTINGS = {
    enabled: true,
    showOnCards: true,
    showOnModals: true,
    showOnBillboard: true,
    showVotes: true,
    showRottenTomatoes: true,
    highlightHighRated: true,
    minRatingHighlight: 8.0,
    hideUnratedBadge: true
  };

  let settings = { ...DEFAULT_SETTINGS };
  let lastUrl = location.href;
  let scanTimer = null;
  let intersectionObserver = null;
  let mutationObserver = null;

  const localResultCache = new Map();
  const observedCards = new WeakSet();

  function safeSendMessage(message) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
            return;
          }
          resolve(response || { ok: false });
        });
      } catch (err) {
        resolve({ ok: false, error: err.message });
      }
    });
  }

  function removeAllBadges() {
    document.querySelectorAll(`.${BADGE_CLASS}`).forEach((el) => el.remove());
    document.querySelectorAll(`[${PROCESSED_ATTR}]`).forEach((el) => el.removeAttribute(PROCESSED_ATTR));
  }

  function buildBadgeElement(info, surface, isLoading) {
    const isLink = Boolean(info && info.imdbUrl && (surface === 'preview' || surface === 'detail' || surface === 'billboard'));
    const el = document.createElement(isLink ? 'a' : 'div');
    el.className = `${BADGE_CLASS} nimdb-surface-${surface}`;

    if (isLink) {
      el.href = info.imdbUrl;
      el.target = '_blank';
      el.rel = 'noopener noreferrer';
      el.addEventListener('click', (e) => e.stopPropagation());
    }

    if (isLoading) {
      el.classList.add('nimdb-loading');
      el.textContent = 'IMDb ...';
      return el;
    }

    if (!info || !info.found || !info.rating) {
      el.classList.add('nimdb-na');
      el.innerHTML = '<span class="nimdb-tag">IMDb</span><span class="nimdb-score">N/A</span>';
      return el;
    }

    const numeric = Number(info.rating);
    const tier = NetflixImdbTitleUtils.getRatingTier(numeric);
    el.classList.add(`nimdb-tier-${tier}`);

    if (settings.highlightHighRated && numeric >= Number(settings.minRatingHighlight || 8.0)) {
      el.classList.add('nimdb-highlight');
    }

    const tooltipParts = [`IMDb ${info.rating}/10`];
    if (info.votes) tooltipParts.push(`${info.votes} votes`);
    if (info.rottenTomatoes) tooltipParts.push(`Rotten Tomatoes ${info.rottenTomatoes}`);
    if (info.metascore) tooltipParts.push(`Metascore ${info.metascore}`);
    if (info.year) tooltipParts.push(`(${info.year})`);
    if (info.source) {
      const sourceLabel =
        info.source === 'imdb'
          ? 'Official IMDb Dataset'
          : info.source === 'omdb'
            ? 'OMDb'
            : 'Cinemeta (may lag)';
      tooltipParts.push(`via ${sourceLabel}`);
    }
    el.title = tooltipParts.join(' • ');

    const tag = document.createElement('span');
    tag.className = 'nimdb-tag';
    tag.textContent = 'IMDb';

    const score = document.createElement('span');
    score.className = 'nimdb-score';
    score.textContent = info.rating;

    el.appendChild(tag);
    el.appendChild(score);

    if (settings.showVotes) {
      const formattedVotes = NetflixImdbTitleUtils.formatVoteCount(info.votesRaw || info.votes);
      if (formattedVotes) {
        const votesEl = document.createElement('span');
        votesEl.className = 'nimdb-votes';
        votesEl.textContent = `(${formattedVotes})`;
        el.appendChild(votesEl);
      }
    }

    if (settings.showRottenTomatoes && info.rottenTomatoes && surface !== 'card' && surface !== 'mlt') {
      const rt = document.createElement('span');
      rt.className = 'nimdb-rt';
      rt.textContent = `🍅 ${info.rottenTomatoes}`;
      el.appendChild(rt);
    }

    return el;
  }

  function ensurePositionedParent(host) {
    if (!host) return;
    const style = window.getComputedStyle(host);
    if (style.position === 'static') {
      host.classList.add('nimdb-host-relative');
    }
  }

  function mountBadge(host, badge, surface) {
    if (!host) return;
    host.querySelectorAll(`:scope > .${BADGE_CLASS}`).forEach((old) => old.remove());
    if (!badge) return;

    if (surface === 'card' || surface === 'mlt' || surface === 'billboard') {
      ensurePositionedParent(host);
    }
    host.appendChild(badge);
  }

  async function resolveAndRender(targetEl, extracted, mountEl) {
    if (!settings.enabled || !extracted || !extracted.title) return;

    const key = NetflixImdbTitleUtils.makeCacheKey(extracted.title, extracted.year, extracted.type);
    if (targetEl.getAttribute(PROCESSED_ATTR) === key) return;
    targetEl.setAttribute(PROCESSED_ATTR, key);

    const surface = extracted.surface;
    const host = mountEl || targetEl;

    if (localResultCache.has(key)) {
      const cached = localResultCache.get(key);
      if (cached && cached.found) {
        mountBadge(host, buildBadgeElement(cached, surface, false), surface);
      } else if (!settings.hideUnratedBadge) {
        mountBadge(host, buildBadgeElement(cached, surface, false), surface);
      } else {
        mountBadge(host, null, surface);
      }
      return;
    }

    if (surface !== 'card' && surface !== 'mlt') {
      mountBadge(host, buildBadgeElement(null, surface, true), surface);
    }

    const response = await safeSendMessage({
      type: 'GET_RATING',
      payload: {
        title: extracted.title,
        year: extracted.year,
        type: extracted.type
      }
    });

    if (targetEl.getAttribute(PROCESSED_ATTR) !== key) return;

    if (!response || !response.ok || response.disabled) {
      if (!response || !response.disabled) {
        targetEl.removeAttribute(PROCESSED_ATTR);
      }
      mountBadge(host, null, surface);
      return;
    }

    const info = response.data;
    if (info && !info.error) {
      localResultCache.set(key, info);
    }

    if (info && info.found && info.rating) {
      mountBadge(host, buildBadgeElement(info, surface, false), surface);
    } else if (!settings.hideUnratedBadge) {
      mountBadge(host, buildBadgeElement(info, surface, false), surface);
    } else {
      mountBadge(host, null, surface);
    }
  }

  function processCard(cardEl) {
    if (!settings.enabled || !settings.showOnCards) return;
    const extracted = NetflixImdbDomExtractors.extractFromCard(cardEl);
    if (!extracted) return;

    const mountEl =
      cardEl.querySelector('[data-card-theme-media]') ||
      cardEl.querySelector('[data-uia="card-image-focus-host"]') ||
      cardEl.querySelector('.boxart-container') ||
      cardEl.querySelector('.slider-refocus') ||
      cardEl;
    resolveAndRender(cardEl, extracted, mountEl);
  }

  function setupIntersectionObserver() {
    if (intersectionObserver) intersectionObserver.disconnect();
    if (typeof IntersectionObserver !== 'function') return;

    intersectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            processCard(entry.target);
          }
        }
      },
      {
        rootMargin: '400px 250px'
      }
    );
  }

  function isInsideExcludedSurface(el) {
    return Boolean(
      el.closest('.previewModal--container, .detail-modal, .billboard-row, .billboard-pane, .pinning-header')
    );
  }

  function scanCards() {
    if (!settings.showOnCards) return;
    const cards = document.querySelectorAll(
      [
        'a[data-uia="standard-card"]',
        'a[data-uia="progress-card"]',
        'a[data-uia="ranked-card"]',
        '.title-card-container',
        '.title-card',
        '.slider-refocus[aria-label]',
        '[data-uia="title-card"]',
        'a[href*="jbv="]',
        'a[href*="/watch/"]',
        'a[href*="/title/"]'
      ].join(', ')
    );
    for (const card of cards) {
      if (isInsideExcludedSurface(card)) continue;
      if (card.getAttribute && card.getAttribute('data-uia') === 'episodic-card') continue;

      const outerCard = card.closest('.title-card-container, .title-card, [data-uia="title-card"]');
      if (outerCard && outerCard !== card) continue;

      if (!observedCards.has(card)) {
        observedCards.add(card);
        const rect = card.getBoundingClientRect();
        const nearViewport =
          rect.width > 0 &&
          rect.height > 0 &&
          rect.bottom >= -400 &&
          rect.top <= window.innerHeight + 400;

        if (nearViewport || !intersectionObserver) {
          processCard(card);
        }
        if (intersectionObserver) {
          intersectionObserver.observe(card);
        }
      } else if (!card.getAttribute(PROCESSED_ATTR)) {
        processCard(card);
      }
    }
  }

  function scanMoreLikeThisCards() {
    if (!settings.showOnCards && !settings.showOnModals) return;
    const cards = document.querySelectorAll('.moreLikeThis--container .titleCard--container, [data-uia="titleCard--container"]');
    for (const card of cards) {
      const extracted = NetflixImdbDomExtractors.extractFromMoreLikeThisCard(card);
      if (!extracted) continue;
      const mountEl = card.querySelector('.titleCard-imageWrapper') || card;
      resolveAndRender(card, extracted, mountEl);
    }
  }

  function scanModals() {
    if (!settings.showOnModals) return;
    const modals = document.querySelectorAll(
      '[data-uia="modal-motion-container-DETAIL_MODAL"], .previewModal--container'
    );
    for (const modal of modals) {
      const extracted = NetflixImdbDomExtractors.extractFromPreviewModal(modal);
      if (!extracted) continue;

      const mountEl =
        modal.querySelector('[data-uia="videoMetadata--container"]') ||
        modal.querySelector('.videoMetadata--container') ||
        modal.querySelector('.previewModal--detailsMetadata-left') ||
        modal.querySelector('.previewModal--metadatAndControls-container') ||
        modal;

      resolveAndRender(modal, extracted, mountEl);
    }
  }

  function findBillboardElement() {
    const direct = document.querySelector(
      [
        '.billboard-row .billboard',
        '.billboard-pane',
        '.volatile-billboard-animations-container .billboard',
        '[data-uia="billboard"]',
        '[data-uia="hero-billboard"]'
      ].join(', ')
    );
    if (direct) return direct;

    // Locate the hero "More Info" / "Play" button and walk UP from its parent (never match the button itself!)
    const buttons = document.querySelectorAll(
      '[data-uia="billboard-more-info"], button[aria-label="More Info"], a[href*="/watch/"][data-uia*="play"]'
    );
    for (const btn of buttons) {
      if (btn.closest('.previewModal--container, .detail-modal, .lolomoRow, .title-card-container')) continue;
      const start = btn.parentElement;
      if (!start) continue;

      const semantic = start.closest(
        'section, .billboard-row, .billboard, [data-uia="billboard"], [data-uia="hero-billboard"], [role="region"]'
      );
      if (semantic && semantic.querySelector('img[alt]')) return semantic;

      // Walk up ancestors until we hit a container that holds the hero title image/logo
      let node = start;
      for (let depth = 0; depth < 8 && node && node !== document.body; depth += 1) {
        if (node.querySelector('img[alt]')) {
          return node;
        }
        node = node.parentElement;
      }
    }

    // Last-resort text scan for the visible hero "More Info" button near the top of the page
    const allBtns = document.querySelectorAll('button, a');
    for (const btn of allBtns) {
      const label = (btn.textContent || '').trim().toLowerCase();
      if (label !== 'more info') continue;
      if (btn.closest('.previewModal--container, .detail-modal, .lolomoRow, .title-card-container')) continue;
      const rect = btn.getBoundingClientRect();
      if (rect.top >= 0 && rect.top <= window.innerHeight && btn.parentElement) {
        let node = btn.parentElement;
        for (let depth = 0; depth < 8 && node && node !== document.body; depth += 1) {
          if (node.querySelector('img[alt]')) {
            return node;
          }
          node = node.parentElement;
        }
      }
    }

    return null;
  }

  function scanBillboard() {
    if (!settings.showOnBillboard) return;
    const billboard = findBillboardElement();
    if (!billboard) return;
    const extracted = NetflixImdbDomExtractors.extractFromBillboard(billboard);
    if (!extracted) return;

    const moreInfoBtn =
      billboard.querySelector('[data-uia="billboard-more-info"]') ||
      Array.from(billboard.querySelectorAll('button, a')).find(
        (el) => (el.textContent || '').trim().toLowerCase() === 'more info'
      );

    const mountEl =
      billboard.querySelector('[data-uia="billboard-actions"]') ||
      billboard.querySelector('.billboard-links') ||
      (moreInfoBtn && moreInfoBtn.parentElement && moreInfoBtn.parentElement.parentElement) ||
      (moreInfoBtn && moreInfoBtn.parentElement) ||
      billboard.querySelector('.info.meta-layer') ||
      billboard;

    resolveAndRender(billboard, extracted, mountEl);
  }

  function scanAll() {
    if (!settings.enabled) return;

    if (location.href !== lastUrl) {
      lastUrl = location.href;
    }

    scanCards();
    scanModals();
    scanMoreLikeThisCards();
    scanBillboard();
  }

  function scheduleScan() {
    if (scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      scanAll();
    }, 250);
  }

  function setupMutationObserver() {
    if (mutationObserver) mutationObserver.disconnect();
    mutationObserver = new MutationObserver(() => {
      scheduleScan();
    });
    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  async function loadSettings() {
    const response = await safeSendMessage({ type: 'GET_SETTINGS' });
    if (response && response.ok && response.settings) {
      settings = { ...DEFAULT_SETTINGS, ...response.settings };
    }
  }

  function listenForSettingsChanges() {
    if (!chrome.storage || !chrome.storage.onChanged) return;
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'sync' || !changes[SETTINGS_KEY]) return;
      const next = changes[SETTINGS_KEY].newValue || {};
      settings = { ...DEFAULT_SETTINGS, ...next };
      localResultCache.clear();
      removeAllBadges();
      if (settings.enabled) {
        setupIntersectionObserver();
        scanAll();
      }
    });
  }

  async function init() {
    if (!document.body) return;
    await loadSettings();
    setupIntersectionObserver();
    setupMutationObserver();
    listenForSettingsChanges();
    if (settings.enabled) {
      scanAll();
    }
  }

  init();
})();
