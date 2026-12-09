const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { sanitizeEntries } = require('../sanitize-user-data.js');

const storageScript = fs.readFileSync(path.join(__dirname, '../js/storage.js'), 'utf8');
const redesignScript = fs.readFileSync(path.join(__dirname, '../js/redesign.js'), 'utf8');
const cacheKey = 'myshelf-redesign-library-v1';

function createApp(cache, source, failure = false) {
  const values = new Map(cache ? [[cacheKey, JSON.stringify(cache)]] : []);
  const elements = new Map();
  const documentHandlers = new Map();
  const requests = [];
  let confirmed = true;
  const element = () => ({
    textContent: '', value: '', innerHTML: '',
    classList: {
      classes: new Set(),
      add(name) { this.classes.add(name); },
      remove(name) { this.classes.delete(name); },
      toggle(name, force) {
        const enabled = force === undefined ? !this.classes.has(name) : force;
        if (enabled) this.classes.add(name); else this.classes.delete(name);
        return enabled;
      },
      contains(name) { return this.classes.has(name); }
    },
    style: { setProperty() {} },
    setAttribute() {}, removeAttribute() {},
    addEventListener() {},
    querySelector() { return element(); },
    querySelectorAll() { return []; }
  });
  const context = vm.createContext({
    console, setTimeout, clearTimeout,
    confirm: () => confirmed,
    localStorage: {
      getItem: key => values.get(key) || null,
      setItem: (key, value) => values.set(key, value),
      removeItem: key => values.delete(key)
    },
    document: {
      querySelector(selector) {
        if (!elements.has(selector)) elements.set(selector, element());
        return elements.get(selector);
      },
      querySelectorAll() { return []; },
      addEventListener(name, handler) { documentHandlers.set(name, handler); }
    },
    window: { scrollTo() {} },
    fetch: async (url, options) => {
      requests.push({ url, options });
      if (failure) throw new Error('offline');
      return { ok: true, json: async () => source };
    }
  });
  vm.runInContext(storageScript, context);
  vm.runInContext(redesignScript, context);
  return {
    values, elements, requests, documentHandlers,
    getElement: selector => context.document.querySelector(selector),
    setSource: value => { source = value; },
    setFailure: value => { failure = value; },
    setConfirmed: value => { confirmed = value; }
  };
}

async function load(cache, source, failure) {
  const app = createApp(cache, source, failure);
  await new Promise(resolve => setImmediate(resolve));
  return {
    cache: JSON.parse(app.values.get(cacheKey) || 'null'),
    status: app.elements.get('#data-status').textContent
  };
}

test('merges new published titles into an existing legacy browser cache', async () => {
  const cached = { entries: [{ id: 'a', title: 'Local edit' }, { id: 'local', title: 'Added' }] };
  const source = { entries: [{ id: 'a', title: 'Original' }, { id: 'b', title: 'New' }] };
  const result = await load(cached, source);
  assert.deepEqual(result.cache.entries, [
    { id: 'a', title: 'Local edit' },
    { id: 'b', title: 'New' },
    { id: 'local', title: 'Added' }
  ]);
});

test('refreshes an older cache from the repository collection', async () => {
  const source = JSON.parse(fs.readFileSync(path.join(__dirname, '../sanitized_data/user_summary.json'), 'utf8'));
  const cached = { entries: source.entries.slice(0, 297) };
  const result = await load(cached, source);
  assert.equal(result.cache.entries.length, source.entries.length);
  assert.equal(new Set(result.cache.entries.map(entry => entry.id)).size, source.entries.length);
});

test('refreshes unchanged fields while retaining edits, additions and removed titles', async () => {
  const base = [{ id: 'a', title: 'Old', progress: 1 }, { id: 'deleted', title: 'Removed' }];
  const cached = {
    entries: [{ id: 'a', title: 'Old', progress: 3 }, { id: 'local', title: 'Added' }],
    _sync: { sourceId: 'published', entries: base, deletedIds: ['deleted'] }
  };
  const source = { entries: [{ id: 'a', title: 'Updated', progress: 2 }, { id: 'deleted', title: 'Removed' }, { id: 'new', title: 'New' }] };
  const first = await load(cached, source);
  assert.deepEqual(first.cache.entries, [
    { id: 'a', title: 'Updated', progress: 3 },
    { id: 'new', title: 'New' },
    { id: 'local', title: 'Added' }
  ]);
  const second = await load(first.cache, source);
  assert.deepEqual(second.cache.entries, first.cache.entries);
});

test('retains the browser cache and reports a failed refresh', async () => {
  const cached = { entries: [{ id: 'a', title: 'Local' }] };
  const result = await load(cached, null, true);
  assert.deepEqual(result.cache, cached);
  assert.match(result.status, /Could not refresh/);
});

