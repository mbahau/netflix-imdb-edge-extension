'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

test('manifest.json is valid Manifest V3 and all referenced files exist', () => {
  const manifestPath = path.join(ROOT, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.name);
  assert.ok(manifest.version);
  assert.ok(manifest.background && manifest.background.service_worker);
  assert.ok(fs.existsSync(path.join(ROOT, manifest.background.service_worker)));

  assert.ok(manifest.action && manifest.action.default_popup);
  assert.ok(fs.existsSync(path.join(ROOT, manifest.action.default_popup)));

  for (const iconPath of Object.values(manifest.icons || {})) {
    const fullPath = path.join(ROOT, iconPath);
    assert.ok(fs.existsSync(fullPath), `Missing icon: ${iconPath}`);
    const stat = fs.statSync(fullPath);
    assert.ok(stat.size > 50, `Icon too small: ${iconPath}`);
  }

  for (const cs of manifest.content_scripts || []) {
    for (const jsFile of cs.js || []) {
      assert.ok(fs.existsSync(path.join(ROOT, jsFile)), `Missing content script: ${jsFile}`);
    }
    for (const cssFile of cs.css || []) {
      assert.ok(fs.existsSync(path.join(ROOT, cssFile)), `Missing content stylesheet: ${cssFile}`);
    }
  }
});

test('popup.html references existing css and js files', () => {
  const html = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  assert.match(html, /href="popup\.css"/);
  assert.match(html, /src="popup\.js"/);
  assert.ok(fs.existsSync(path.join(ROOT, 'popup.css')));
  assert.ok(fs.existsSync(path.join(ROOT, 'popup.js')));
});
