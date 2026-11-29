// Unpacks a Roll20 export (Roll20embetterment Campaign Exporter zips, or an
// r20Exporter zip) inside Foundry: the GM picks the files in the importer
// window, and they're read in the browser and uploaded into
// Data/r20import/<campaign>/ with an index.json, the same layout r20prep.py
// makes. No server console needed.
//
// File access is passed in (put, mkdir), so this runs in tests too.

// ---- zip reading (stored and deflate, zip64) -------------------------------------
const u16 = (v, o) => v.getUint16(o, true);
const u32 = (v, o) => v.getUint32(o, true);
const u64 = (v, o) => u32(v, o) + u32(v, o + 4) * 2 ** 32;
const slice = async (file, a, b) => new DataView(await file.slice(a, b).arrayBuffer());

// Every entry of one zip file (a File or Blob): { name, method, csize, size, at, file }.
export async function readZip(file) {
  const tailLen = Math.min(file.size, 65557);
  const tail = await slice(file, file.size - tailLen, file.size);
  let eocd = -1;
  for (let i = tailLen - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error((file.name || 'file') + ' is not a zip file');
  let count = u16(tail, eocd + 10);
  let cdSize = u32(tail, eocd + 12);
  let cdAt = u32(tail, eocd + 16);
  if (count === 0xffff || cdSize === 0xffffffff || cdAt === 0xffffffff) {
    // zip64: the locator sits just before the end record.
    const locAt = file.size - tailLen + eocd - 20;
    const loc = await slice(file, locAt, locAt + 20);
    if (u32(loc, 0) === 0x07064b50) {
      const recAt = u64(loc, 8);
      const rec = await slice(file, recAt, recAt + 56);
      count = u64(rec, 32); cdSize = u64(rec, 40); cdAt = u64(rec, 48);
    }
  }
  const cd = await slice(file, cdAt, cdAt + cdSize);
  const utf8 = new TextDecoder();
  const latin = new TextDecoder('latin1');
  const out = [];
  for (let p = 0, n = 0; n < count && p + 46 <= cd.byteLength; n++) {
    if (u32(cd, p) !== 0x02014b50) break;
    const flags = u16(cd, p + 8);
    const method = u16(cd, p + 10);
    let csize = u32(cd, p + 20);
    let size = u32(cd, p + 24);
    const nameLen = u16(cd, p + 28);
    const extraLen = u16(cd, p + 30);
    const commentLen = u16(cd, p + 32);
    let local = u32(cd, p + 42);
    const nameBytes = new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen);
    const name = ((flags & 0x800) ? utf8 : latin).decode(nameBytes);
    // zip64 sizes and offset, in that order, only for fields that overflowed.
    for (let e = p + 46 + nameLen, end = e + extraLen; e + 4 <= end;) {
      const id = u16(cd, e);
      const len = u16(cd, e + 2);
      if (id === 1) {
        let q = e + 4;
        if (size === 0xffffffff) { size = u64(cd, q); q += 8; }
        if (csize === 0xffffffff) { csize = u64(cd, q); q += 8; }
        if (local === 0xffffffff) { local = u64(cd, q); }
      }
      e += 4 + len;
    }
    out.push({ name, method, csize, size, local, file });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

// The bytes of one entry.
export async function entryBytes(e) {
  const h = await slice(e.file, e.local, e.local + 30);
  if (u32(h, 0) !== 0x04034b50) throw new Error('damaged zip entry: ' + e.name);
  const at = e.local + 30 + u16(h, 26) + u16(h, 28);
  const raw = e.file.slice(at, at + e.csize);
  if (e.method === 0) return new Uint8Array(await raw.arrayBuffer());
  if (e.method === 8) return new Uint8Array(await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  throw new Error(`${e.name}: unsupported zip compression (method ${e.method})`);
}

// ---- helpers shared with r20prep.py --------------------------------------------------
export function sniff(b) {
  const s = (i, str) => [...str].every((ch, j) => b[i + j] === ch.charCodeAt(0));
  if (b[0] === 0x89 && s(1, 'PNG')) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (s(0, 'GIF8')) return 'gif';
  if (s(0, 'RIFF') && s(8, 'WEBP')) return 'webp';
  if (s(4, 'ftyp')) return 'mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
  if (s(0, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'mp3';
  if (s(0, 'OggS')) return 'ogg';
  if (s(0, 'RIFF') && s(8, 'WAVE')) return 'wav';
  if (s(0, 'fLaC')) return 'flac';
  const head = new TextDecoder().decode(b.slice(0, 256)).toLowerCase();
  if (head.includes('<svg')) return 'svg';
  return null;
}
export const slugify = (name) => String(name || '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'campaign';
// Only files Foundry accepts as uploads, and that the importer uses.
const MEDIA = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'mp4', 'webm', 'm4v', 'mp3', 'ogg', 'oga', 'wav', 'flac', 'm4a', 'opus', 'aac']);
const FIXABLE = new Set(['', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.mp3', '.ogg']);
// Path segments Foundry's file storage takes without surprises.
const safeSeg = (s) => s.normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[_.]+|_+$/g, '') || '_';

// ---- the unpack -------------------------------------------------------------------------
// sources: the picked File objects (zip parts, and any "<track>.audio" files
// the exporter saved beside them). put(path, bytes) writes a file under Data;
// mkdir(path) makes a folder (it may already exist).
export async function unpackExport(sources, { put, mkdir, say = () => {}, progress = () => {}, base = 'r20import', name } = {}) {
  const zips = sources.filter((f) => /\.zip$/i.test(f.name));
  if (!zips.length) throw new Error('Choose the export\'s .zip file (every part, for a multi-part export).');
  const loose = new Map(sources.filter((f) => !/\.zip$/i.test(f.name)).map((f) => [f.name, f]));
  const owner = new Map(); // name in the export -> entry (first part wins)
  for (const z of zips) for (const e of await readZip(z)) if (!owner.has(e.name)) owner.set(e.name, e);
  if (!owner.has('campaign.json')) {
    throw new Error('No campaign.json in ' + zips.map((z) => z.name).join(', ') + '. It is in the last part of a multi-part export: choose every part together.');
  }
  const text = async (n) => new TextDecoder().decode(await entryBytes(owner.get(n)));
  say('Reading campaign.json…');
  const campaignText = await text('campaign.json');
  const campaign = JSON.parse(campaignText);
  const r20e = campaign.r20e || {};
  const title = campaign.campaign_title || campaign.name || zips[0].name.replace(/( - Foundry export)? part \d+.*$|\.zip$/i, '');
  const slug = slugify(name || title.replace(/\s*copy$/i, ''));
  const root = base + '/' + slug;

  // Journal: only handout folders (characters are already under characters/).
  const names = [...owner.keys()];
  const handoutDirs = names.filter((n) => n.startsWith('journal/') && n.endsWith('/handout.json')).map((n) => n.slice(0, n.lastIndexOf('/') + 1));
  const wanted = (n) => !n.endsWith('/') && !/\.json$/i.test(n) && (!n.startsWith('journal/') || handoutDirs.some((d) => n.startsWith(d)));
  const media = names.filter(wanted);

  const made = new Set();
  const ensureDir = async (dir) => {
    const parts = dir.split('/');
    for (let i = 1; i <= parts.length; i++) {
      const d = parts.slice(0, i).join('/');
      if (made.has(d)) continue;
      made.add(d);
      await mkdir(d);
    }
  };
  await ensureDir(root);

  const files = {}; // name in the export -> path inside the campaign folder
  const taken = new Set();
  const safePath = (rel) => {
    const segs = rel.split('/').map(safeSeg);
    let p = segs.join('/');
    for (let k = 2; taken.has(p.toLowerCase()); k++) {
      const last = segs[segs.length - 1].replace(/(\.[^.]*)?$/, `~${k}$1`);
      p = [...segs.slice(0, -1), last].join('/');
    }
    taken.add(p.toLowerCase());
    return p;
  };
  let done = 0;
  let skipped = 0;
  const total = media.length;
  say(`Unpacking ${total} files into Data/${root}…`);
  const queue = [...media];
  const store = async (rel, bytes, fallbackExt) => {
    const ext = sniff(bytes.subarray(0, 300)) || fallbackExt;
    const dot = rel.lastIndexOf('.');
    const cur = dot > rel.lastIndexOf('/') ? rel.slice(dot).toLowerCase() : '';
    let out = rel;
    if (ext && cur.slice(1) !== ext && FIXABLE.has(cur)) out = (cur ? rel.slice(0, dot) : rel) + '.' + ext;
    const outExt = out.slice(out.lastIndexOf('.') + 1).toLowerCase();
    if (!MEDIA.has(outExt)) return null;
    const path = safePath(out);
    const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    await ensureDir(root + (dir ? '/' + dir : ''));
    await put(root + '/' + path, bytes);
    return path;
  };
  const worker = async () => {
    for (let n = queue.shift(); n !== undefined; n = queue.shift()) {
      try {
        const path = await store(n, await entryBytes(owner.get(n)));
        if (path) files[n] = path; else skipped++;
      } catch (e) { skipped++; say(`  ! ${n}: ${(e && e.message) || e}`); }
      done++;
      if (done % 25 === 0 || done === total) { progress(done / Math.max(total, 1)); say(`  ${done}/${total}`, true); }
    }
  };
  // ensureDir is shared: make each folder before the uploads race for it.
  for (const n of media) {
    const i = n.lastIndexOf('/');
    if (i > 0) await ensureDir(root + '/' + n.slice(0, i).split('/').map(safeSeg).join('/'));
  }
  await Promise.all(Array.from({ length: 4 }, worker));

  // ---- index.json: Roll20 id -> folder ----------------------------------------------
  const index = {
    format: 'r20prep-1', title, root, characters: {}, handouts: {}, pages: {}, tracks: {}, files,
    assets: { ...(r20e.assets || {}) },
    players: (campaign.players || []).map((p) => ({ id: p.id, name: p.displayname || p.d20userid || p.id })),
    counts: Object.fromEntries(['characters', 'handouts', 'pages', 'tables', 'macros', 'jukebox', 'players'].map((k) => [k, (campaign[k] || []).length])),
  };
  const kinds = [['characters/', '/character.json', 'characters'], ['journal/', '/handout.json', 'handouts'], ['pages/', '/page.json', 'pages']];
  for (const n of names) {
    const k = kinds.find(([a, b]) => n.startsWith(a) && n.endsWith(b));
    if (!k) continue;
    try { index[k[2]][JSON.parse(await text(n)).id] = n.slice(0, n.lastIndexOf('/')); } catch (e) { say(`  skipped ${n}: ${(e && e.message) || e}`); }
  }
  // r20Exporter's jukebox folders: rebuild its names to find each track.
  const tracks = new Map((campaign.jukebox || []).map((t) => [t.id, t]));
  const walk = (entries, prefix) => {
    const list = (entries || []).filter((e) => typeof e !== 'string' || tracks.has(e));
    list.forEach((e, i) => {
      const label = `${String(i).padStart(3, '0')} - ${typeof e === 'string' ? (tracks.get(e).title || '') : (e.n || '')}`;
      if (typeof e === 'string') {
        const rel = `${prefix}/${label.endsWith('.mp3') ? label : label + '.mp3'}`;
        if (files[rel]) index.tracks[e] = rel;
      } else walk(e.i, `${prefix}/${label}`);
    });
  };
  walk(campaign.jukeboxfolder, 'jukebox');
  Object.assign(index.tracks, r20e.tracks || {});
  // Uploaded jukebox audio the exporter saved beside the zips.
  const audio = Object.entries(r20e.audioFiles || {});
  let gotAudio = 0;
  for (const [id, fn] of audio) {
    const f = loose.get(fn);
    if (!f) continue;
    const path = await store('audio/' + fn.replace(/\.[^.]*$/, ''), new Uint8Array(await f.arrayBuffer()), 'ogg');
    if (path) { files['audio/' + fn] = path; index.tracks[id] = 'audio/' + fn; gotAudio++; }
  }
  if (audio.length) say(`Uploaded jukebox audio: ${gotAudio} of ${audio.length}` + (gotAudio < audio.length ? ` (also choose the files in the "${r20e.audioFolder || 'audio'}" folder to add the rest)` : '') + '.');

  await put(root + '/campaign.json', new TextEncoder().encode(campaignText));
  // index.json last: the importer only lists a campaign once it's complete.
  await put(root + '/index.json', new TextEncoder().encode(JSON.stringify(index)));
  const c = index.counts;
  say(`Unpacked ${Object.keys(files).length} files${skipped ? ` (${skipped} skipped)` : ''}: ${c.characters} characters, ${c.handouts} handouts, ${c.pages} pages, ${Object.keys(index.tracks).length} audio tracks.`);
  const missing = (r20e.failed || []).length;
  if (missing) say(`${missing} images couldn't be downloaded by the exporter; they'll show as blank.`);
  return { slug, index };
}
