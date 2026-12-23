#!/usr/bin/env node
// Open Jig Studio — what to upload to offer built-in chassis on the site, on the maintainer's machine:
//   node tools/chassis-release.mjs <id> [<id> …] [--out <file>] [--json]
// List every chassis the site should offer from now on, not only a new one: the site's index.json is
// written again with just those (packs left in R2 but not listed are not offered). Each pack goes up under
// its file name plus 12 hex digits of its SHA-256, so a pack made again on the same day is a new file and
// the year-long cache of the old one does no harm. Writes the index (chassis/packs/release-index.json
// unless --out says otherwise) and prints the wrangler commands; it uploads nothing. Run them in order:
// the packs first, the index last. See docs/DEVELOPMENT.md.
// --json prints {bucket, index, uploads: [{key, file, type, cacheControl}]} instead, in the same order, for a
// program to carry out; it may name no chassis (an index that offers none).
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, addListener() {} }); // state.js reads media queries
const { readPack, PACK_FORMAT } = await import('../frontend/js/chassis-pack.js');

const BUCKET = 'open-jig-studio-data', PREFIX = 'chassis/';
const ROOT = fileURLToPath(new URL('../', import.meta.url)), PACKS = resolve(ROOT, 'chassis/packs');
const fail = message => { console.error('chassis-release: ' + message); process.exit(1); };
const json = process.argv.includes('--json');
const args = process.argv.slice(2).filter(a => a !== '--json'), at = args.indexOf('--out');
if (at >= 0 && !args[at + 1]) fail('--out needs a file');
const out = at >= 0 ? resolve(args[at + 1]) : resolve(PACKS, 'release-index.json');
const ids = args.filter((a, i) => at < 0 || (i !== at && i !== at + 1));
if (!ids.length && !json) fail('usage: node tools/chassis-release.mjs <id> [<id> …] [--out <file>] [--json]');
if (new Set(ids).size !== ids.length) fail('an id is listed twice');

let index;
try { index = JSON.parse(await readFile(resolve(PACKS, 'index.json'), 'utf8')); } catch (e) { fail('chassis/packs/index.json: ' + e.message); }
if (index.format !== PACK_FORMAT) fail('chassis/packs/index.json: format ' + index.format + ', the app reads ' + PACK_FORMAT);
const chassis = [], uploads = [];
const put = (key, file, type, cacheControl) => uploads.push({ key: PREFIX + key, file, type, cacheControl });
for (const id of ids) {
  const entry = (index.chassis || []).find(c => c.id === id);
  if (!entry) fail(id + ': not in chassis/packs/index.json (node tools/chassis-pack.mjs chassis/packs/' + id + '.json)');
  if (!/^[\w.-]+\.ojc$/.test(entry.file || '')) fail(id + ': file "' + entry.file + '" is not a pack name the app accepts');
  const file = resolve(PACKS, entry.file);
  let bytes;
  try { bytes = await readFile(file); } catch (e) { fail(entry.file + ': ' + e.message); }
  if (bytes.length !== entry.bytes) fail(entry.file + ': ' + bytes.length + ' bytes, index.json says ' + entry.bytes + '; pack it again');
  let back;
  try { back = await readPack(new Uint8Array(bytes)); } catch (e) { fail(entry.file + ': the app would refuse it (' + (e.key || e.message) + ')'); }
  if (back.pack.id !== entry.id || back.pack.version !== entry.version)
    fail(entry.file + ': holds ' + back.pack.id + ' ' + back.pack.version + ', index.json says ' + entry.id + ' ' + entry.version);
  const key = entry.file.replace(/\.ojc$/, '-' + createHash('sha256').update(bytes).digest('hex').slice(0, 12) + '.ojc');
  chassis.push({ ...entry, file: key });
  put(key, file, 'application/octet-stream', 'public, max-age=31536000, immutable');
}
chassis.sort((a, b) => a.id.localeCompare(b.id));
await writeFile(out, JSON.stringify({ format: PACK_FORMAT, chassis }, null, 2) + '\n');
put('index.json', out, 'application/json; charset=utf-8', 'public, max-age=300');
if (json) console.log(JSON.stringify({ bucket: BUCKET, index: out, uploads }));
else {
  const commands = uploads.map(u =>
    `npx wrangler r2 object put ${BUCKET}/${u.key} --file ${relative(ROOT, u.file)} --content-type "${u.type}" --cache-control "${u.cacheControl}" --remote`);
  console.log(`${relative(ROOT, out)}: ${chassis.map(c => c.id).join(', ')}\nUpload in this order (after npx wrangler login):\n` + commands.join('\n'));
}
