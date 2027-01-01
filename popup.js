/* global chrome */
'use strict';

const CHECKBOX_IDS = [
  'enabled',
  'showOnCards',
  'showOnModals',
  'showOnBillboard',
  'showVotes',
  'showRottenTomatoes',
  'highlightHighRated',
  'hideUnratedBadge'
];

function sendMessage(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(response || { ok: false });
    });
  });
}

function showSaveBanner(text) {
  const banner = document.getElementById('saveBanner');
  banner.textContent = text;
  if (!text) return;
  setTimeout(() => {
    if (banner.textContent === text) banner.textContent = '';
  }, 1800);
}

function renderStats(stats) {
  const el = document.getElementById('cacheStats');
  if (!stats) {
    el.textContent = '0 titles';
    return;
  }
  el.textContent = `${stats.found} rated (${stats.total} cached)`;
}

function renderDatasetStatus(dataset) {
  const el = document.getElementById('datasetStatus');
  if (!el) return;
  if (!dataset) {
    el.textContent = 'Unavailable';
    return;
  }
  if (dataset.syncing) {
    el.textContent = 'Syncing (~8 MB)...';
    return;
  }
  if (dataset.ready) {
    const millions = (dataset.count / 1000000).toFixed(2);
    const datePart = dataset.runDate ? ` • ${String(dataset.runDate).slice(0, 10)}` : '';
    el.textContent = `${millions}M titles${datePart}`;
    return;
  }
  if (dataset.lastError) {
    el.textContent = `Error: ${dataset.lastError}`;
    return;
  }
  el.textContent = 'Not synced yet';
}

function readForm() {
  const payload = {
    providerMode: document.getElementById('providerMode').value,
    omdbApiKey: document.getElementById('omdbApiKey').value.trim()
  };
  for (const id of CHECKBOX_IDS) {
    payload[id] = document.getElementById(id).checked;
  }
  return payload;
}

async function persistForm() {
  const response = await sendMessage({ type: 'SAVE_SETTINGS', payload: readForm() });
  if (response.ok) {
    showSaveBanner('Saved');
  } else {
    showSaveBanner(response.error || 'Could not save settings');
  }
}

async function init() {
  const [settingsRes, statsRes, datasetRes] = await Promise.all([
    sendMessage({ type: 'GET_SETTINGS' }),
    sendMessage({ type: 'GET_STATS' }),
    sendMessage({ type: 'GET_DATASET_STATUS' })
  ]);

  if (settingsRes.ok && settingsRes.settings) {
    const s = settingsRes.settings;
    for (const id of CHECKBOX_IDS) {
      document.getElementById(id).checked = Boolean(s[id]);
    }
    document.getElementById('providerMode').value = s.providerMode || 'auto';
    document.getElementById('omdbApiKey').value = s.omdbApiKey || '';
  }

  if (statsRes.ok) {
    renderStats(statsRes.stats);
  }
  if (datasetRes.ok) {
    renderDatasetStatus(datasetRes.dataset);
  }

  const syncBtn = document.getElementById('syncDatasetBtn');
  if (syncBtn) {
    syncBtn.addEventListener('click', async () => {
      syncBtn.disabled = true;
      renderDatasetStatus({ syncing: true });
      const res = await sendMessage({ type: 'SYNC_DATASET' });
      syncBtn.disabled = false;
      if (res.ok) {
        renderDatasetStatus(res.dataset);
        if (res.stats) renderStats(res.stats);
        showSaveBanner(res.dataset && res.dataset.ready ? 'IMDb index synced' : 'Sync failed');
      } else {
        renderDatasetStatus({ lastError: res.error || 'Sync failed' });
      }
    });
  }

  for (const id of CHECKBOX_IDS) {
    document.getElementById(id).addEventListener('change', persistForm);
  }
  document.getElementById('providerMode').addEventListener('change', persistForm);

  let keyTimer = null;
  document.getElementById('omdbApiKey').addEventListener('input', () => {
    clearTimeout(keyTimer);
    keyTimer = setTimeout(persistForm, 450);
  });

  document.getElementById('testKeyBtn').addEventListener('click', async () => {
    const btn = document.getElementById('testKeyBtn');
    const status = document.getElementById('keyStatus');
    const apiKey = document.getElementById('omdbApiKey').value.trim();

    btn.disabled = true;
    status.className = 'status-text';
    status.textContent = 'Testing OMDb key...';

    const res = await sendMessage({ type: 'TEST_OMDB_KEY', apiKey });
    btn.disabled = false;

    if (res.ok) {
      status.className = 'status-text status-ok';
      status.textContent = `Valid! ${res.sample}`;
      await persistForm();
    } else {
      status.className = 'status-text status-err';
      status.textContent = res.error || 'Invalid OMDb API key';
    }
  });

  document.getElementById('clearCacheBtn').addEventListener('click', async () => {
    const btn = document.getElementById('clearCacheBtn');
    btn.disabled = true;
    const res = await sendMessage({ type: 'CLEAR_CACHE' });
    btn.disabled = false;
    if (res.ok) {
      renderStats(res.stats);
      showSaveBanner('Cache cleared');
    }
  });
}

document.addEventListener('DOMContentLoaded', init);
