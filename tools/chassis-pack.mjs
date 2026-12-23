#!/usr/bin/env node
// Open Jig Studio — makes a built-in chassis pack (.ojc) from STEP files, on the maintainer's machine:
//   node tools/chassis-pack.mjs chassis/packs/<id>.json
// Settings (paths relative to the settings file):
//   {"id": "xx-v1", "version": "YYYY-MM-DD", "name": {"zh-TW": …, "en": …, "ja": …}, "license": {…},
//    "reference": "<STEP of the chassis without its motor cover>",
//    "parts": [{"id", "file", "name": {…}, "color": "#rrggbb", "explode": [x, y, z], "plan": false for a cover}],
//    "axles": {"front": "<part id>", "rear": "<part id>", "tread": {"front": <mm>, "rear": <mm>}}}
// The reference gives the frame (origin, up, front) and the plan view; every part is meshed in that frame,
// so the parts keep their places. explode: the way a part moves in the exploded view, in steps of the
// slider, −3 to 3. tread: the distance between the centres of the left and right tyres (mm), as Tamiya
// gives it for the chassis. Writes <id>-<version>.ojc next to the settings and puts it in index.json there.
// Packs, settings and STEP files are never committed: the repo is public (js/chassis-pack.js).
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, addListener() {} }); // state.js reads media queries
const step = await import('../frontend/js/chassis-step.js');
const { readPack, writePack, PACK_FORMAT } = await import('../frontend/js/chassis-pack.js');
const { axlePair } = await import('../frontend/js/chassis-tires.js');

const fail = message => { console.error('chassis-pack: ' + message); process.exit(1); };
const settings = process.argv[2];
if (!settings) fail('usage: node tools/chassis-pack.mjs chassis/packs/<id>.json');
const dir = dirname(resolve(settings));
let config;
try { config = JSON.parse(await readFile(settings, 'utf8')); } catch (e) { fail(settings + ': ' + e.message); }
if (!/^[a-z0-9-]{1,40}$/.test(config.id || '')) fail('id: lower-case letters, digits and - only');
if (!/^\d{4}-\d{2}-\d{2}$/.test(config.version || '')) fail('version: YYYY-MM-DD');
if (!Array.isArray(config.parts) || !config.parts.length || config.parts.some(p => !p || typeof p.id !== 'string' || typeof p.file !== 'string'))
  fail('parts: at least one, each with an id and a file');
if (typeof config.reference !== 'string') fail('reference: the STEP file of the chassis body');

// The faces of a STEP file, read once; the reason when it cannot be read.
const read = new Map();
async function facesOf(file) {
  if (!read.has(file)) {
    let txt;
    try { txt = await readFile(resolve(dir, file), 'utf8'); } catch (e) { fail(file + ': ' + e.message); }
    try { read.set(file, step.readStepFaces(txt)); } catch (e) { fail(file + ': ' + (e.key || e.message)); }
  }
  return read.get(file);
}

let frame, info;
try { frame = step.stepFrame(await facesOf(config.reference)); info = step.frameData(frame); }
catch (e) { fail(config.reference + ': ' + (e.key || e.message)); }
const meshes = [];
for (const p of config.parts) {
  const faces = await facesOf(p.file);
  try { meshes.push(step.stepMesh(faces, frame)); } catch (e) { fail(p.file + ': ' + (e.key || e.message)); }
}

const axles = config.axles || {};
const manifest = {
  id: config.id, version: config.version, name: config.name || {}, license: config.license || {},
  data: info.data, depth: info.depth, holeZ: info.holeZ, slotZ: info.slotZ,
  axles: axles.front && axles.rear ? axlePair(info.data.wheelbase, info.axleZ, axles.front, axles.rear, axles.tread || null) : [],
  parts: config.parts.map(({ id, name, color, explode, plan }) => ({ id, name: name || {}, color, explode, plan: plan !== false }))
};
const bytes = await writePack(manifest, meshes);
let back;
try { back = await readPack(bytes); } catch (e) { fail('the app would refuse this pack (' + e.key + '); the warning above says why'); }

const file = `${config.id}-${config.version}.ojc`, indexFile = resolve(dir, 'index.json');
await writeFile(resolve(dir, file), bytes);
let index = { chassis: [] };
try { index = JSON.parse(await readFile(indexFile, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') fail('index.json: ' + e.message); } // a missing file is the first pack
const chassis = [...(index.chassis || []).filter(e => e.id !== config.id),
  { id: config.id, version: config.version, name: config.name || {}, file, bytes: bytes.length }].sort((a, b) => a.id.localeCompare(b.id));
await writeFile(indexFile, JSON.stringify({ format: PACK_FORMAT, chassis }, null, 2) + '\n');

const mm = v => (v / 100).toFixed(2);
for (const p of back.parts) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  p.mesh.xyz.forEach((v, i) => { const k = i % 3; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; });
  console.log(`${p.id.padEnd(10)}${String(p.mesh.tri.length / 3).padStart(8)} triangles   x ${mm(lo[0])}…${mm(hi[0])}   y ${mm(lo[1])}…${mm(hi[1])}   z ${mm(lo[2])}…${mm(hi[2])} mm${p.plan ? '' : '   (not in the plan view)'}`);
}
const d = back.data;
console.log(`plan view: ${d.holes.length} holes, ${d.slots.length} slots, wheelbase ${d.wheelbase ?? 'not found'} mm, axles ${back.axles.length ? 'at z ' + back.axles[0].z + ' mm' : 'none'}`);
console.log(`${file}: ${Math.round(bytes.length / 1024)} KB; index.json updated`);
