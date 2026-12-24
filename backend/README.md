# CAD backend

Cuts a plate with the exact shape of the chassis. The web app in `frontend/` works without it. CadQuery (OpenCascade) reads the STEP model, [Manifold](https://github.com/elalish/manifold) cuts.

```
page ──> Worker (worker/)                    who may ask, how much, how often; picks the container
           └─> container (container/)        app.py HTTP · engine.py other process, time limits
                                             check.py request · chassis.py STEP and slice · cut.py cut lines · pocket.py pockets in layers
           └─> R2 open-jig-studio-cad        built-in chassis, private
```

## Run it on your machine

Python 3.12 and [uv](https://docs.astral.sh/uv/):

```bash
uv venv backend/.venv --python 3.12
uv pip install --python backend/.venv/bin/python -r backend/container/requirements.txt
backend/.venv/bin/python backend/container/app.py --local      # http://localhost:8787
```

`--local` answers only pages served from this machine. Built-in chassis come from `chassis/cad/`, which the maintainer makes with `node tools/chassis-cad.mjs <id>`; without that folder, imported STEP files still work.

The whole path with Worker, limits and bucket (needs Docker; the first start builds the image):

```bash
cd backend
npm install
echo 'ORIGINS=http://localhost:8000,http://127.0.0.1:8000' > .dev.vars
npx wrangler r2 object put open-jig-studio-cad/chassis/<id>-<version>.json --file ../chassis/cad/<id>-<version>.json --local
npx wrangler dev                                               # http://localhost:8787
```

## Tests

```bash
backend/.venv/bin/python -m unittest discover -s backend/tests -t backend/tests
npm --prefix backend test
```

All shapes in the tests are made up. No chassis data belongs in this repo.

## API

Coordinates are millimetres in the frame of the chassis as imported (not turned over): x right, y front, z up.

`POST /v1/cut`

```json
{
  "chassis": { "id": "me", "version": "2026-12-22" },
  "parts": ["body"],
  "chassisCuts": [{ "dir": "z", "tilt": 0, "at": -2, "keep": 1 }],
  "box": { "x0": -20, "y0": -53, "x1": 20, "y1": -30, "z0": -7, "z1": -3 },
  "plate": { "outline": [[0, 0], [9, 0], [9, 9]], "z0": -5.8, "z1": -4.3 },
  "mode": "through", "gap": 0.3, "minWidth": 2
}
```

- `chassis` of an imported file: `{ "sha256": "<of the file>", "frame": { "m": [9 numbers, row by row], "t": [3 numbers] } }`, its only part is `body`. `frame` is `frameMatrix()` of `frontend/js/chassis-step.js`.
- `chassisCuts` and `box` may be left out. The box limits the chassis, not the plate: outside it nothing is cut away, unless `"outside": "cut"` asks to keep only what lies inside the box (`"keep"` when left out).
- `path`, `"below"` or `"above"`, may be left out: where the plate comes from. Then it also keeps clear of what it passes on its way in, whatever the `z0` and `z1` of the box.
- `"mode": "pocket"` works out a printed jig that follows the chassis in steps and goes straight in. It needs `layer` (0.1, 0.2 or 0.5) and `path`; `plate.z0` and `z1` are the heights of the jig, at most 15 mm apart, and `gap` is at least 0.05. The bed is on the side it comes from, the other face rests on the chassis. A `box` needs `"outside": "cut"` and trims the jig only.

Answer: `{ "pieces": [{ "area", "pts", "voids" }], "dropped", "removed", "ms" }`. `pts` and `voids` are cut lines: along the plate's own edge they run 3 mm outside it. `removed` is the area (mm²) the chassis took; 0 means it does not touch the plate. `dropped` counts pieces under 5 mm².

The answer to a pocket: `{ "pieces": [{ "volume", "layers": [{ "z0", "z1", "loops" }] }], "dropped", "through", "ms" }`. Layers run from the bed to the chassis and only get smaller; `loops` are outlines (counter-clockwise) and holes (clockwise), on a 0.01 mm grid. `through` is the area (mm²) cut right through. At most 150 layers and 40,000 points.

`PUT /v1/step/<sha256>` stores a STEP file until the container sleeps or five newer chassis arrive. `GET /v1/health`.

Errors are `{ "error", "params" }`: `bad_request` 400, `forbidden` 403, `chassis_missing` 404, `not_found` 404, `too_large` 413, `step_unreadable` 422, `cut_failed` 422, `rate_limited` 429, `busy` 503, `timeout` 504.

Limits: STEP 20 MB, request 1 MB, outline 3000 points within ±300 mm, 30 s a cut, 60 s to load a chassis; for each address 20 cuts and 5 uploads a minute; 3 containers. The log holds codes, times and sizes, never file names, hashes or shapes.

Measured on a developer's machine with the container held to half a CPU and 4 GB, as `standard-1`: it answers after 0.8 s, the first cut with a real chassis takes 10 s (libraries 3-4 s, then the model), the next ones 0.5 s, memory peaks at 640 MB. The cold start on Cloudflare itself has not been measured.

## Deploy (maintainer)

This creates billed resources: Containers need the Workers Paid plan. Docker must be running; the image is built here and uploaded.

1. Once: `npx wrangler r2 bucket create open-jig-studio-cad`. Leave its public address off.
2. `node tools/chassis-cad.mjs <id> …` and run the commands it prints. A new version of a pack needs its file here before the pack goes online.
3. `cd backend && npm install && npx wrangler deploy`. The first time also makes `cad.openjigstudio.com`.
4. `curl https://cad.openjigstudio.com/v1/health`.
5. Set a usage notification in the Cloudflare dashboard.

`wrangler` warns that the `default` scheduling policy is deprecated. Its successor `durable_object` is in beta and `@cloudflare/containers` 0.3.7 cannot start containers with it. A policy cannot be changed later, but these containers keep nothing: moving means a new class name in `wrangler.jsonc` and `worker/index.js`.

Back to the version before: `npx wrangler rollback`. To switch it off: remove the route, or `npx wrangler delete`; the web app goes on without exact cuts.
