import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { isOptionalStudyAlertsChunkError } from '../utils/chunkRecovery';

test('only a network failure naming the optional reminder bundle skips page recovery', () => {
  const url = 'https://boardly.cfd/assets/StudyAlerts-VaA-rHaZ.js';
  assert.equal(isOptionalStudyAlertsChunkError(new TypeError('Failed to fetch dynamically imported module: '+url)), true);
  assert.equal(isOptionalStudyAlertsChunkError(new Error('error loading dynamically imported module: '+url)), true);
  assert.equal(isOptionalStudyAlertsChunkError(new Error('Failed to fetch dynamically imported module: /assets/SettingsPage-example.js')), false);
  assert.equal(isOptionalStudyAlertsChunkError(new Error('Cannot read properties of undefined (reading StudyAlerts)')), false);
});

test('Vite keeps the original preload rejection and reminders are isolated from the routed app', () => {
  const boot = fs.readFileSync('src/main.tsx','utf8');
  const preloadHandler = boot.slice(boot.indexOf("'vite:preloadError'"), boot.indexOf("window.addEventListener('error'"));
  assert.match(preloadHandler,/isOptionalStudyAlertsChunkError\(cause\)/);
  assert.match(preloadHandler,/performCacheBustingReload\(false\)/);
  assert.doesNotMatch(preloadHandler,/event\.preventDefault\(/);
  const app = fs.readFileSync('src/App.tsx','utf8');
  assert.match(app,/mod\?\.StudyAlerts\s*\?\?\s*NoStudyAlerts/);
  assert.match(app,/<AppInner\s*\/>[\s\S]*?<SafeComponentBoundary name="Study alerts"[\s\S]*?<StudyAlerts\s/);
});
