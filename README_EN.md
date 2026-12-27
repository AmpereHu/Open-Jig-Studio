# Open Jig Studio

[繁體中文](README.md) | English | [日本語](README_JA.md)

<p align="center"><img src="frontend/assets/icon.svg" width="128" alt="Open Jig Studio icon"></p>

A carbon-fiber jig design tool.

The jig does not exist yet: define the cut boundary with guide lines on a carbon-fiber plate in the software, add spring slots, export the finished part as STL, and 3D-print it into your own jig.

## Screenshots

![Editor: a guide line on a carbon-fibre plate (pink = area to remove) with a symmetric pair of trapezoid spring slots](docs/images/editor-en.jpg)

![3D view: the jig after cutting along the guide line and merging the spring slots, with its walls and nut traps; the item list on the left, the tools below](docs/images/view3d-en.jpg)

## Features

- Library of 28 carbon-fiber plates (outlines, holes, slots); thickness selectable 1.5 / 2 / 3 mm; X, Y, Z and rotation of a plate or assembly are set with a slider, the − / ＋ buttons or a typed value
- Guide-line jig design: straight lines, polylines (with optional rounded corners), Bezier curves, arcs, a pen for drawing curves point by point, centre-symmetric mirroring, hole datums, 0.1 mm fine adjustment; a polyline or curve can remove just the area it encloses, and a cut that leaves several pieces makes each one its own jig; “+ Chassis outline” turns the chassis outline into an outline loop (with an adjustable inset) to cut along in one click (from the full height, or from the section at the top or bottom face of the chassis holes under the plate, with an editable, previewed height; the top and bottom faces need a chassis with a 3D model, i.e. a STEP file or a built-in chassis), and hand-drawn guide lines snap to chassis holes and the outline
- Spring slots: rectangle, trapezoid, rounded slot, with symmetric twin slots
- Drill holes: custom diameter, X/Y arrays, left/right symmetry, placed by dragging or by coordinates and adjustable until applied; holes overlapping existing ones merge into one opening, and existing holes/slots can be deleted with a click; a “Chassis holes” list shows the round chassis holes the plate has no hole for, ticked ones become drill holes, and dragged drill holes snap to chassis holes
- Assemblies: group several plates and move, turn (by any angle), mirror, turn over or duplicate them as one; move a level or a single plate up or down the stack and every Z height is set for you; layers are shown as a tree, and a cut that leaves several pieces groups them automatically
- Plate colours: give a plate or a whole assembly one of 8 colours, shown in 2D and 3D, to tell the pieces of a cut apart (STL is unaffected)
- Copy machining to other plates: pick cut lines, holes and openings in the layer list or on the canvas, point at another plate to preview, click to apply; items keep their spot by default, so stacked plates line up even when turned or flipped, and what does not fit is skipped with the reason; a copied cut can keep the other side instead, before or after it is applied
- Roller test-fit: place Ø8/9/12/13/17/19 rollers on screw holes, with warnings when they exceed the 105×165 regulation frame or run into plates, screws, springs, other rollers or the chassis (test only; excluded from cutting and STL)
- Ruler measurement: three-point length and angle measurement (snaps to hole centres / plate corners / plate centre), multiple measurements
- Chassis reference: pick a built-in chassis (official site) or import a STEP model of a chassis to lay its outline, tyres and hole positions over the canvas; plate holes and the ruler snap to the chassis holes. The data stays in the browser (except for an “Exact cut” or a pocket jig, see the disclaimer) and is never written to project files or STL; “Line up with the chassis” finds where a plate sits from its holes (or from two holes picked on each) and moves its whole assembly with it; a chassis with a 3D model is drawn in 2D with height bands and the lines where its height jumps (can be turned off)
- Three.js 3D preview (real plate thickness extruded, holes and slots cut out); pick plates, assemblies and a STEP chassis there to move and turn them, set their height with a slider, put a plate onto the top or under the bottom face of the chassis, and cut it along the chassis outline; a Blender-style axis gizmo in the corner switches between six square views (front, back, left, right, top, bottom) without perspective, and turns the view when dragged; a “Cut plates / Jigs” switch shows the carbon plates as cut or the jigs as printed, holding structure included
- CAD-style 3D view: a list of the chassis parts, tyres, screw holes and cutting planes, the assemblies and plates, and the cuts, openings and holes of each; pick, show or hide them there, in step with the scene. The tools below are Select, Move, Plane cut, Subtract, Outline and Measure; plates are dragged with Move only. Works on a phone too
- Avoid chassis (the Subtract tool of the 3D view): frame a recess of the chassis and cut a plate to a shape that clears its ribs and bosses and fits inside (gap and least width adjustable); plan new screw holes in the chassis and export a template jig that both guides the cutting of the carbon plate and the drilling of the chassis; “Exact cut” has a server work out the same shape from the STEP solids (optional, online). Tick the parts to keep clear of and press Apply once; the cut can be opened from the item list later to change its gap, area or parts and apply it again. Holes and cuts made since are redone, what no longer fits is listed, and the subtraction can be removed. When the chassis would block the plate on its way in, that is marked; “Keep the way in clear” gives a shape that goes straight in
- Pocket jigs (“Make a pocket jig” under Subtract → Cut, online): a printed part with pockets that follow the chassis instead of being cut through. It goes straight onto the chassis, locates itself and guides the drill. See how much volume is kept and how much is cut through before adding it; thickness, gap, layer height and parts can be changed and calculated again. Once it has been moved or the chassis has changed it is marked “Outdated” and can be exported again after an update or once it is put back. Its outline cannot be cut any more, holes can be added and deleted. Print it on its flat back, without support. Older versions open a pocket jig in a project file as an ordinary jig; do not export it from them
- Measuring in 3D: tap a round hole for its diameter, or two points for their distance and the X, Y and Z differences; two holes give their centre distance. Points snap to hole centres, corners and edges; readings are temporary and not saved
- Spring motion: choose the plate that moves (turning, sliding or tilting up and down), its travel, springs and grease, then drag it in the 3D view and let go to see it spring back; the pivot and the springs can be set in 2D or 3D. Springs are picked, dragged, copied and deleted like plates and are listed with the layers, and can be placed before there is a motion. Tilting is for brake or roller mounts that give way: tap where the axis is and use springs that stand; the cornering simulation takes it into account. The values of the 6 built-in springs and 2 greases are mostly estimates and can be changed or added to; collisions are not detected, and cuts and STL files are not affected
- Cornering simulation: plays in 3D how the whole car takes a track with the chassis, rollers, spring motions and tyres of the design (from behind, from the side, the whole track, or as a plan), including roll, pitch, jumps, landings and leaving the lane, and lists the force on each roller, how far the springs are pressed, the greatest height off the floor, and for every corner the angle of the nose and the speed after it. The track is laid out in the track editor and saved as a file of its own, `.track.json`, not in the project. You enter the weight on each axle, the height of the centre of mass and the speed; tyre and roller materials come from lists, or enter your own measurements (with a converter); motor force, tyre bounce and the forward tilt of each roller can be set too. If something is missing it says what and does not run. The coefficients of the lists and the sizes of the starting tracks are estimates and the results are ranges over 27 cases: use them to compare setups, not as a promise that the car stays on the track.
- Brakes: put a sponge under a plate, in 2D or 3D, and set its kind, size, place and spacer, and three kinds of work on it: an angle cut, grooves and heat pressing. It shows the ground clearance and the sections of the track that it touches, and suggests a cut angle for the track. Brakes are part of the cornering simulation: for each it lists where and how far it drags, the speed it takes and which part of the sponge does the work, next to the same car without brakes; a result can also be kept to compare with the next one. The friction comes from one player's measurements; stiffness and the effect of grooves are estimates, and all of it can be replaced by your own values
- Suspension chassis and weights: in the cornering simulation the chassis can be one with sprung ends (cut across the middle, its front and rear sections sliding up and down on their own). Set the travel of each (0–6 mm), the kind of spring, how many, how much of their length is used, preload and grease; the run is compared with the same car locked, including how high it bounces after landing. Weights are dragged on a drawing of the car from above, which shows the axle loads and the center of mass. A section that has not been weighed uses an estimate, marked as such.
- Sawing a chassis apart and putting it together: in 3D, cut the chassis and keep both sides (straight, at an angle, leaning, level, or a V of two cuts), choose the section each piece goes to or discard it, fit the sliding shafts and springs, and try sliding a section up to find where it first meets the middle or a plate on it. The cornering simulation divides the car by these pieces. The width of the saw is not counted, and meeting the middle is only a warning: it does not shorten the travel
- Track editor: lays out a track in 3D. Tap a piece and it goes behind the selected section, lined up by itself: straights (whole, ½, ¼), 45° corners, slopes up and down, half turns on a slope, chicanes, lane changes and waves, each with its own length, angle, radius, rise, bank angle and colour. It shows the length, the space the track takes, the heights, the clearance at crossings, the pieces needed and whether the end meets the start, and can lead the track back to the start for you. It has its own undo and redo and works from the keyboard too. Shown with 1, 3 or 5 lanes, up to 120 sections or 60 m, from a template or an empty track, saved as `.track.json` and ready for the cornering simulation. Except for the lane width, wall height, slope rise and approach angle published by Tamiya, the sizes of the pieces are estimates; the simulation treats a lane change as a straight.
- Spring tongues: pick a spring and the plate edges at both ends grow tongues into it, so it cannot fall out; width and length can be set, and with two layers of plates both get them
- Screws: tap a hole in the 3D view to put a screw through every plate with a hole there, either fixed or as a pivot, with its head on top or below. Its length is the shortest TAMIYA sells (2 mm screws, 5–40 mm) that goes through the plates and the nut, or the one you choose, and the number needed of each length is listed; screws can be hidden under Show. Plates joined this way move together, such as a slider that carries the arms on both sides; drag any of them and every motion gives way according to its springs. Screws are only for trying the movement and do not affect cuts or STL
- Groups: join objects and single plates so that one click picks them all, to move, turn, mirror, turn over or copy as one; double-click for one assembly, again for a single plate. A copy takes screws, springs, rollers and motions along
- Rollers in the 3D view: on top of the plate or below it, on a spacer if needed; they follow the plate while a motion is tried and can be hidden
- Roller height: a roller avoids what is in its way when it is put down; if something gets in the way later, the app tells how far to raise or lower it. Set the height in 3D with a slider or by dragging. With motions, both ends of the travel are checked
- Inspection box: a 105×165×50 mm box in the 3D view, red on the sides that something sticks out of; the size check includes the height, from the bottom of the tyres, or from the lowest part without a chassis
- Plane cuts of a STEP chassis: level, front / rear or left / right, at an angle if needed; the 2D outline and holes follow, the imported model is kept
- Export binary STL (mm): tick assemblies or plates in the export dialog; one part saves as an STL, several as a ZIP, at the plate’s own thickness or a set 2–5 mm; jigs can get a holding structure: walls along the plate’s own edges (none on cut edges) and M2 nut traps in the bottom, and drilled holes become drill guides (0.1 mm wider)
- Parts list and build guide: which plates you need (with a small drawing of where each part lies on its plate), how many screws and small parts, a cutting drawing for every part (jig position, cut lines, reference sizes) and, for two parts or more, assembly steps from the bottom up with drawings; in the language of the page, saved as PDF through the browser’s print window
- Multi-language UI that follows the browser language until you pick one (Traditional Chinese / English / Japanese, extensible — see "Adding a UI language" below)
- Multi-piece jig sets with whole-set ZIP export (assemblies keep their relative positions, one folder each; each piece is the same STL as exported alone, holding structure included), .jig.json project files, 6 colour themes
- The design is kept as a draft in the browser and comes back after a reload (one draft only; save a project file to keep a design)
- Can be installed on the home screen of a phone: "Share → Add to Home Screen" in Safari on an iPhone, "Install app" in Chrome on Android. It then opens without the bars of the browser. It still needs a network connection; on an iPhone the installed app and Safari store their data apart, so save your design as a project file and open it there
- Shortcuts: Ctrl/⌘+S saves the project, Ctrl/⌘+Z undoes, Ctrl/⌘+Shift+Z redoes; with the Move tool the arrow keys nudge by 0.5 mm
- On first visit, users read the disclaimer and tick that they understand the license, third-party rights and risks (asked again when the terms change)

