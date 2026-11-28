// Campaign exporter, page side. Runs in Roll20's own page (MAIN world) because
// the campaign lives in Roll20's window.Campaign models. It only reads: it
// asks Roll20 to load archived pages and the text "blobs" (bios, notes,
// default tokens) the same way Roll20's own editor does, then hands the
// whole campaign to the extension as JSON over DOM events.
(function () {
  'use strict';
  if (window.top !== window || window.__r20xCollector) return;
  window.__r20xCollector = true;

  const send = (type, data) => document.dispatchEvent(new CustomEvent('r20x-' + type, { detail: JSON.stringify(data) }));
  const progress = (text, done, total) => send('progress', { text, done, total });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const parse = (s, fallback) => { try { return typeof s === 'string' ? (s ? JSON.parse(s) : fallback) : s ?? fallback; } catch { return fallback; } };
  const split = (s) => (Array.isArray(s) ? s : String(s || '').split(',')).map((x) => x.trim()).filter(Boolean);
  const sides = (s) => (Array.isArray(s) ? s : String(s || '').split('|')).map((x) => { try { return decodeURIComponent(x); } catch { return x; } }).filter(Boolean);
  const json = (m) => { try { return m && typeof m.toJSON === 'function' ? m.toJSON() : {}; } catch { return {}; } };
  const list = (c) => { try { return c && typeof c.toJSON === 'function' ? c.toJSON() : []; } catch { return []; } };

  // Roll20 keeps long texts out of the models; fetch them like the editor does.
  function blob(model, key) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      try { model._getLatestBlob(key, (v) => finish(v == null ? '' : v)); } catch { finish(''); }
      setTimeout(() => finish(''), 20000);
    });
  }
  const unescapeText = (s) => { try { return unescape(String(s || '')); } catch { return String(s || ''); } };

  async function loadEverything(C, chars, withPages) {
    const pages = withPages ? C.pages.models : [];
    const archived = pages.filter((p) => !p.fullyLoaded);
    for (const [i, p] of archived.entries()) {
      progress('Loading archived pages', i, archived.length);
      try { p.fullyLoadPage(); } catch { /* keep going */ }
      for (let t = 0; t < 50 && !p.fullyLoaded; t++) await wait(100);
    }
    // Character attributes arrive in the background; wait until they settle.
    let last = -1;
    let still = 0;
    for (let t = 0; t < 60 && still < 3; t++) {
      const n = chars.reduce((s, c) => s + (c.attribs ? c.attribs.length : 0), 0);
      progress('Loading character sheets', chars.filter((c) => c.attribs && c.attribs.length).length, chars.length);
      still = n === last ? still + 1 : 0;
      last = n;
      await wait(1000);
    }
  }

  // Roll20 only loads a character's attributes and abilities when its sheet
  // is opened. Read the rest straight from Roll20's database instead.
  function stored(coll) {
    return new Promise((resolve) => {
      const ref = coll && coll.backboneFirebase && coll.backboneFirebase.reference;
      if (!ref || typeof ref.once !== 'function') { resolve(null); return; }
      let done = false;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      try {
        ref.once('value', (snap) => {
          const val = snap && typeof snap.val === 'function' ? snap.val() : null;
          finish(val && typeof val === 'object' ? Object.entries(val).map(([id, a]) => ({ id, ...a })) : []);
        }, () => finish(null));
      } catch { finish(null); }
      setTimeout(() => finish(null), 20000);
    });
  }
  async function fullList(coll) {
    const have = list(coll);
    if (have.length) return have;
    try { if (coll && typeof coll.fetch === 'function' && coll.backboneFirebase) coll.fetch(coll.backboneFirebase.reference); } catch { /* try the database read */ }
    for (let t = 0; t < 10 && coll && !coll.length; t++) await wait(200);
    if (coll && coll.length) return list(coll);
    return (await stored(coll)) || [];
  }

  // Keep only the given ids in a Journal folder tree, dropping folders left empty.
  function pruneTree(tree, keep) {
    const out = [];
    for (const e of tree || []) {
      if (typeof e === 'string') { if (keep.has(e)) out.push(e); continue; }
      if (!e || typeof e !== 'object') continue;
      const i = pruneTree(e.i, keep);
      if (i.length) out.push({ ...e, i });
    }
    return out;
  }

  // only: character ids to export (just those characters, nothing else), or
  // null for the whole campaign.
  async function collect(only) {
    const C = window.Campaign;
    if (!C || !C.pages) throw new Error('The Roll20 campaign has not finished loading.');
    const keep = only ? new Set(only) : null;
    const chars = keep ? C.characters.models.filter((c) => keep.has(c.id)) : C.characters.models;
    if (keep && !chars.length) throw new Error('None of the chosen characters are in this campaign any more.');
    await loadEverything(C, chars, !keep);
    const out = json(C);
    out.R20Exporter_format = '1.0';
    out.r20e = { format: 1, exported: new Date().toISOString(), exporter: 'Roll20embetterment', scope: keep ? 'characters' : 'campaign' };
    out.campaign_title = String(document.title || '').split('|')[0].trim();
    out.campaign_id = window.campaign_id;

    out.pages = keep ? [] : C.pages.models.map((p, i) => {
      progress('Reading pages', i, C.pages.models.length);
      const d = json(p);
      d.zorder = String(d.zorder || '').split(',').filter(Boolean);
      d.graphics = list(p.thegraphics).map((g) => (g.sides ? { ...g, sides: sides(g.sides) } : g));
      d.texts = list(p.thetexts);
      d.paths = list(p.thepaths).map((x) => ({ ...x, path: parse(x.path, x.path) }));
      // Anything else Roll20 keeps on a page (doors, windows, newer paths...).
      for (const k of Object.keys(p)) {
        if (!/^the/.test(k) || ['thegraphics', 'thetexts', 'thepaths'].includes(k)) continue;
        if (p[k] && typeof p[k].toJSON === 'function' && Array.isArray(p[k].models)) d[k.slice(3)] = list(p[k]);
      }
      return d;
    });

    // Attributes and abilities for every character, a few at a time.
    const sheetData = new Map();
    let loaded = 0;
    const queue = [...chars];
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        sheetData.set(c, { attributes: await fullList(c.attribs), abilities: await fullList(c.abilities) });
        progress('Loading character sheets', ++loaded, chars.length);
      }
    }));
    out.characters = [];
    for (const [i, c] of chars.entries()) {
      progress('Reading characters', i, chars.length);
      const d = json(c);
      d.attributes = sheetData.get(c).attributes;
      d.abilities = sheetData.get(c).abilities;
      d.controlledby = split(d.controlledby);
      d.inplayerjournals = split(d.inplayerjournals);
      if (d.bio) d.bio = unescapeText(await blob(c, 'bio'));
      if (d.gmnotes) d.gmnotes = unescapeText(await blob(c, 'gmnotes'));
      if (d.defaulttoken) {
        d.defaulttoken = parse(await blob(c, 'defaulttoken'), {});
        if (d.defaulttoken && d.defaulttoken.sides) d.defaulttoken.sides = sides(d.defaulttoken.sides);
      }
      out.characters.push(d);
    }

    const handouts = keep ? [] : C.handouts.models;
    out.handouts = [];
    for (const [i, h] of handouts.entries()) {
      progress('Reading handouts', i, handouts.length);
      const d = json(h);
      d.inplayerjournals = split(d.inplayerjournals);
      d.controlledby = split(d.controlledby);
      if (d.notes) d.notes = unescapeText(await blob(h, 'notes'));
      if (d.gmnotes) d.gmnotes = unescapeText(await blob(h, 'gmnotes'));
      out.handouts.push(d);
    }

    // Players stay in a characters-only export: the importer maps them to
    // Foundry users for ownership.
    out.players = C.players.models.map(json);
    out.macros = [];
    if (!keep) for (const p of C.players.models) for (const m of list(p.macros)) out.macros.push({ ...m, player_id: p.id });
    out.decks = keep ? [] : (C.decks ? C.decks.models : []).map((d) => ({ ...json(d), cards: list(d.cards) }));
    out.tables = keep ? [] : (C.rollabletables ? C.rollabletables.models : []).map((t) => ({ ...json(t), items: list(t.tableitems) }));
    out.jukebox = !keep && window.Jukebox && window.Jukebox.playlist ? list(window.Jukebox.playlist) : [];
    out.jukeboxfolder = keep ? [] : parse(out.jukeboxfolder, []);
    out.journalfolder = parse(out.journalfolder, []);
    if (keep) out.journalfolder = pruneTree(out.journalfolder, keep);
    out.turnorder = keep ? [] : parse(out.turnorder, []);
    // Things not filed in a folder still belong in the tree.
    const ids = (tree, acc = new Set()) => { for (const e of tree || []) { if (typeof e === 'string') acc.add(e); else ids(e.i, acc); } return acc; };
    const inJournal = ids(out.journalfolder);
    for (const x of [...out.handouts, ...out.characters]) if (!inJournal.has(x.id)) out.journalfolder.push(x.id);
    const inJukebox = ids(out.jukeboxfolder);
    for (const t of out.jukebox) if (!inJukebox.has(t.id)) out.jukeboxfolder.push(t.id);

    progress('Packing campaign data', 1, 1);
    const text = JSON.stringify(out);
    const size = 4 * 1024 * 1024;
    const n = Math.ceil(text.length / size);
    for (let i = 0; i < n; i++) send('chunk', { i, n, s: text.slice(i * size, (i + 1) * size) });
  }

  // One character's attributes and abilities as Roll20 holds them right now
  // (after its sheet has been opened, which is when Roll20 loads them).
  // Requests come in as r20x-sheetdata-get; the answer goes out as r20x-sheetdata.
  document.addEventListener('r20x-sheetdata-get', (e) => {
    let req = null;
    try {
      const d = JSON.parse(e.detail);
      req = d.req;
      const c = window.Campaign && window.Campaign.characters.get(d.id);
      send('sheetdata', { req, attributes: c ? list(c.attribs) : [], abilities: c ? list(c.abilities) : [] });
    } catch (err) { send('sheetdata', { req, attributes: [], abilities: [], error: String(err && err.message || err) }); }
  });

  // The character list for the exporter's "Selected characters" choice,
  // with each one's Journal folder path. Asked as r20x-list-get.
  document.addEventListener('r20x-list-get', () => {
    try {
      const C = window.Campaign;
      if (!C || !C.characters) throw new Error('The Roll20 campaign has not finished loading.');
      const where = new Map();
      const walk = (tree, path) => {
        for (const e of tree || []) {
          if (typeof e === 'string') where.set(e, path);
          else if (e && typeof e === 'object') walk(e.i, path ? path + ' / ' + (e.n || '') : (e.n || ''));
        }
      };
      walk(parse(C.get && C.get('journalfolder'), []), '');
      const chars = C.characters.models.map((c) => {
        const d = json(c);
        return { id: c.id, name: d.name || '(unnamed)', folder: where.get(c.id) || '', archived: !!d.archived, pc: split(d.controlledby).length > 0 };
      }).sort((a, b) => a.name.localeCompare(b.name));
      send('list', { characters: chars });
    } catch (e) { send('list', { characters: [], error: String((e && e.message) || e) }); }
  });

  document.addEventListener('r20x-collect', (e) => {
    let only = null;
    try { const d = e.detail ? JSON.parse(e.detail) : null; if (d && Array.isArray(d.only)) only = d.only.map(String); } catch { /* whole campaign */ }
    collect(only).catch((err) => send('error', { message: String((err && err.message) || err) }));
  });
})();