test('force refresh replaces stale browser data with the latest source and persists it', async () => {
  const cached = {
    entries: [{ id: 'a', title: 'Local edit' }, { id: 'local', title: 'Added' }],
    _sync: { sourceId: 'published', entries: [{ id: 'a', title: 'Old' }], deletedIds: ['b'] }
  };
  const app = createApp(cached, { entries: [{ id: 'a', title: 'Old' }] });
  await new Promise(resolve => setImmediate(resolve));
  const source = { entries: [{ id: 'a', title: 'Updated' }, { id: 'b', title: 'New' }] };
  app.setSource(source);
  const pending = app.elements.get('#refresh-top').onclick();
  assert.equal(app.elements.get('#refresh-top').disabled, true);
  await pending;
  const saved = JSON.parse(app.values.get(cacheKey));
  assert.deepEqual(saved.entries, source.entries);
  assert.deepEqual(saved._sync.entries, source.entries);
  assert.deepEqual(saved._sync.deletedIds, []);
  assert.equal(app.requests.at(-1).options.cache, 'no-store');
  assert.match(app.requests.at(-1).url, /\?t=\d+$/);
  assert.match(app.elements.get('#library-grid').innerHTML, /Updated/);
  assert.equal(app.elements.get('#refresh-top').disabled, false);
});

test('cancelled force refresh leaves the library untouched without fetching', async () => {
  const app = createApp(null, { entries: [{ id: 'a', title: 'Original' }] });
  await new Promise(resolve => setImmediate(resolve));
  const saved = app.values.get(cacheKey);
  app.setConfirmed(false);
  await app.elements.get('#refresh-top').onclick();
  assert.equal(app.values.get(cacheKey), saved);
  assert.equal(app.requests.length, 1);
});

test('failed force refresh preserves browser data and allows retrying', async () => {
  const app = createApp(null, { entries: [{ id: 'a', title: 'Original' }] });
  await new Promise(resolve => setImmediate(resolve));
  const saved = app.values.get(cacheKey);
  app.setFailure(true);
  await app.elements.get('#refresh-top').onclick();
  assert.equal(app.values.get(cacheKey), saved);
  assert.match(app.elements.get('#library-grid').innerHTML, /Original/);
  assert.match(app.elements.get('#data-status').textContent, /Could not refresh/);
  assert.equal(app.elements.get('#refresh-top').disabled, false);
});

test('sanitizer retains genres and personal ratings from MAL data', () => {
  const entries = sanitizeEntries([
    { node: { id: 1, title: 'A', genres: [{ name: 'Action' }, 'Drama'] }, list_status: { status: 'completed', score: 9 } },
    { node: { id: 2, title: 'B' }, list_status: { status: 'reading' } }
  ], 'manga');
  assert.deepEqual(entries[0].genres, ['Action', 'Drama']);
  assert.equal(entries[0].userScore, 9);
  assert.deepEqual(entries[1].genres, []);
  assert.equal(entries[1].userScore, 0);
  assert.equal(entries[1].status, 'watching');
});

test('sanitizer preserves anime episode duration in seconds', () => {
  const entries = sanitizeEntries([
    { node: { id: 1, title: 'A', average_episode_duration: 1420 }, list_status: {} },
    { node: { id: 2, title: 'B' }, list_status: {} }
  ], 'anime');
  assert.equal(entries[0].duration, 1420);
  assert.equal(entries[1].duration, null);
});

test('insights summarize statuses, media, genres and rated titles without rewatches', async () => {
  const app = createApp(null, { entries: [
    { id: 'a', title: 'A', type: 'anime', status: 'completed', progress: 10, genres: ['Action', 'Action', { name: 'Drama' }], userScore: 8, rewatch_count: 7 },
    { id: 'b', title: 'B', type: 'manga', status: 'watching', progress: 20, genres: [{ name: 'Action' }], userScore: 10 },
    { id: 'c', title: 'C', type: 'anime', status: 'on_hold', progress: 5, genres: [], userScore: 0 },
    { id: 'd', title: 'D', type: 'anime', status: 'plan-to-watch', progress: 0, userScore: 12 },
    { id: 'e', title: 'E', type: 'anime', status: 'unknown', progress: 0 }
  ] });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(app.elements.get('#insight-summary').innerHTML, /EPISODES WATCHED.*15.*CHAPTERS READ.*20/);
  assert.doesNotMatch(app.elements.get('#insight-summary').innerHTML, /REWATCH/i);
  assert.equal(app.elements.get('#genre-panel').classList.contains('hidden'), false);
  assert.match(app.elements.get('#genre-chart').innerHTML, /Action.*<b>2<\/b>.*Drama.*<b>1<\/b>/);
  assert.match(app.elements.get('#status-chart').innerHTML, /In progress.*<b>1<\/b>.*Planned.*<b>1<\/b>.*Completed.*<b>1<\/b>.*On hold.*<b>1<\/b>.*Other.*<b>1<\/b>/);
  assert.match(app.elements.get('#type-chart').innerHTML, /Anime.*<b>4<\/b>.*Manga.*<b>1<\/b>/);
  assert.match(app.elements.get('#rating-chart').innerHTML, /9\.0 \/ 10 average · 2 rated titles/);
  assert.equal(app.elements.get('#completion-caption').textContent, '1 of 5 titles completed');
});

