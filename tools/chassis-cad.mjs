#!/usr/bin/env node
// Open Jig Studio — a built-in chassis for the CAD backend, on the maintainer's machine:
//   node tools/chassis-cad.mjs <id> [<id> …]
// Takes the STEP files and the frame of chassis/packs/<id>.json, the settings the pack was made from, and
// writes chassis/cad/<id>-<version>.json: {id, version, frame: {m, t}, parts: [{id, step}]}. The backend started
// with --local reads it there; the site's backend needs it in the private bucket. Prints that command and
// uploads nothing. The file holds the STEP models as they are: never commit it, and never put it in the
// public bucket of the packs. See backend/README.md.
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, addListener() {} }); // state.js reads media queries
const step = await import('../frontend/js/chassis-step.js');

const BUCKET = 'open-jig-studio-cad', MAX = 40 * 1024 * 1024; // backend/container/app.py MAX_LOAD
const ROOT = fileURLToPath(new URL('../', import.meta.url)), PACKS = resolve(ROOT, 'chassis/packs'), OUT = resolve(ROOT, 'chassis/cad');
const fail = message => { console.error('chassis-cad: ' + message); process.exit(1); };
const json = async file => { try { return JSON.parse(await readFile(file, 'utf8')); } catch (e) { return fail(relative(ROOT, file) + ': ' + e.message); } };
const ids = process.argv.slice(2);
if (!ids.length) fail('usage: node tools/chassis-cad.mjs <id> [<id> …]');
const packed = (await json(resolve(PACKS, 'index.json'))).chassis || [], commands = [];
await mkdir(OUT, { recursive: true });
for (const id of ids) {
  if (!/^[a-z0-9-]{1,40}$/.test(id)) fail(id + ': not an id');
  const settings = resolve(PACKS, id + '.json'), config = await json(settings), entry = packed.find(c => c.id === id);
  if (!entry || entry.version !== config.version)
    fail(`${id}: the pack is ${entry ? entry.version : 'missing'}, its settings say ${config.version}; pack it first (node tools/chassis-pack.mjs chassis/packs/${id}.json)`);
  const text = async file => { try { return await readFile(resolve(dirname(settings), file), 'utf8'); } catch (e) { return fail(file + ': ' + e.message); } };
  let frame;
  try { frame = step.frameMatrix(step.stepFrame(step.readStepFaces(await text(config.reference)))); } catch (e) { fail(config.reference + ': ' + (e.key || e.message)); }
  const parts = [];
  for (const p of config.parts) parts.push({ id: p.id, step: await text(p.file) });
  const file = resolve(OUT, `${id}-${config.version}.json`);
  await writeFile(file, JSON.stringify({ id, version: config.version, frame, parts }));
  const { size } = await stat(file);
  if (size > MAX) fail(`${relative(ROOT, file)}: ${size} bytes, the backend takes ${MAX}`);
  console.log(`${relative(ROOT, file)}: ${parts.map(p => p.id).join(', ')}, ${(size / 1048576).toFixed(1)} MB`);
  commands.push(`npx wrangler r2 object put ${BUCKET}/chassis/${id}-${config.version}.json --file ${relative(ROOT, file)} --content-type application/json --remote`);
}
console.log('\nTo offer the exact cut on the site (the private bucket):\n' + commands.join('\n'));
