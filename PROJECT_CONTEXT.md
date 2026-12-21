# PROJECT_CONTEXT.md

> Inspection date: 2026-11-27; repository split 2026-12-16. This document describes the current multi-case MedCase Studio implementation in `D:\medcase-studio`. It was updated after the multi-case refactor, browser verification, and the move out of the shared data-science folder into its own git repository.

## 1. Project Overview

- **Project name:** MedCase Studio.
- **Purpose:** Offline, decision-driven medical education simulations. The learner must request clinical information, order investigations, work through a differential, choose a provisional diagnosis, and build a treatment plan before receiving a scored debrief.
- **Current stage:** Multi-case platform MVP. Two published cases (the original PE case and a new-onset DKA case) plus unlimited browser-local drafts. No backend, build step, or accounts; static hosting via GitHub Pages from the `docs/` folder. Public copies of the learner pages are synced with `tools/sync-public-docs.mjs`, which excludes the builder so it stays local.
- **Key upgrade:** Case content is separated from application logic. Cases are versioned JSON documents (`schemaVersion: "1.0.0"`), registered in `cases/manifest.json`, and bundled into `cases/case-bundle.js` for offline `file://` loading. The simulation engine, visual identity, and original clinical content were preserved.

### Main objectives

1. Keep the existing 5-step simulation engine and design intact.
2. Load any registered case dynamically via `?case=<id>` or the case library.
3. Provide a library with search, specialty/difficulty/source filters, descriptions, objectives, progress badges, and start/copy/import/export actions.
4. Provide a builder for local drafts with sectioned authoring, validation, preview, attachments, and registry-ready JSON export.
5. Keep published cases, drafts, and learner progress in separate storage structures.
6. Design storage adapters so a future backend/database can replace `localStorage` without touching the simulation or UI.

## 2. Technology Stack

| Area | Implementation |
|---|---|
| Languages | HTML5, CSS3, vanilla JavaScript. IIFE modules, `"use strict"`, `var`, function declarations, ES5+/DOM APIs (`Array.prototype.filter/some/every`, `Element.closest`, `URLSearchParams`, `FileReader`, `Blob`). |
| Pages | `index.html` (case library home), `simulation.html` (case simulation), `library.html` (redirect to `index.html`), `builder.html` (local authoring). |
| Modules | `case-schema.js`, `case-store.js`, `progress-store.js`, `scoring.js`, `app.js`, `library.js`, `builder.js`. Loaded as plain classic scripts (no ES modules) so `file://` works. |
| Frameworks/libraries | None. No `package.json`, npm dependencies, CDN links, or external APIs. |
| Build tools | One optional Python generator: `tools/build-case-bundle.py`. No bundler or linter. |
| Tests | Zero-dependency Node.js test suite in `tests/` using built-in `node:test` and `node:assert/strict`; run with `node --test`. Node is not required to run the browser app. |
| Database/backend | None. `localStorage` only, wrapped in adapter modules. |
| Python tooling | Any Python 3 works. The generator imports only `json` and `pathlib` from the standard library; no venv or packages are needed, and the web app has no Python dependency. |