Jigs are made for hand work: the carbon plate drops into the jig, walls along its own edges locate it and M2 screws lock it to nuts in the bottom, drilled holes are drilled from the bottom of the jig through their guides, and cut edges keep their designed shape for saws and files to follow. CNC machining is not a goal of this tool.

## Data

`data/plates.json`: outlines, holes (`[x, y, r]`, mostly Ø2 mm), slots and dimensions for the 28 plates, in mm, centred on the origin. `tools/` contains the DXF parsing and normalisation scripts.

`data/plates.json` is the single source of truth; `frontend/js/data/plates.js`, which the app loads, is generated from it: after editing the JSON run `python3 tools/build_plates.py` (it validates fields and unique ids). Plate ids are referenced by project files — never renumber them.

The repository holds no chassis data. On the official site the “Chassis” tab also offers built-in chassis modelled by the maintainer from their own measurements (added over time, for use in this tool only); for any other chassis, import a STEP model (`.step` / `.stp`) you are entitled to use, which the app turns into its outline from above and its screw holes.

A STEP file (`.step` / `.stp`, solid model) is turned into its outline from above, its upright screw holes of 1–4 mm diameter, its slots and its wheelbase. The outline is within about 0.1 mm. When its axles are found, tyres are shown from settings within the rules (tread, the distance between the centres of the left and right tyres, 64 mm unless changed; diameter 22–35 mm, width 8–26 mm; tread plus tyre width at most 105 mm; front and rear set apart if wanted); otherwise no tyres are shown. The file does not say which end is the front, so use “Turn 90°” and “Turn over” if the direction is wrong. Front tyre settings go to the end facing the front of the board (+y) once turned. The 3D view shows the chassis model, which can be hidden, moved, turned and cut with up to 8 planes. The conversion runs in the browser and importing uploads nothing; the file goes to the server only for an “Exact cut” or a pocket jig, after you agree.

