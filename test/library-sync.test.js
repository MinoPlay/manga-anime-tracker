const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const storageScript = fs.readFileSync(path.join(__dirname, '../js/storage.js'), 'utf8');
const redesignScript = fs.readFileSync(path.join(__dirname, '../js/redesign.js'), 'utf8');
const cacheKey = 'myshelf-redesign-library-v1';

function createApp(cache, source, failure = false) {
  const values = new Map(cache ? [[cacheKey, JSON.stringify(cache)]] : []);
  const elements = new Map();
  const element = () => ({
    textContent: '', value: '', innerHTML: '',
    classList: { add() {}, remove() {}, toggle() {} },
    style: { setProperty() {} },
    addEventListener() {},
    querySelector() { return element(); },
    querySelectorAll() { return []; }
  });
  const context = vm.createContext({
    console, setTimeout, clearTimeout,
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
      addEventListener() {}
    },
    window: { scrollTo() {} },
    fetch: async () => {
      if (failure) throw new Error('offline');
      return { ok: true, json: async () => source };
    }
  });
  vm.runInContext(storageScript, context);
  vm.runInContext(redesignScript, context);
  return { values, elements };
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