Data-science leftovers (`ds_project1.py`, `test.ipnyb`, `pytorch_env\`) live in the sibling folder `D:\Ds_project` and are not part of this repository.

## 3. Project Architecture

### Root structure

```text
D:\medcase-studio\
├── index.html               # Case library home page; loads case modules + library.js
├── simulation.html          # Case simulation shell; loads case modules + app.js
├── library.html             # Redirect to index.html for old library links
├── builder.html             # Case authoring page (local-only, not deployed)
├── 404.html                 # Friendly public 404 page (explains builder is local)
├── app.js                   # Simulation engine (state, gates, rendering, UI wiring)
├── library.js               # Library UI logic
├── builder.js               # Builder UI logic
├── scoring.js               # Pure case scoring (computeReview) shared by app and tests
├── case-schema.js           # Schema v1 validator, normalizer, HTML scrubber
├── case-store.js            # Published/draft/import/export adapter
├── progress-store.js        # Per-case learner progress adapter
├── styles.css               # Shared design system + all page/component styles
├── tests\
│   ├── helpers.js           # Node test helpers (load classic scripts, fixtures)
│   ├── schema.test.js       # Validator, normalizer, sanitizeHtml tests
│   ├── case.test.js         # Published case validation test
│   ├── scoring.test.js      # computeReview scoring tests
│   └── progress-store.test.js  # Learner progress storage tests
├── cases\
│   ├── manifest.json        # Published case registry
│   ├── case-bundle.js       # GENERATED offline bundle (do not edit by hand)
│   ├── pe-post-op-dyspnea.json  # Migrated original PE case, schema v1
│   ├── dka-new-onset-diabetes.json  # New-onset DKA case, schema v1
│   └── _extracted.json      # Legacy constants extract used by migration script
├── docs\
│   ├── agents\              # Issue tracker, triage labels, domain docs
│   └── (public site copies) # Synced by tools/sync-public-docs.mjs; no builder files
├── tools\
│   ├── sync-public-docs.mjs # Copies learner pages/cases into docs/ for Pages
│   └── migrate-existing-case.py  # Legacy app.js constants -> schema v1
├── README.md
├── PROJECT_CONTEXT.md
├── AGENTS.md                # Agent instructions (issue tracker, triage, domain docs)
├── skills-lock.json         # Pinned agent skill versions
├── .nojekyll                # Tells GitHub Pages to serve files as-is
├── .gitignore
├── .agents\
│   └── skills\              # Agent skill definitions
└── docs\
    └── agents\              # Issue tracker, triage labels, domain docs
```

### Data flow

1. `cases/case-bundle.js` sets `window.MEDCASE_CASE_BUNDLE = { schemaVersion, manifest, cases }`.
2. `case-schema.js` exposes `window.MedCaseSchema` (`CURRENT_VERSION`, `validate`, `normalize`, `sanitizeHtml`, `deepCopy`).
3. `case-store.js` exposes `window.MedCaseStore` and is the only module reading published cases and drafts.
4. `progress-store.js` exposes `window.MedCaseProgress` and is the only module reading learner progress.
5. `app.js` resolves the active case from `?case=` or the registry default via `MedCaseStore.getCase(id)`, then drives the 5-step engine from case data. Final review scoring calls `window.MedCaseScoring.computeReview(activeCase, state)` in `scoring.js`.
6. `library.js` and `builder.js` use the same store adapters, so their views stay consistent with the simulation.

### Init order in `app.js`

`applyCaseMeta()` → `buildRequestGrid()` → `buildFilters("#inv-filters", INVESTIGATIONS)` → `buildFilters("#tx-filters", TREATMENTS)` → `renderInfo()` → `renderInvestigations()` → `renderDD()` → `renderQuestions()` → `renderTreatments()` → `showStep(state.step, false)`.

`applyCaseMeta()` sets document title, hero copy, pills, learning objectives, patient snapshot, disclaimer, complaint, and the info prompt from the active case. Without these calls the shell stays at its static "Loading case…" placeholders.

### Simulation state

```js
{
  step, requestedInfo[], ordered[], ddSelected[], ddAnswers{}, finalDx,
  walkIndex, reasoning, treatments[], customActions[],
  questionAnswers{}, reviewSeen
}
```

Saved per case in `medcase-progress-v1`. On load, arrays/objects are revalidated and `step`/`walkIndex` are clamped. Legacy `medcase-simulation-v2` is migrated once for the default case.

### Gates

- Step 0: always passes — the learner may continue from the chief complaint without requesting all (or any) information; unrequested core sections only affect the score.
- Step 1: at least one investigation ordered.
- Step 2: `finalDx` set and at least `scoring.minWorkedDd` bucket diagnoses answered with the question active for their current provisional/non-provisional status.
- Step 3: at least one treatment or custom action, and all authored `questions` (Decision checkpoints) answered.
- Step 4: always passes.

`workedCount()` counts selected differentials whose saved answer still matches an option in their active provisional or non-provisional question; unworked extras never block progress. Switching `finalDx` clears any affected answer that no longer belongs to the newly active question.

`scoring.js` exports `questionFor(dd, isProvisional)`: non-provisional diagnoses use the DD's default `prompt/options/correct/requires` (what argues against it), while the provisional diagnosis uses `dd.support` when present (what argues for it), falling back to the default fields for older cases.

### Scoring

`computeReview(caseData, state)` is pure and lives in `scoring.js` (exposed as `window.MedCaseScoring.computeReview`), so the simulation and Node tests run the same scoring code:

- Info: `scoring.infoWeights[id]` when present, else `infoPoints.core/pmh/other`; required ids use `core`.
- Investigations: per-item `points`, plus a missed-high-value penalty from `missedHighValuePenalty` (`default` plus per-id overrides), clamped by `clamps.inv`.
- Differentials: key mimics earn points, low-yield selections lose points, correct discriminating answers earn more when the active question's `requires` tests were ordered, clamped by `clamps.dd`. The active question depends on whether the diagnosis is the provisional one.
- Diagnosis: `+15` if `finalDx === scoring.correctDiagnosis`, else `-15`.
- Treatments: per-item `points` + penalties for missing `requiredTreatments` (supports `anyOf`), clamped by `clamps.tx`.
- Checkpoints: `question.points` (default 2) for correct answers, negative for incorrect.
- Final score: `clamp(round((raw + normalization.offset) / normalization.divisor * 100), 0, 100)`. Defaults: offset 75, divisor 182. Grades: ≥85 Excellent, ≥70 Good, ≥50 Needs refinement, otherwise High-risk gaps.

## 4. Case Schema v1

`case-schema.js` validates and normalizes cases. Required/important fields:

```text
schemaVersion "1.0.0"
id (unique, /^[A-Za-z0-9][A-Za-z0-9_-]*$/)
title, specialty, difficulty, description
estimatedMinutes? (positive number)
learningObjectives? (non-empty strings)
chiefComplaint { quote, meta[] }
info { <id>: { label, html, hint? } }        // at least one section
investigations[] { id, name, cat, points, value, result, interpretation, teaching }
dds[] { id, name, prompt?, options[{value,label}], correct, requires[],
        support? { prompt?, options[{value,label}], correct, requires[] } }  // >= 2
provisionalOptions[] { id, name }             // >= 1
questions?[] { id, prompt, options[], correct, explanation, points? }
treatments[] { id, name, cat, points, value, teaching }
attachments?[] { name, url, type?, caption? }
scoring {
  correctDiagnosis, requiredInfo[], keyDds[], minWorkedDd >= 1,
  normalization?, clamps?, infoPoints?, missedHighValuePenalty?, infoWeights?, requiredTreatments?
}
disclaimer?, teachingNote?
```

Validation checks: version, required fields, unique ids for cases/investigations/dds/treatments/provisional options/questions, duplicate option values, correct values matching an option, optional `dds[].prompt` strings, optional `dds[].support` question shape (its own options/correct/requires), `requires` referencing known investigation ids, required info ids matching `info` keys, key DD ids matching `dds`, correct diagnosis present in provisional/dd lists, numeric `minWorkedDd`, clamp pairs, advanced scoring object shapes, and `requiredTreatments` references. Warnings cover missing objectives, `scoring.correctDiagnosis` missing from `dds` (which can give away the answer), external attachment URLs, unusual URLs, and large attachment sets.

`normalize()` fills defaults, arrays, `patientSnapshot`, disclaimer, teaching note, provisional options (including `other`), scoring defaults, and scrubs `info[*].html` with `sanitizeHtml()`. The scrubber removes `script`/`style`/`iframe`/`object`/`embed` elements, `on*` attributes, and `javascript:` URLs; it is intentionally small, not a full sanitizer.

## 5. Storage Adapters

| Module | Responsibility |
|---|---|
| `case-store.js` | `listAll`, `listPublished`, `listDrafts`, `getCase`, `getDraft`, `getDefaultId`, `hasId`, `isPublishedId`, `saveDraft`, `deleteDraft`, `importCase`, `exportCase`, `validate`. |
| `progress-store.js` | `load`, `save`, `clear`, `all`, `KEY`, `LEGACY_KEY`. |

Keys:

- `medcase-drafts-v1` — array of `{ case, updatedAt }` records.
- `medcase-progress-v1` — object keyed by case id.
- `medcase-simulation-v2` — legacy single-case key, migrated once.

`saveDraft()` rejects ids that collide with published cases. `importCase()` rejects duplicate ids (with optional `ignoreId` for edits) and surfaces validation errors/warnings. `exportCase()` strips `_`-prefixed UI metadata and forces the current schema version.

A future backend can replace the internals of these two adapters while leaving `app.js`, `library.js`, and `builder.js` unchanged.

## 6. Pages and Features

### `simulation.html` / `app.js` — case simulation

- Dynamic hero, pills, objectives, snapshot, complaint, and request grid.
- Request-driven reveal with HTML scrubbing at render time.
- Searchable/filterable investigation and treatment catalogues.
- Differential bucket and one-at-a-time walkthrough with silent option selection (no immediate right/wrong feedback; evaluation appears in Review). Non-provisional DDs ask what argues against them; the provisional diagnosis asks what argues for it, switching automatically when the provisional choice changes. Provisional picker with starred bucket chip. Decision checkpoints live on the treatment step, with explanations shown in Review.
- Steps are strictly sequential through **Previous** / **Continue** buttons; the old clickable step-list/sidebar step navigation was removed so learners cannot jump ahead. The progress block shows current step and percentage (step 1 = 20%, review = 100%).
- Per-case progress, print, reset/replay, toast.
- Header has exactly two actions: **Reset case** (confirm, clear this case's answers, restart at step 1) and **Exit case** (link back to `index.html`, the case library; progress is saved automatically). There is no present mode.
- Scored review with detailed tables, domain breakdowns, teaching note.

### `index.html` / `library.js` — case library (home page)

- The root URL opens the case library; all published cases and local drafts are listed.
- Cards for published cases and local drafts; badges for source and progress.
- Search by title/description/specialty/difficulty/caseCode/id.
- Specialty, difficulty, and source selects.
- Start/Continue link to `simulation.html?case=<id>`; clicking anywhere else on the card also starts/continues the case, while action buttons keep their own behavior. Draft Edit links to `builder.html?case=<id>` only when the builder is available (`file://` or localhost); on the public site the builder is not deployed.
- Backward compatibility: `library.html` redirects to `index.html` (preserving query/hash), and `index.html?case=<id>` redirects to `simulation.html?case=<id>` so old simulation links still work.
- Copy-to-draft, Export, Delete (drafts), Import JSON.
- Import validates before saving; errors shown in a validation panel.

### `builder.html` / `builder.js` — case builder

- Ten-section navigation: details, information, investigations, differentials, checkpoints, treatments, scoring, attachments, preview, export.
- Draft select, New, Import, Validate, Preview, Save, Export, Delete toolbar.
- Repeatable rows generated from model data; input values are written as `value` attributes so loaded drafts are not blank.
- Attachments embedded as data URLs (1.5 MB per file, ~3 MB draft budget).
- Preview and export require validation; export includes a manifest entry snippet.
- Local drafts only; published cases are read-only and must be copied to draft first.
- `?case=<id>` opens a local draft; published ids show a read-only explanation.

### Publishing workflow

1. Author and export JSON from the builder (or write JSON directly).
2. Save as `cases/<id>.json`.
3. Add an entry to `cases/manifest.json`.
4. Run `python tools\build-case-bundle.py`.
5. Bump the `cases/case-bundle.js?v=<number>` query in `index.html`, `simulation.html`, and `builder.html` so browsers do not keep using a cached bundle. GitHub Pages sends `max-age=600` for static files; query-versioning the bundle plus the main CSS/JS files avoids stale content after a case change.
6. Reload pages. `case-bundle.js` is generated and must not be hand-edited.

`build-case-bundle.py` validates manifest version, non-empty case list, duplicate manifest ids, missing files, case id mismatch, and case schema version.

## 7. UI/UX Design

- Design tokens in `:root` unchanged from the original app: `--bg #0b1220`, `--bg-soft #0e1728`, `--surface #142033`, `--surface-2 #19273e`, `--surface-3 #1e2e49`, `--border rgba(151,176,210,.14)`, `--border-strong rgba(151,176,210,.28)`, `--text #eaf1fb`, `--muted #9bb0cc`, `--muted-2 #7489a6`, `--accent #2dd4bf`, `--accent-2 #38bdf8`, `--accent-deep #0f766e`, `--blue #60a5fa`, `--warn #fbbf24`, `--danger #fb7185`, `--success #34d399`, radii 18px/12px, `--font` system sans, `--mono` numeric stack.
- Shared top bar with brand and "Multi-case edition" tag (tag hidden on phones). The simulation header has only **Reset case** and **Exit case** (two equal buttons on phones); the library header has no navigation actions; the local builder and 404 pages have a single **Case library** link. There is no present mode, mobile page nav row, or clickable step list.
- Case builder is local-only and excluded from the public GitHub Pages deployment.
- Library: hero, toolbar, 3-column case grid (2 columns ≤1050px, 1 column ≤640px).
- Builder: sticky toolbar and left section nav; panel area collapses to a horizontal scroll nav ≤900px; editor grids collapse to one column ≤640px.
- New components: `.page-hero`, `.library-toolbar`, `.case-grid/.case-card`, `.builder-toolbar`, `.builder-layout/.builder-nav/.builder-panel`, `.builder-section`, `.editor-grid/.editor-row`, `.validation-panel`, `.attachment-list`, `.preview-sheet/.preview-json`, `.questions-panel/.question-card`, `.pill-warn`.
- Print rules hide builder/library controls and expand all builder panels.
- Legacy CSS from an older guided version remains (`.quiz`, `.option`, `.lab-table`, `.hotspot`, `.diagnosis-card`, `.takeaway`, `.strat-bar`, `.imaging-grid`, etc.) and is unused.

## 8. Development Configuration

- **Install/run:** None. Open the HTML files in Chrome.
- **Dev server:** None configured. `file://` is the intended environment; a Python static server can be used if desired.
- **Generator:** `python tools\build-case-bundle.py` from the project root (any Python 3; stdlib only).
- **Tests:** `node --test` from the project root (Node.js built-in runner; no `package.json`, `node_modules`, or packages).
- **Environment variables/secrets:** None.
- **Git:** Repository at `D:\medcase-studio`, remote `origin` = `https://github.com/augustcoding/medcase-studio.git` (public). Push only on explicit instruction.
- **Deployment:** GitHub Pages serves the `docs/` folder on `main`. `node tools/sync-public-docs.mjs` copies only the learner-facing files (`index.html`, `simulation.html`, the `library.html` redirect, `404.html`, scripts, styles, `cases/`, `.nojekyll`) into `docs/`; `docs/cases/` is rebuilt from the manifest. `builder.html` and `builder.js` are never copied, so the builder URL shows the friendly 404 page; the builder stays usable locally from the repository, and the library hides draft Edit links on the public site. Run the sync script and `node --test` after changing public files or cases.

## 9. Verification Performed

Browser checks used the OpenCode in-app Chromium preview (no console errors observed):

- Both published cases (`pe-post-op-dyspnea` and `dka-new-onset-diabetes`) pass schema validation with zero errors and zero warnings.
- DKA optimal run (all info, glucose/β-hydroxybutyrate/VBG/BMP plus supporting tests for every worked differential, key mimics excluded with supporting tests, DKA chosen, appropriate treatments and both checkpoints): **100/100 "Excellent"** with no errors or missed items. Unsafe run: **0/100 "High-risk gaps"**.
- `simulation.html` loads the PE case dynamically: title, hero, objectives, snapshot, complaint, 5 request buttons, 5 investigation filters, 7 treatment filters.
- Optimal run (all info, troponin/ABG/ECG/CXR/CTPA, six key mimics excluded with supporting tests, PE chosen, 11 appropriate treatments): **100/100 "Excellent"**, breakdown Info 12 / Tests 30 / Differential 20 / Diagnosis 15 / Treatment 30.
- Unsafe run (core info only, low-yield tests, weak exclusions, wrong diagnosis, harmful treatments): **14/100 "High-risk gaps"**.
- Library: 1 published case renders; import of a valid minimal case creates a second card; search, specialty, difficulty, and source filters return the expected cards; start link opens the draft in the simulation with `Local draft` badge.
- Import errors: invalid JSON syntax, missing fields, and duplicate ids all produce clear validation messages.
- Builder: empty validation lists missing fields; a fully authored case validates; preview renders; export produces schema v1 JSON and a manifest entry; importing a published case id is rejected; loaded drafts populate repeatable rows after the `value` attribute fix.
- `cases/case-bundle.js` regenerated after scoring additions and contains `infoWeights`, `requiredTreatments`, and `questions`.

### Limitations of verification

- The in-app preview uses an isolated `oc-preview://<uuid>` origin that changes when a file tab is reopened, so `localStorage` persistence across a true refresh could not be verified there. Real Chrome `file://` persistence testing is still needed.
- No real-device responsive testing or accessibility audit was run.
- Screenshots could not be visually inspected in this session (image input unsupported by the model).

## 10. Known Limitations and Technical Debt

- No backend, accounts, sync, or sharing. Drafts are browser-local; JSON export is the transfer path.
- Draft attachments are data URLs and can exhaust `localStorage`; size caps are enforced in the builder UI.
- Score can saturate at 100 due to clamps and normalization.
- Custom actions and written reasoning are displayed but not scored.
- `sanitizeHtml()` is not a full sanitizer; only trusted author content should be imported.
- Published cases cannot be edited in the builder; they must be copied to a draft.
- Dead CSS from the earlier guided version remains in `styles.css`.
- Data-science leftovers (`ds_project1.py`, `test.ipnyb`, `pytorch_env\`) live in the sibling `D:\Ds_project` folder, outside this repository.
- Automated tests cover schema validation/normalization/sanitization, validation of both published case files, `computeReview()` scoring for both cases, and `progress-store.js` persistence/migration (`tests/`, run with `node --test`). There is still no linter or CI. The public GitHub Pages site excludes `builder.html`/`builder.js` from `docs/` (the repo is public, so the builder code itself is not secret and can be run locally by anyone who clones it).

## 11. Future Backend Considerations

- Replace `case-store.js` published-case reads with API calls; keep the same returned shape (`_source`, `_updatedAt` decoration).
- Replace draft storage with per-user persistence; decide whether drafts remain local-only or sync.
- Move progress to an authenticated service keyed by user + case id; keep `MedCaseProgress` interface stable.
- Add server-side schema validation and id uniqueness checks mirroring `case-schema.js`.
- Store attachments as uploaded assets with relative URLs rather than data URLs; the schema already accepts URLs and warns on external ones.
- Add editorial workflow (review/approve/publish) before cases enter the manifest.
- Add CI for the existing `node --test` suite around the schema validator, scoring function, and store adapters.

## 12. Coding Conventions

- IIFE modules, `"use strict"`, 2-space indentation, semicolons, `var`, function declarations, grouped by feature with comment banners.
- `data-*` attributes wire DOM elements to ids/keys; `is-*` classes express state.
- `esc()` before inserting user text into `innerHTML`; `MedCaseSchema.sanitizeHtml()` for authored HTML.
- CSS tokens are the single source of truth for colours/radii/shadows/fonts.
- Preserve offline `file://` operation; no framework, no network calls, no build step for normal use.
- Keep published cases, drafts, and progress separate; only the two adapter modules may touch storage.
- Update this document whenever architecture, schema, workflows, or storage decisions change.

## 13. Instructions for Future AI Agents

1. Read this file and `README.md` before making changes.
2. Do not rewrite working components unnecessarily; preserve the simulation engine, design, and original clinical content.
3. Case content belongs in `cases/*.json`, not in `app.js`.
4. After editing case JSON, rebuild `cases/case-bundle.js` with the generator.
5. Keep schema validation and store adapters consistent with any new fields.
6. Do not deploy or push to GitHub without explicit user instruction.
7. Treat all clinical content as fictional and educational; do not invent clinically inaccurate material.