test('empty insights hide the genre panel and do not invent ratings', async () => {
  const app = createApp(null, { entries: [] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.elements.get('#genre-panel').classList.contains('hidden'), true);
  assert.equal(app.elements.get('#insight-layout').classList.contains('no-genres'), true);
  assert.match(app.elements.get('#rating-chart').innerHTML, /No personal ratings yet/);
  assert.equal(app.elements.get('#completion-caption').textContent, '0 of 0 titles completed');
  app.setSource({ entries: [{ id: 'a', title: 'A', type: 'anime', status: 'completed', genres: ['Comedy'] }] });
  await app.elements.get('#refresh-top').onclick();
  assert.equal(app.elements.get('#genre-panel').classList.contains('hidden'), false);
  assert.equal(app.elements.get('#insight-layout').classList.contains('no-genres'), false);
  assert.match(app.elements.get('#genre-chart').innerHTML, /Comedy/);
});

test('new source metadata merges without overwriting an edited local rating', async () => {
  const base = [{ id: 'a', title: 'A', type: 'anime', status: 'completed' }];
  const cached = { entries: [{ ...base[0], userScore: 7 }], _sync: { sourceId: 'published', entries: base, deletedIds: [] } };
  const source = { entries: [{ ...base[0], userScore: 9, genres: ['Adventure'] }] };
  const result = await load(cached, source);
  assert.equal(result.cache.entries[0].userScore, 7);
  assert.deepEqual(result.cache.entries[0].genres, ['Adventure']);
});

test('watch time uses available anime durations and identifies missing watched titles', async () => {
  const app = createApp(null, { entries: [
    { id: 'a', title: 'A', type: 'anime', status: 'watching', progress: 2, duration: 43200 },
    { id: 'b', title: 'B', type: 'anime', status: 'completed', progress: 5, duration: 0 },
    { id: 'c', title: 'C', type: 'anime', status: 'plan-to-watch', progress: 0 },
    { id: 'd', title: 'D', type: 'manga', status: 'watching', progress: 100, duration: 43200 }
  ] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.elements.get('#watch-time').textContent, '24 hours · 1 day');
  assert.match(app.elements.get('#watch-time-detail').textContent, /Estimated.*rewatches are not included.*Missing duration for 1 watched title\./);
  app.setSource({ entries: [{ id: 'a', title: 'A', type: 'anime', status: 'watching', progress: 3, duration: 43200 }] });
  await app.elements.get('#refresh-top').onclick();
  assert.equal(app.elements.get('#watch-time').textContent, '36 hours · 1.5 days');
  assert.doesNotMatch(app.elements.get('#watch-time-detail').textContent, /Missing duration/);
});

test('watch time is unavailable without episode durations or watched episodes', async () => {
  const app = createApp(null, { entries: [{ id: 'a', title: 'A', type: 'anime', status: 'watching', progress: 2 }] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.elements.get('#watch-time').textContent, 'Unavailable');
  assert.match(app.elements.get('#watch-time-detail').textContent, /episode durations are missing/);
  app.setSource({ entries: [{ id: 'a', title: 'A', type: 'anime', status: 'plan-to-watch', progress: 0, duration: 1420 }] });
  await app.elements.get('#refresh-top').onclick();
  assert.equal(app.elements.get('#watch-time').textContent, 'Unavailable');
  assert.match(app.elements.get('#watch-time-detail').textContent, /no watched episodes/);
});

test('editing a personal rating updates insights immediately', async () => {
  const app = createApp(null, { entries: [{ id: 'a', title: 'A', type: 'anime', status: 'watching', progress: 1, userScore: 0 }] });
  await new Promise(resolve => setImmediate(resolve));
  app.documentHandlers.get('click')({ target: { closest: selector => selector === '[data-entry]' ? { dataset: { entry: 'a' } } : null } });
  app.getElement('#edit-score').value = '8';
  app.elements.get('#edit-progress').value = '1';
  app.elements.get('#save-entry').onclick();
  assert.match(app.elements.get('#rating-chart').innerHTML, /8\.0 \/ 10 average · 1 rated title/);
});

test('an error on a later export page fails instead of returning a partial list', async () => {
  const script = fs.readFileSync(path.join(__dirname, '../fetch-user-data.js'), 'utf8')
    .replace(/main\(\);\s*$/, 'globalThis.fetchPage = fetchPaginatedData;');
  let requests = 0;
  const https = { get(url, options, callback) {
    assert.match(url, /average_episode_duration/);
    const request = new EventEmitter();
    const response = new EventEmitter();
    response.statusCode = ++requests === 1 ? 200 : 500;
    response.statusMessage = 'Server Error';
    process.nextTick(() => {
      callback(response);
      if (response.statusCode === 200) {
        response.emit('data', JSON.stringify({ data: [{ node: { id: 1 } }], paging: { next: 'https://example.test/?offset=25' } }));
        response.emit('end');
      }
    });
    return request;
  } };
  const context = vm.createContext({ console, URL, __dirname: path.join(__dirname, '..'), process: { env: { USE_PROXY: 'false' } }, setTimeout, clearTimeout, require: name => name === 'https' ? https : require(name) });
  vm.runInContext(script, context);
  await assert.rejects(context.fetchPage('/test', 'test list', 'anime'), /HTTP 500/);
  assert.equal(requests, 2);
});
