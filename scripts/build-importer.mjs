// Builds the Roll20 Campaign Import Foundry module: dist/importer/r20import/
// and a zip whose root holds module.json, ready for a GitHub release. Foundry
// installs and updates it from the manifest URL in module.json.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zip } from './build.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'importer', 'module');
export const importerModule = JSON.parse(readFileSync(join(src, 'module.json'), 'utf8'));
// The download link always names this version's release.
importerModule.download = 'https://github.com/newnetmp3/roll20embetterment/releases/download/r20import-v' + importerModule.version + '/r20import.zip';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mod = importerModule;
  const files = [['module.json', Buffer.from(JSON.stringify(mod, null, 2) + '\n')]];
  for (const f of readdirSync(join(src, 'scripts')).sort()) files.push(['scripts/' + f, readFileSync(join(src, 'scripts', f))]);
  files.push(['LICENSE', readFileSync(join(root, 'LICENSE'))], ['README.md', readFileSync(join(root, 'importer/README.md'))]);
  const out = join(root, 'dist', 'importer');
  rmSync(out, { recursive: true, force: true });
  for (const [name, data] of files) {
    mkdirSync(dirname(join(out, mod.id, name)), { recursive: true });
    writeFileSync(join(out, mod.id, name), data);
  }
  writeFileSync(join(out, mod.id + '.zip'), zip(files));
  writeFileSync(join(out, 'module.json'), files[0][1]);
  console.log('Built dist/importer/' + mod.id + '.zip (v' + mod.version + ')');
}
