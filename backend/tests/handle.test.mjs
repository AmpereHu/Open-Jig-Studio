// The Worker's part of the CAD backend, with a pretended container, bucket and rate limits.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handle } from '../worker/handle.js';

const SITE = 'https://openjigstudio.com', SHA = 'a'.repeat(64);
const builtIn = { chassis: { id: 'me', version: '2026-12-22' } }, imported = { chassis: { sha256: SHA } };
const reply = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const missing = () => reply({ error: 'chassis_missing', params: {} }, 404);

// answers: what the container says, one after the other
function world({ answers = [], files = {}, success = true } = {}) {
  const seen = { asked: [], names: [], keys: [], files: [] };
  const limiter = name => ({ limit: async ({ key }) => { seen.keys.push(name + ' ' + key); return { success }; } });
  const env = { ORIGINS: SITE + ',https://www.openjigstudio.com', CUTS: limiter('cuts'), UPLOADS: limiter('uploads'),
    CHASSIS: { get: async name => { seen.files.push(name); return name in files ? new Response(files[name]) : null; } } };
  const containerFor = name => ({ fetch: async r => {
    seen.names.push(name);
    seen.asked.push([r.method, new URL(r.url).pathname, (await r.arrayBuffer()).byteLength]);
    const next = answers.shift() ?? reply({ pieces: [] });
    if (next instanceof Error) throw next;
    return next;
  } });
  const ask = async (method, path, body, headers = { Origin: SITE }) => {
    const r = await handle(new Request('https://cad.openjigstudio.com' + path, { method, body: body && typeof body === 'object' && !(body instanceof Uint8Array) ? JSON.stringify(body) : body, headers: { 'CF-Connecting-IP': '192.0.2.1', ...headers } }), env, containerFor);
    const text = await r.text();
    return { status: r.status, value: text ? JSON.parse(text) : null, cors: r.headers.get('Access-Control-Allow-Origin') };
  };
  return { ask, seen };
}

test('origins', async () => {
  const { ask, seen } = world();
  for (const o of [SITE, 'https://www.openjigstudio.com']) assert.deepEqual(await ask('POST', '/v1/cut', builtIn, { Origin: o }), { status: 200, value: { pieces: [] }, cors: o });
  seen.asked.length = 0;
  for (const headers of [{}, { Origin: 'https://example.com' }, { Origin: 'null' }, { Origin: SITE + '.example.com' }])
    assert.deepEqual(await ask('POST', '/v1/cut', builtIn, headers), { status: 403, value: { error: 'forbidden', params: {} }, cors: null });
  assert.deepEqual(await ask('OPTIONS', '/v1/cut'), { status: 204, value: null, cors: SITE });
  assert.equal((await ask('POST', '/v1/cut', '{')).cors, SITE); // refusals can be read by the page too
  assert.equal(seen.asked.length, 0);
});

test('health does not wake a container', async () => {
  const { ask, seen } = world();
  assert.equal((await ask('GET', '/v1/health', undefined, {})).status, 200);
  assert.equal(seen.asked.length, 0);
});

test('sizes', async () => {
  const { ask, seen } = world();
  assert.deepEqual((await ask('POST', '/v1/cut', new Uint8Array(1024 * 1024 + 1))).value, { error: 'too_large', params: { max: 1048576 } });
  assert.equal((await ask('PUT', '/v1/step/' + SHA, new Uint8Array(20 * 1024 * 1024 + 1))).status, 413);
  assert.equal(seen.asked.length, 0);
  assert.equal((await ask('PUT', '/v1/step/' + SHA, new Uint8Array(20 * 1024 * 1024))).status, 200);
  assert.deepEqual(seen.asked, [['PUT', '/v1/step/' + SHA, 20 * 1024 * 1024]]);
});

test('rate limits', async () => {
  const { ask, seen } = world({ success: false });
  assert.deepEqual((await ask('POST', '/v1/cut', builtIn)).value, { error: 'rate_limited', params: {} });
  assert.equal((await ask('PUT', '/v1/step/' + SHA, 'x')).status, 429);
  assert.deepEqual(seen.keys, ['cuts 192.0.2.1', 'uploads 192.0.2.1']);
  assert.equal(seen.asked.length, 0);
});

test('one chassis, one container', async () => {
  const { ask, seen } = world();
  await ask('POST', '/v1/cut', imported); await ask('PUT', '/v1/step/' + SHA, 'x'); await ask('POST', '/v1/cut', imported);
  assert.equal(new Set(seen.names).size, 1);
  for (let i = 0; i < 60; i++) await ask('POST', '/v1/cut', { chassis: { sha256: i.toString(16).padStart(64, '0') } });
  assert.deepEqual([...new Set(seen.names)].sort(), ['cad-0', 'cad-1', 'cad-2']);
});

test('a built-in chassis is brought to the container', async () => {
  const { ask, seen } = world({ answers: [missing(), reply({ ok: true }), reply({ pieces: [1] })], files: { 'chassis/me-2026-12-22.json': 'the model' } });
  assert.deepEqual((await ask('POST', '/v1/cut', builtIn)).value, { pieces: [1] });
  assert.deepEqual(seen.asked.map(a => a.slice(0, 2)), [['POST', '/v1/cut'], ['PUT', '/load/me@2026-12-22'], ['POST', '/v1/cut']]);
  assert.equal(seen.asked[1][2], 9);
  const again = world({ answers: [missing(), reply({ ok: true }), missing()], files: { 'chassis/me-2026-12-22.json': 'x' } });
  assert.equal((await again.ask('POST', '/v1/cut', builtIn)).status, 404); // tried once more only
  assert.equal(again.seen.asked.length, 3);
  const none = world({ answers: [missing()] });
  assert.equal((await none.ask('POST', '/v1/cut', builtIn)).value.error, 'chassis_missing');
});

test('an imported chassis is the page\'s to send', async () => {
  const { ask, seen } = world({ answers: [missing()] });
  assert.equal((await ask('POST', '/v1/cut', imported)).status, 404);
  assert.equal(seen.files.length, 0);
});

test('refusals of the container are passed on', async () => {
  const { ask } = world({ answers: [reply({ error: 'cut_failed', params: { why: 'gap' } }, 422)] });
  assert.deepEqual(await ask('POST', '/v1/cut', builtIn), { status: 422, value: { error: 'cut_failed', params: { why: 'gap' } }, cors: SITE });
});

test('a container that does not answer is busy', async () => {
  for (const a of [new Response('no instance', { status: 503 }), new Response('often', { status: 429 }), new Response('x', { status: 500 }), new Error('lost')])
    assert.deepEqual(await world({ answers: [a] }).ask('POST', '/v1/cut', builtIn), { status: 503, value: { error: 'busy', params: {} }, cors: SITE });
});

test('nothing else reaches the container', async () => {
  const { ask, seen } = world();
  for (const [m, p] of [['PUT', '/load/me@2026-12-22'], ['GET', '/health'], ['GET', '/v1/cut'], ['PUT', '/v1/step/x'], ['POST', '/'], ['POST', '/v1/cut/']])
    assert.equal((await ask(m, p, m === 'GET' ? undefined : 'x')).status, 404, p);
  for (const chassis of [undefined, null, {}, { id: '../me', version: '2026-12-22' }, { id: 'me', version: '1' }, { sha256: 'A'.repeat(64) }])
    assert.equal((await ask('POST', '/v1/cut', { chassis })).status, 400);
  assert.equal(seen.asked.length, 0);
});
