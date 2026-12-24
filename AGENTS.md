# Milonga Studio development guidance

These instructions apply throughout this repository. Folders may contain
their own `AGENTS.md` with more specific guidance; when working in such a
folder, follow both, with the nearer file taking precedence where they differ.

## Project map

Milonga Studio is a ballroom/tango step planner: a user chains dance figures
into a sequence and scrubs or plays it back as an overhead diagram, with a 3D
view planned. It is a TypeScript (ESM, `.mts`/`.tsx`) app with a React + Vite
frontend and a small Express + SQLite API.

- `src/libs/dance/` is the core domain model and simulation: the types
  (`DanceStep` -> `Figure` -> `Sequence` -> `Dance`, with `Pose` as the
  resolved snapshot), the fold that turns steps into poses over time, and the
  floor transforms that place and chain figures. The rest of the app consumes
  it. Read `src/libs/dance/AGENTS.md` before changing anything there.
- `src/components/`, `src/hooks/` and `src/apps/` are the React UI. Hooks own
  state and playback (`usePlayback` drives the requestAnimationFrame clock,
  `useSequenceBuilder` places figures with `fitTransform`); components render.
  `Canvas2D` and `Canvas3D` host the 2D and 3D renderers. `Canvas3D` loads
  its renderer (and Three.js) only when the 3D view is first opened.
  Full-screen playback puts the dance view card itself into full screen
  (the Fullscreen API, or filling the window where that's unavailable):
  the active step bar moves to the top and `FullscreenBar` (chips,
  stacked `Timeline`, view controls) to the bottom, both fading while the
  dance plays (`useControlsIdle`). The canvases drop their own overlays
  then, and `Canvas3D` renders its camera and view menus into the bar
  through a portal.
- `src/libs/render/` holds the view renderers, which draw outside React.
  `renderer.mts` is the contract every view follows (`SceneRenderer`, fed a
  `RenderScene`, driven by a `RenderLoop` that reads the current beat each
  animation frame). `Renderer2D.mts` draws the floor plan as SVG with DOM
  calls; `layout2d.mts` holds its DOM-free layout, which is tested under
  `node:test`; `canvasStyle.mts`, `figureShapes.mts` and `scaleBar.mts` are
  the 2D view's colours, shapes and scale bar, shared with the legend.
  `Renderer3D.mts` draws the couple as jointed mannequins (from the body
  solver's skeletons) on a floor with the same footprints and paths, with
  Three.js; its camera orbits (optionally following the couple) or takes
  a preset view (above, side, over either dancer's shoulder).
  `scene3d.mts` holds its WebGL-free parts (the floor-space to Three.js
  axis mapping, the mannequin's bones, the camera framing and presets,
  footprint outlines), tested under `node:test`. The dancers can be drawn
  as mannequins or as character models: `character.mts` poses a rigged
  glTF model (Unreal-style bone names) from the same skeleton. The models
  are in `public/models/` (served at `/models/`), with their source and
  licence in a README beside them; only add models whose licence allows
  them to be redistributed in this public repository (CC0 is simplest).
  React components create a renderer once and pass it new scenes; they do
  not draw the view themselves.
- `src/libs/body/` is the body solver for the 3D view: plain functions that
  turn a `Pose` into a full skeleton per dancer (`solveSkeleton` in
  `skeleton.mts`; joints named as in the standard humanoid skeleton), from
  body measurements in `proportions.mts` (lead 1.75 m, follow 1.70 m).
  Points are 3D floor space: the model's x and y, plus z for height
  (`vector3.mts`). It reads the dance model and nothing reads it but
  renderers; `test/body/figures.test.mts` dances every figure file with
  it and fails if a leg can't reach its foot or the hips sink too far.
  The hips lower as far as the legs need to reach their feet, spread
  over a quarter beat either side (`hipLowering.mts`: each sequence's
  needed lowering is sampled once and passed to `solveSkeleton`), so
  they sink into a long step and recover smoothly; the 3D view and the
  catalogue body tests use it (`sequenceHipLowering`,
  `figureSkeletonAt` in `kneeEasing.mts`).
  `balance.mts` adds pure lateral support/loaded-leg diagnostics, with
  provisional limits enforced by dense catalogue tests (no playback clamping).
  `armRange.mts` does the same for the arms, in each dancer's chest frame:
  elbows bent no tighter than 30°, upper arms no more than 45° behind the
  chest, no hand behind the back or across past the other shoulder
  (`test/body/armRange.test.mts`, every figure, no exemptions).
  `legContact.mts` keeps the partners' legs from passing through each
  other: where they would, a knee swings sideways round its hip-ankle line
  (hips and feet stay put), and `test/body/legContact.test.mts` checks every
  figure. A knee's swing is eased over an eighth of a beat either side
  (`kneeEasing.mts`, like the hips' lowering), so it gives way as the legs
  meet and comes back as they part instead of flicking; `figureSkeletonAt`
  there gives the skeleton as drawn. Where a dancer's own legs would pass
  through each other, the lighter (passing) leg's knee goes round the
  standing leg the same way; `test/body/ownLegs.test.mts` holds each
  dancer's own two legs to brushing at most (`ownLegGap`, 1 cm), with the
  figures that don't yet listed for review. `solveSkeleton` takes the figure's hold (`holdForStyle`; the 3D
  renderer passes the style of the figure at the current beat). In both
  holds his right arm wraps round her side under her left arm and hers
  lies along it; ballroom tango's hold is more compact, keeps the knees
  flexed 4 cm and allows 2 cm of leg contact, where the right thighs meet.
  `test/body/figureHold.test.mts` dances every figure in its hold and fails
  if an elbow, a hand or the hips jump between frames or the partners'
  arms pass through each other or into the other's body, with no figure
  exempt. A pose's `chestTurn` turns the chest, shoulders and arms from the
  hips (`solvePartnerSkeleton`; `chestFacing` in the skeleton), and its
  `lean` bends the upper body sideways at the waist and ribs (sway, with
  the hips staying over the legs) and tips it forward or back about the
  hip joint; its `head`
  turns and tips the head on the neck (`headFrame`). The pelvis
  turns with contra body movement (`cbmTurn`): where
  the feet are placed across the body (CBMP) the hips turn towards the
  foot that is ahead, while the chest and the hold keep the body's facing,
  and `solveSkeleton` scales that back where it would push the partners'
  pelvises together (`test/body/cbm.test.mts`). `shaping.mts` tilts the
  upper bodies apart from the hips wherever the partners' shoulders come
  closer than 20 cm (promenade), so the hips stay together and the V opens
  at the top. Where the follow comes level with the lead's right side, his
  chest and shoulders turn towards her (`upperBodyTurn`, up to 45°;
  `PartnerSkeleton.chestFacing`), so his right arm needn't swing far
  behind him. Her left hand rests further up his arm, over his shoulder if
  need be, wherever its usual place would be behind her or fold her elbow
  tighter than 45°; how far it slides grows with that shortfall, so it
  comes back down smoothly as the usual place clears.
- `src/libs/api/` is the frontend's read-only API client; server dances are
  presets. Personal saves never write to the server. `useDanceLibrary` owns
  named IndexedDB saves, preset/file loading and unsaved-work protection;
  `DanceControls` renders File/Open/Dance/Share menus inside `Toolbar`.
  `AppDialog` uses the Bootstrap bundle already loaded by `index.html` for
  modals; avoid adding `.fade` without handling asynchronous teardown when
  an editor unmounts. `DanceDetailsDialog` holds drafts until Apply/Save;
  `useConfirmation` suspends operations for in-app discard/delete dialogs.
  Opening a dance remounts the editor
  to reset playback and isolate outstanding figure requests.
- `src/libs/dance/persistence.mts` validates complete Dance snapshots (and old
  bare Sequence exports), rebuilding derived poses from figure + transform.
  Keep it pure and update its validation when persisted fields change.
  `src/libs/browser/danceStorage.mts` stores snapshots in IndexedDB;
  `danceLink.mts` encodes/decodes compressed self-contained query-string links.
  JSON exports are backups; browser storage is per origin and can be cleared.
  `src/libs/browser/` also holds the other browser-only helpers, among
  them `timingSettings.mts`: the viewer's own ballroom tango timing
  (`TangoTiming`), kept in localStorage, set in `SettingsOverlay` (a
  collapsible panel on the dance view while a dance is loaded, with a
  menu per dance style chosen by the first figure; only ballroom tango's
  has settings so far) and passed to the renderers in the `RenderScene`. Only `DEFAULT_TANGO_TIMING` is checked by tests.
- `api/` is the Express server. `api/assemble.mts` is the single place that
  turns normalized database rows back into the nested domain types; the
  frontend never sees table structure.
- `db/schema.sql` is the source of truth for the database and mirrors the
  types in `src/libs/dance/`. `db/seed.mts` loads sample figures and
  sequences. Figures are JSON files in `db/figures/`, one per figure; every
  file there is loaded and checked by the seed, and `db/FIGURES.md`
  explains the format. `db/figure.schema.json` describes the same format
  for editors; change it together with `parseFigureDefinition`
  (`test/db/figureSchema.test.mts` fails if the two disagree). Generated `db/*.sqlite`
  files are not committed.
- `test/` holds `node:test` suites that mirror `src/` paths (for example
  `test/dance/fold.test.mts` covers `src/libs/dance/fold.mts`).
- `config/` holds the Vite, TypeScript, ESLint and Prettier configuration.

Keep the layering intact. Dance geometry, timing and placement logic belongs
in `src/libs/dance/` as plain functions over plain data, not in components or
hooks. Renderers (2D now, 3D later) should only read data produced by the
dance model, so both views can share one source of truth. Do not add drawing-
or renderer-specific fields to the domain types.

## Running the project

- `npm ci` installs dependencies (Node 22, matching CI).
- `npm run dev` starts the Vite dev server; `npm run api:dev` starts the API
  on port 58735 (override with `API_PORT`). Vite proxies `/api` to the API, so
  local development needs both running.
- `npm run db:reset` deletes the database, recreates it from
  `db/schema.sql` and seeds it with `db/seed.mts` (`DB_PATH` overrides the
  location). Stop the API first. Run it after any change to the schema or
  the seed, since an existing database never picks those up by itself. The
  API also creates an empty database from the schema if none exists, and
  `npx tsx db/seed.mts` refuses to seed a database that already has data.
- `npm run build` type-checks and builds the frontend into `dist/`, which the
  API serves in production (see `Dockerfile` and `docker-compose.yml`).

## Data model and schema changes

- A change to a type in `src/libs/dance/` that is persisted needs matching
  changes to `db/schema.sql`, `api/assemble.mts` and, where relevant,
  `db/seed.mts`. If one of these is deliberately left unchanged, say why in
  the PR.
- `Dance.schemaVersion` exists so saved or shared dances can be migrated.
  Breaking changes to the saved shape should bump it and describe the
  migration impact.
- The schema relies on `PRAGMA foreign_keys = ON` for every connection; keep
  that in any new connection code.

## Scope and judgement

- Keep each change focused on its task. Do not refactor, reformat or rename
  unrelated code in the same PR; propose it separately instead.
- When a dance rule, figure definition or technique detail is uncertain, ask
  the owner rather than inventing one. If work has to proceed, implement the
  smallest reasonable assumption and label it as provisional in code comments
  and in the PR.
- Ask before adding a dependency. New dependencies must be compatible with
  the project's AGPL-3.0-or-later licence and justified in the PR.

## Explain the code and the reasoning

- Explain changes in enough detail that the repository owner can understand
  exactly what the code does, what changed, and why the change is needed.
  That account of the change belongs in the PR and commit message; see
  "Where explanations go" below.
- Describe the affected behavior and how the implementation produces it. For
  behavior changes, include a concrete before-and-after example when helpful.
- Document non-obvious algorithms, data transformations, assumptions, units,
  coordinate conventions, and dance-model decisions close to the relevant code.
  Explain both the mechanism and the reason for choosing it.
- Use the existing codebase as a rough guide to the level of explanation. In
  particular, the dance model and simulation modules include detailed comments
  about their behavior and modeling assumptions. Keep those comments accurate
  when changing the implementation.
- State uncertainties and limitations explicitly. Distinguish confirmed dance
  rules from provisional modeling choices, and explain material tradeoffs.
- Keep explanations concrete and relevant; comments should add understanding
  beyond restating individual statements in the code.

## Where explanations go

Each kind of text has one job. Put an explanation where its reader will look
for it, and don't repeat it anywhere else.

- **PR descriptions and commit messages** hold the history of a change: what
  was wrong, what was tried, measurements, test results, before and after,
  and what was deliberately left alone. This is the only place for it.
- **Code comments and guides** (`AGENTS.md` files, `db/FIGURES.md`, the
  README) describe how things work now. When a change alters behaviour,
  rewrite the passage so it describes the new state, rather than appending a
  paragraph about the change. Leave out repair dates, "previously", "the old
  X was the bug" and accounts of what stayed unchanged.
- **A figure file's `notes`** are for whoever next edits that figure. They
  say where the figure came from (the owner's description, a reference), what
  the owner has confirmed, which choices are provisional, and any open
  question. Keep them to a few plain sentences, about 600 characters at most.
  Don't put coordinates, clearances, hip lowering, test results, earlier
  versions or a list of what was kept in notes; the figure's own data and
  its PR already hold those.
- **`db/FIGURES.md`** explains the figure format and the features a figure
  can use, each with a short example. Don't write up individual catalogue
  figures or sample dances there; a figure's details go in its notes.
- **The provisional modelling choices in `src/libs/dance/AGENTS.md`** name
  each choice in the model and why it was made. Mention a figure only as a
  brief example of a choice in use.

Before adding to a guide, look for an existing passage to edit instead. If a
section has grown beyond what a reader needs to use the feature, trim it in
the same PR. Shorter, current text is more useful to the next reader, human
or agent, than a complete record, and the complete record is in git.

## Naming and formatting

- Follow the project's ESLint configuration in `config/eslint.config.mjs` and
  Prettier configuration in `config/.prettierrc`.
- Use `npm run lint` and `npm run format:check` to check those conventions.
- Follow nearby code for naming, file organization, and conventions that the
  tools do not enforce. Prefer descriptive names consistent with the existing
  domain types and terminology.

## Tests, hooks and CI

- Tests use Node's built-in `node:test` runner via `tsx`. Put new suites at
  `test/<area>/<module>.test.mts`. The `npm test` glob is expanded by `sh`,
  which treats `**` as `*`, so suites nested more than one folder below
  `test/` are not picked up.
- A Husky pre-commit hook runs lint-staged (ESLint and Prettier on staged
  files), the full test suite, and `audit-ci` when `package.json`,
  `package-lock.json` or `audit-ci.jsonc` are staged. Do not bypass it with
  `--no-verify`. If it fails, fix the cause. Any `audit-ci.jsonc` exception
  needs a written reason in the file and in the PR.
- Stage `package-lock.json` together with any `package.json` change; the
  hook rejects the commit otherwise.
- CI (`.github/workflows/test.yml`) runs tests, lint, formatting, the development
  TypeScript check (`npx tsc --noEmit -p config/tsconfig.dev.json`, including
  application, API and tests), the production build, and `npm run audit:ci`
  on Node 22. Each validation runs after a successful install even if another
  check fails; any failed validation fails the job. The job id stays `test`
  to preserve the existing status-check name. CI also installs Chromium and
  runs `npm run test:e2e`; browser failures upload reports/traces/screenshots.
  Run applicable checks locally too and report the results.
- Playwright workflows live in `e2e/*.spec.mts`, separate from `npm test`.
  `npm run test:e2e` builds the app and starts `e2e/server.mts` on port 58745
  against a freshly seeded temporary database; never point these tests at the
  development database or reuse a developer's server. Contexts isolate browser
  storage per test. Tests use real API/local persistence, with controlled routes
  for network failures/order. Keep the existing CDN assets (owner preference),
  use condition-based waits instead of sleeps, and retain failure diagnostics.
  See README for installation, reports and the optional local Chromium path.

## Pull requests and handoff

- Use the GitHub connector connection named `stamps9k-agent` for repository
  writes and pull requests. Verify the authenticated account; do not use the
  owner's main `stamps9k` account.
- Work on a task branch and open a pull request for the owner's review. Leave
  merging and repository ruleset configuration to the owner unless requested.
- Write the PR title and description around the final change, following
  `.github/pull_request_template.md`. Explain the problem, the resulting
  behavior, the implementation, and why that approach was chosen. Identify
  affected files or modules when that helps review.
- Ensure the git commit messages also clearly document the problem, the change
  and why the approach was taken. This should be done in a similar manner to the
  PR guidelines.
- Describe validation performed and its results, including relevant tests and
  any remaining risks or limitations. Do not claim checks passed unless verified.
- Run the existing test suite with `npm test` for code changes, along with
  applicable lint, formatting, and build checks. Add or update meaningful tests
  when behavior changes warrant them. Documentation-only changes need formatting
  validation; do not add tests that only mirror documentation or implementation.
- Confirm the PR's required GitHub Actions checks pass before handing it over
  as ready for review. If a check fails or cannot run, report the specific
  blocker and keep the PR marked as not ready.
