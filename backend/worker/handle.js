// What stands in front of the container: who may ask, how much and how often, and which container answers.
// The geometry and the checks of a request's fields are the container's (container/check.py).
const CONTAINERS = 3; // wrangler.jsonc max_instances
const MAX_CUT = 1024 * 1024, MAX_STEP = 20 * 1024 * 1024; // bytes, as container/check.py
const STATUS = { bad_request: 400, forbidden: 403, chassis_missing: 404, not_found: 404, too_large: 413, rate_limited: 429, busy: 503 };
const ID = /^[a-z0-9-]{1,40}$/, VERSION = /^\d{4}-\d{2}-\d{2}$/, SHA = /^[0-9a-f]{64}$/, STEP = /^\/v1\/step\/([0-9a-f]{64})$/;

class Refused extends Error {
  constructor(code, params = {}) { super(code); this.code = code; this.params = params; }
}
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

// The body, given up as soon as it is larger than it may be.
async function read(request, max) {
  const tooLarge = () => new Refused('too_large', { max });
  if (Number(request.headers.get('Content-Length')) > max) throw tooLarge();
  const pieces = []; let size = 0;
  if (request.body) for await (const piece of request.body) {
    size += piece.byteLength;
    if (size > max) throw tooLarge();
    pieces.push(piece);
  }
  const out = new Uint8Array(size); let at = 0;
  for (const piece of pieces) { out.set(piece, at); at += piece.byteLength; }
  return out;
}

async function limit(limiter, request) {
  const { success } = await limiter.limit({ key: request.headers.get('CF-Connecting-IP') || 'local' });
  if (!success) throw new Refused('rate_limited');
}

// Requests for one chassis go to one container: it has the model loaded.
function containerName(key) {
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return 'cad-' + h % CONTAINERS;
}

// Asks the container. Whatever is not an answer of its server (it could not start, it is restarting) is "busy".
async function ask(container, method, path, body) {
  let answer;
  try {
    answer = await container.fetch(new Request('http://cad' + path, { method, body, headers: { 'Content-Length': String(body.byteLength) } }));
    if ((answer.headers.get('Content-Type') || '').startsWith('application/json')) return { status: answer.status, value: await answer.json() };
  } catch (e) { console.log('container', e.name); }
  throw new Refused('busy');
}

async function cut(request, env, containerFor) {
  await limit(env.CUTS, request);
  const body = await read(request, MAX_CUT);
  let chassis;
  try { ({ chassis } = JSON.parse(new TextDecoder().decode(body))); } catch { throw new Refused('bad_request', { path: '' }); }
  const { id, version, sha256 } = chassis ?? {}, builtIn = ID.test(id) && VERSION.test(version);
  if (!builtIn && !SHA.test(sha256)) throw new Refused('bad_request', { path: 'chassis' });
  const key = builtIn ? id + '@' + version : sha256, container = containerFor(containerName(key));
  const got = await ask(container, 'POST', '/v1/cut', body);
  if (!builtIn || got.value?.error !== 'chassis_missing') return got;
  const file = await env.CHASSIS.get(`chassis/${id}-${version}.json`);
  if (!file) return got;
  const loaded = await ask(container, 'PUT', '/load/' + key, new Uint8Array(await file.arrayBuffer()));
  return loaded.status === 200 ? ask(container, 'POST', '/v1/cut', body) : loaded;
}

async function step(request, env, containerFor, sha) {
  await limit(env.UPLOADS, request);
  return ask(containerFor(containerName(sha)), 'PUT', '/v1/step/' + sha, await read(request, MAX_STEP));
}

async function answer(request, env, containerFor) {
  const { pathname } = new URL(request.url), sha = STEP.exec(pathname)?.[1];
  if (request.method === 'GET' && pathname === '/v1/health') return json({ ok: true });
  if (!allowed(request, env)) throw new Refused('forbidden');
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
  const got = request.method === 'POST' && pathname === '/v1/cut' ? await cut(request, env, containerFor)
    : request.method === 'PUT' && sha ? await step(request, env, containerFor, sha) : null;
  if (!got) throw new Refused('not_found');
  return json(got.value, got.status);
}

const allowed = (request, env) => env.ORIGINS.split(',').includes(request.headers.get('Origin'));

export async function handle(request, env, containerFor) {
  let out;
  try { out = await answer(request, env, containerFor); } catch (e) {
    if (!(e instanceof Refused)) console.log('worker', e.name);
    const { code, params } = e instanceof Refused ? e : new Refused('busy');
    out = json({ error: code, params }, STATUS[code]);
  }
  out.headers.set('Vary', 'Origin');
  if (allowed(request, env)) {
    out.headers.set('Access-Control-Allow-Origin', request.headers.get('Origin'));
    out.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT');
    out.headers.set('Access-Control-Allow-Headers', 'Content-Type');
    out.headers.set('Access-Control-Max-Age', '86400');
  }
  return out;
}