## Project structure

```
frontend/index.html          Entry page (layout shell; static text marked with data-i18n)
server.py           Local test server (Python standard library, no dependencies)
requirements.txt    No third-party dependencies (pip install is a no-op)
frontend/manifest.webmanifest name, icons and colours of the installed app
frontend/assets/             App icon (icon.svg source; PNGs generated by tools/make_icons.py)
frontend/css/themes.css      Colour theme variables (Calm slate default, Forest, Dusk plum, Warm paper, Mist, Black & orange)
frontend/css/app.css         Layout and component styles
frontend/js/app.js           Entry point: themes, shortcuts, init
frontend/js/layout.js        Page layout: tabs, pop-up menus, panel footer, plate drop-down and bottom bar on narrow screens
frontend/js/state.js         Shared state S, geometry helpers, undo/redo, plate instances
frontend/js/canvas2d.js      Plate library, 2D canvas, pointer interaction, selection panel
frontend/js/objects.js       Assemblies: grouping, group transforms, layer tree
frontend/js/plate-colors.js  Plate colours: swatches and the dots in the layer list
frontend/js/plate-items.js   Machining items (cut lines, holes, openings): layer list, picking, copying to other plates
frontend/js/guide-lines.js   Guide-line jig design (cut tool, deleting holes, reference lines, design preview)
frontend/js/fit-tools.js     Roller test-fit (place on screw holes), ruler measurement (length/angle)
frontend/js/chassis.js       Chassis reference layer: STEP import, drawing, hole snapping
frontend/js/chassis-step.js  STEP model to chassis data: parser, outline from above, holes, wheelbase
frontend/js/chassis-mesh.js  3D chassis model: STEP faces to triangles, storage
frontend/js/chassis-cut.js   Plane cuts and sections of the chassis: mesh and outline from above
frontend/js/chassis-saw.js   Pieces of a sawn chassis, their sections, and what they meet on sliding up (no DOM)
frontend/js/chassis-relief.js 2D chassis detail: height bands and height-jump lines seen from above (no DOM)
frontend/js/chassis-clear.js Shape left free in a chassis recess, height of its floor, path of a drill (no DOM)
frontend/js/chassis-align.js Aligning a plate to the chassis: hole matching, two-hole fit, missing chassis holes (no DOM)
frontend/js/align-panel.js   The align-to-chassis panel: candidate positions, picking holes by hand, preview
frontend/js/chassis-data.js  Chassis data limits and checks (no DOM)
frontend/js/chassis-pack.js  Built-in chassis: reading and checking the encrypted .ojc packs, where they come from
frontend/js/chassis-tires.js  Tyres: settings checks and placement (no DOM)
frontend/js/slots.js         Spring slots, polygon cutouts, drill holes, chamfer notes
frontend/js/jig-set.js       Multi-piece jig sets, whole-set ZIP export
frontend/js/build-guide.js   Parts list and build guide (worked out in build-plan.js)
frontend/js/geometry.js      Polygon intersection/overlap geometry
frontend/js/curves.js        Guide-line curve geometry (Bezier, arc, rounded corners)
frontend/js/stl-mesh.js      STL triangle lists: cleaning, closed check, writing
frontend/js/jig-hold.js      Jig holding structure: walls on the plate’s own edges, M2 nut traps, drill guides, layered mesh
frontend/js/jig-template.js  Template jig: a flat body in the shape of the plate, chassis drill guides, locating holes (no DOM)
frontend/js/stl-solid.js     STL solids and their checks, jig set pieces, the solids the 3D view shows (no DOM)
frontend/js/exporters.js     Export settings (thickness, holding structure), .jig.json project files
frontend/js/draft.js         Keeps the design as a draft in the browser and brings it back
frontend/js/stl-export.js    STL export dialog: pick assemblies and plates, thickness, ZIP
frontend/js/move3d.js        Picking, moving, turning and the chassis cut panel in the 3D view
frontend/js/outline3d.js     Height slider, snapping to the chassis and the chassis outline panel in the 3D view
frontend/js/cad-client.js    Exact cuts: asking the backend, coordinates, clearing the STEP header before an upload (no DOM)
frontend/js/clear3d.js       “Avoid chassis” panel of the 3D view and new chassis screw holes
frontend/js/tools3d.js       Tool bar of the 3D view
frontend/js/tree3d.js        Item list of the 3D view
frontend/js/diff.js          The subtraction that can be changed later: its record and redoing it
frontend/js/pocket3d.js      The pane for pocket jigs; jig-pocket.js has their layers and mesh
frontend/js/measure-snap.js  What a measured point snaps to, and distances (no DOM)
frontend/js/measure3d.js     The measuring tool of the 3D view
frontend/js/motion.js        Calculation of the spring motion (no DOM)
frontend/js/tongues.js       spring tongues, worked out without the DOM
frontend/js/spring-specs.js  Values of the built-in springs and greases (no DOM)
frontend/js/coils.js         Springs on the plates: picking, dragging, copying and their fields, shared by 2D and 3D
frontend/js/motion-panel.js  Settings of a motion, shared by 2D and 3D
frontend/js/corner-specs.js   Inputs, listed coefficients and limits of the cornering simulation (no DOM)
frontend/js/corner-track.js   Format, check and geometry of the track (no DOM)
frontend/js/corner-sim.js     Calculation of the cornering simulation (no DOM)
frontend/js/corner-car.js     Builds the simulated car from the design, or lists what is missing
frontend/js/corner-3d.js      3D picture of the cornering simulation
frontend/js/corner-panel.js   Dialog, plan and results of the cornering simulation
frontend/js/chassis-flex.js   Travel and force of the springs of a suspension chassis (no DOM)
frontend/js/flex-car.js       Divides the car into front, middle and rear, and adds the weights
frontend/js/assembly3d.js     Panel for putting a sawn chassis together, its shafts and springs, sliding a section up
frontend/js/flex-panel.js     Settings of the suspension chassis and the weights, with their drawing
frontend/js/brake-shape.js    Brakes: values, shape after the work, how hard they push, where they touch (no DOM)
frontend/js/brakes.js         Brake tool: drawing in 2D and settings
frontend/js/brakes3d.js       Brakes in 3D and their tool there
frontend/js/track-parts.js    Track pieces, piece count, size, clearance, the way back to the start (no DOM)
frontend/js/track-stage.js    3D picture of the track editor
frontend/js/track-editor.js   Track editor: tray of pieces, settings, undo and track files
frontend/js/motion2d.js      The motion tool of the 2D canvas
frontend/js/motion3d.js      The motion tool of the 3D view and its playback
frontend/js/screws.js       Screws: aligned holes, checks of files (no DOM)
frontend/js/linkage.js      Plates joined by screws, moving together (no DOM)
frontend/js/screws3d.js     The screw tool of the 3D view
frontend/js/groups.js       Groups: members, picking, copies and panel
frontend/js/rollers3d.js    Rollers in the 3D view
frontend/js/roller-fit.js   Roller clearance and size of the car: gathers the design, roller settings
frontend/js/fit-check.js    What a roller runs into and at which heights it is free
frontend/js/spring-dialog.js Dialog with the values of the springs
frontend/js/gizmo.js         Axis gizmo of the 3D view
frontend/js/view3d.js        Three.js 3D preview (CDN)
frontend/js/agent-tools.js   Tools for an AI: checks arguments, calls the functions of the app
frontend/js/agent-link.js    Link to the local MCP program, its status and disconnect button
frontend/js/i18n.js          i18n runtime: t(key, params), setLocale, data-i18n application
frontend/js/disclaimer.js    Disclaimer modal and first-visit consent gate
frontend/js/about.js         About dialog: version, GitHub links, author and contact
frontend/js/version.js       Current version (Git tag, written by tools/set_version.py)
frontend/js/locales/         Locale files: zh-TW.js, en.js, ja.js and the index.js registry
frontend/js/data/plates.js   28 plates of data (generated from data/plates.json by tools/build_plates.py — do not edit)
tools/build_plates.py       data/plates.json → frontend/js/data/plates.js
tools/build_single_file.py  Bundles the single-file dist/index.html
tools/build_site.py         Stages public/ for Cloudflare deployment (allowlist copy)
tools/set_version.py        Writes the version (frontend/js/version.js) before a release and rebuilds dist/
tools/deploy_if_tagged.sh   Workers Builds deploy command for the official site (deploys only v* tagged commits whose tag matches frontend/js/version.js)
tools/check.py              Pre-push checks (JS syntax, locale keys, plate sync, bundle, dist freshness)
frontend/wrangler.jsonc      Cloudflare Workers Static Assets config
backend/            Exact calculations (optional): CadQuery container and Cloudflare Worker, see backend/README.md
mcp/                Local MCP program for an AI: server.py (protocol, files), bridge.py (page, link), tools.json (tool definitions)
docs/images/        README screenshots (per language)
README.md           Traditional Chinese README
README_EN.md        English README (this file)
README_JA.md        Japanese README
```

