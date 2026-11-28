// The Campaign Exporter is its own add-on: its own id, its own message tag
// loaded before the shared sheet scripts, and nothing of it in the action bar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { exporterManifest, EXPORTER_ID } from '../scripts/build-exporter.mjs';
import { manifest } from '../scripts/build.mjs';

test('exporter: separate add-on with its own message tag', () => {
  assert.equal(exporterManifest.browser_specific_settings.gecko.id, EXPORTER_ID);
  assert.notEqual(EXPORTER_ID, manifest.browser_specific_settings.gecko.id);
  for (const cs of exporterManifest.content_scripts.filter((c) => c.js.includes('src/shared/wire.js'))) {
    assert.equal(cs.js[0], 'exporter/src/tag.js', 'tag before wire.js');
  }
  assert.match(exporterManifest.browser_specific_settings.gecko.update_url, /exporter\/updates\.json$/);
  const bar = JSON.stringify(manifest);
  assert.ok(!/exporter|host_permissions|background/.test(bar), 'action bar has no exporter parts');
});

// page.js against a stand-in for Roll20's window.Campaign: the character list,
// and a "Selected characters" export that holds only those characters.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function fakeRoll20() {
  const coll = (items) => ({ models: items, length: items.length, toJSON: () => items.map((m) => (m.toJSON ? m.toJSON() : m)) });
  const char = (id, name, folderless, controlledby = '') => ({
    id,
    attribs: coll([{ name: 'hp', current: '7' }]),
    abilities: coll([]),
    toJSON: () => ({ id, name, controlledby, inplayerjournals: '', bio: 'x', archived: false }),
    _getLatestBlob: (key, cb) => cb(key === 'bio' ? '%3Cp%3E' + name + '%3C/p%3E' : ''),
    folderless,
  });
  const chars = [char('-A', 'Aria', false, '-P1'), char('-B', 'Bandit', false), char('-C', 'Cleric', true)];
  const page = { fullyLoaded: true, thegraphics: coll([{ imgsrc: 'https://files.d20.io/images/1/map/original.png' }]), thetexts: coll([]), thepaths: coll([]), toJSON: () => ({ id: '-Pg', name: 'Map' }) };
  const journalfolder = JSON.stringify([{ n: 'Heroes', id: 'f1', i: ['-A'] }, { n: 'Foes', id: 'f2', i: ['-B', { n: 'Bosses', id: 'f3', i: [] }] }, '-H']);
  const Campaign = {
    pages: coll([page]),
    characters: { ...coll(chars), get: (id) => chars.find((c) => c.id === id) },
    handouts: coll([{ toJSON: () => ({ id: '-H', name: 'Letter' }) }]),
    players: coll([{ id: '-P1', macros: coll([{ name: 'm' }]), toJSON: () => ({ id: '-P1', displayname: 'Sam' }) }]),
    rollabletables: coll([{ tableitems: coll([]), toJSON: () => ({ id: '-T' }) }]),
    get: (k) => (k === 'journalfolder' ? journalfolder : undefined),
    toJSON: () => ({ journalfolder, turnorder: '[]', jukeboxfolder: '[]' }),
  };
  const document = new EventTarget();
  document.title = 'My Game | Roll20';
  const window = { Campaign, campaign_id: 42 };
  window.top = window;
  const ctx = vm.createContext({ window, document, CustomEvent, setTimeout, clearTimeout, console });
  vm.runInContext(readFileSync(new URL('../exporter/src/page.js', import.meta.url), 'utf8'), ctx);
  const ask = (type, detail, answer) => new Promise((resolve, reject) => {
    const chunks = [];
    document.addEventListener('r20x-error', (e) => reject(new Error(JSON.parse(e.detail).message)));
    document.addEventListener('r20x-' + answer, (e) => {
      const d = JSON.parse(e.detail);
      if (answer !== 'chunk') { resolve(d); return; }
      chunks[d.i] = d.s;
      if (chunks.filter((x) => x !== undefined).length === d.n) resolve(JSON.parse(chunks.join('')));
    });
    document.dispatchEvent(new CustomEvent('r20x-' + type, detail ? { detail: JSON.stringify(detail) } : undefined));
  });
  return { ask };
}

test('exporter: lists characters with their Journal folders', async () => {
  const { ask } = fakeRoll20();
  const r = await ask('list-get', null, 'list');
  assert.deepEqual(r.characters.map((c) => [c.name, c.folder, c.pc]), [['Aria', 'Heroes', true], ['Bandit', 'Foes', false], ['Cleric', '', false]]);
});

test('exporter: selected characters export only those characters', { timeout: 20000 }, async () => {
  const { ask } = fakeRoll20();
  const camp = await ask('collect', { only: ['-A', '-C'] }, 'chunk');
  assert.equal(camp.r20e.scope, 'characters');
  assert.deepEqual(camp.characters.map((c) => c.name), ['Aria', 'Cleric']);
  assert.equal(camp.characters[0].bio, '<p>Aria</p>');
  assert.deepEqual(camp.characters[0].attributes, [{ name: 'hp', current: '7' }]);
  for (const k of ['pages', 'handouts', 'tables', 'decks', 'macros', 'jukebox', 'turnorder', 'jukeboxfolder']) assert.deepEqual(camp[k], [], k);
  assert.equal(camp.players.length, 1, 'players kept for ownership');
  // Folders keep only the chosen characters; empty ones go; unfiled ones are added.
  assert.deepEqual(camp.journalfolder, [{ n: 'Heroes', id: 'f1', i: ['-A'] }, '-C']);
});