## Adding a UI language

All user-facing strings live in `frontend/js/locales/`. Adding a language (e.g. Japanese) takes two steps:

1. Copy `frontend/js/locales/zh-TW.js` to `frontend/js/locales/ja.js` and translate every value; keep all keys and `{0}` / `{1}` placeholders unchanged.
2. Import it in `frontend/js/locales/index.js` and add one entry to `LOCALES`: `{ code: 'ja', label: '日本語', htmlLang: 'ja', messages: ja }`.

The language list in the top-bar “⋯” menu and the disclaimer tabs are generated from the registry — no other code changes needed. Missing keys fall back to Traditional Chinese, then to the key itself. Key conventions: `<module>.<number>` (e.g. `guide.041`) or semantic keys (e.g. `theme.slate`, `group.front`); dynamic strings interpolate via `t('key', {0: value})`, static HTML is marked with `data-i18n="key"` / `data-i18n-attr="title:key"`. Documentation follows the same pattern: add `README_JA.md` and link it from the language row at the top of each README.

## Local testing

The project ships a Python web server using only the standard library — no dependencies to install (Python 3 is enough):

```bash
pip install -r requirements.txt   # no third-party dependencies; no-op, optional
python3 server.py                 # starts and opens your browser
```

Then open `http://localhost:8000` to test the modular version. Options: `python3 server.py --port 5173` (custom port), `--no-open` (don't open a browser), `--host 0.0.0.0` (LAN access). Stop with Ctrl+C. Responses carry no-cache headers, so a refresh always shows your latest edits.

## Working with an AI (MCP)

AI tools that support MCP (Claude Code, Claude Desktop, Codex and others) can work in Open Jig Studio: pick plates, draw guide lines, add openings, check the size and the rollers, and export STL. The AI works on the page open in your browser: you see every step and can undo it. It needs Python 3.9 or later, no other packages, and `server.py` does not have to be running.

Download the whole project, then add this program to your AI tool (with your own path):

```bash
claude mcp add open-jig-studio -- python3 /path/to/Open-Jig-Studio/mcp/server.py   # Claude Code
codex mcp add open-jig-studio -- python3 /path/to/Open-Jig-Studio/mcp/server.py    # Codex
```

For tools with a settings file, such as Claude Desktop:

```json
{ "mcpServers": { "open-jig-studio": { "command": "python3", "args": ["/path/to/Open-Jig-Studio/mcp/server.py"] } } }
```

Then ask, for example: “In Open Jig Studio, add plate 15, cut 8 mm off both ends, check the size and export the STL.” The browser opens by itself the first time; read and accept the disclaimer before the AI can start. You can disconnect it at any time next to “AI connected” on the page.

- Projects and STL files go to `Open Jig Studio` in your home folder (change it with `--out`); existing files are never replaced. Other options: `--port`, `--no-open`.
- Only this computer can reach it, and your design is not sent to our servers; what the AI reads is handled by the AI service you use.
- This page and openjigstudio.com do not share drafts: save an existing design as `.jig.json` and ask the AI to open it. The built-in chassis are not included; you can import a STEP file on the page.
- Not available to the AI yet: subtracting the chassis, pocket jigs, chassis alignment, screws, spring motion, brakes, the cornering simulation and the build guide.

## Deployment

Open Jig Studio is a static web app (no build toolchain, works without a backend; exact calculations are an optional backend, see [backend/README.md](backend/README.md)); the source uses native ES modules. Note: the modular version **cannot** be opened by double-clicking `index.html` (browsers block module loading over `file://` due to CORS) — use a local server or static hosting, or the bundled single file (Option 1) for double-click use.

**Option 1: Single-file build (simplest)**
Run `python3 tools/build_single_file.py` to produce `dist/index.html` (CSS and JS fully inlined, including locale files) and open it in a browser. The 3D preview and STL export need WebGL and a network connection (Three.js loads from a CDN); if the CDN is unreachable a notice is shown and the rest of the tool keeps working.

**Option 2: Local server (modular version, recommended for development)**
Run `python3 server.py` in the repo directory (bundled, standard library only); your browser opens `http://localhost:8000` automatically. See "Local testing" above.

**Option 3: GitHub Pages**
In the repo, go to Settings → Pages, set Source to the `main` branch root, save, and wait for deployment; the site will be at `https://<account>.github.io/<repo>/`. GitHub Pages is free for public repos; note that it publishes the whole repo root as the site.

**Option 4: Cloudflare (Workers Static Assets)**
Run `python3 tools/build_site.py`, which copies only the runtime files in `frontend/` (`index.html`, `css/`, `js/`, `assets/`) into `public/` (`tools/`, `docs/` etc. are not deployed to the site), then run `npx wrangler deploy -c frontend/wrangler.jsonc` (see `frontend/wrangler.jsonc`). To deploy your own copy, first remove `routes` and `workers_dev` from that file (the site then gets a `*.workers.dev` address) or put your own domain in `pattern`. For Git-connected deploys (Workers Builds), set the build command to `python3 tools/build_site.py` and the deploy command to `npx wrangler deploy -c frontend/wrangler.jsonc`.

**Option 5: Other static hosts**
Upload the `public/` folder produced by `python3 tools/build_site.py` (or the bundled `dist/index.html`) to Netlify, Vercel or any static host.

**Pre-push check**: `python3 tools/check.py` (needs Node.js for the syntax check); after changing JS/CSS/HTML, run `python3 tools/build_single_file.py` first to refresh `dist/`.

> ℹ️ License: this software is licensed under GPL-3.0 (see [LICENSE](LICENSE)); the plate data is included and publicly redistributed with the permission of its author, [@gomiaru](https://x.com/gomiaru) (see the disclaimer below).

## Disclaimer

This is an unofficial personal tool. It is not affiliated with, endorsed by, or authorized by TAMIYA. Carbon-fiber plate designs and related trademarks belong to TAMIYA; jigs or cut parts produced with this tool must not be sold as genuine TAMIYA products, nor presented in any way that suggests an association with TAMIYA.

This software is licensed under the GNU General Public License v3.0 (GPL-3.0); see [LICENSE](LICENSE). Under GPL-3.0 you may use, modify, and redistribute this software, including for commercial purposes; redistribution must comply with GPL-3.0, including providing source code and preserving license notices. Nothing in this section limits any rights granted by GPL-3.0.

Plate geometry data was derived by parsing and restructuring a DXF file publicly shared by [@gomiaru](https://x.com/gomiaru) on X, and is included and publicly redistributed with the author’s permission. If TAMIYA or other right holders object, the DXF-related data may be removed on request. The original DXF is unlabeled and its author notes it may contain errors; verify hole positions and dimensions before cutting.

The built-in chassis on the official site were modelled by the maintainer from parts they bought, measured with calipers and photographed; some distances between holes follow the DXF above, used with the author’s permission. The original chassis designs belong to TAMIYA. Built-in chassis data are not in this repository and are for use in Open Jig Studio only; do not extract, convert or redistribute them. The data are estimates: check against the real chassis before cutting.

“Exact cut” and “Make a pocket jig” send the outline of the plate, the cuts of the chassis and the settings of the calculation (position, area, gap, thickness and so on) to the Open Jig Studio server (Cloudflare) for the calculation. With a chassis you imported yourself, its STEP file has to be uploaded too: you are asked first, and the file name and author in its header are removed. The file is used for the calculation only; it is not published or kept for long, and is cleared once the server is idle. Do not upload files you have no right to use or that are confidential. Results may still be wrong: check against the real parts before cutting.

This software is provided "as is", without warranty of any kind. You are responsible for assessing the safety of cutting and 3D-printing operations and for the results of using this tool; the author is not liable for losses caused by data errors or use of this tool.

A request from the maintainer (not a license condition): this is a personal hobby project. If you use it commercially, letting the maintainer know and keeping a link to the source would be appreciated. This is a request only, not an additional condition beyond GPL-3.0.
