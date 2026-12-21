# MedCase Studio — multi-case interactive medical simulation

A decision-driven medical education platform built with plain HTML, CSS, and JavaScript. No framework, dependencies, build step, backend, or network access is required for normal use.

## Run it

Open any page directly in Google Chrome:

- `index.html` — the **case library** and home page. It lists every published case and local draft; click a case card to start it.
- `simulation.html` — the case simulation. Add `?case=<case-id>` to open a specific case (for example `simulation.html?case=pe-post-op-dyspnea` or `simulation.html?case=dka-new-onset-diabetes`).
- `library.html` — redirects to `index.html`; old library links keep working.
- `builder.html` — author cases as local drafts, validate, preview, and export JSON. This page is for local authoring and is **not** published on the public site.

Everything works offline from `file://`.

## Live site

Hosted with GitHub Pages at <https://augustcoding.github.io/medcase-studio/>. The root opens the case library; `/library.html` redirects to it.

- The repository is public, so anyone with the link can open the case library and simulation.
- Only learner-facing files are published. GitHub Pages serves the `docs/` folder, which `node tools/sync-public-docs.mjs` fills from `index.html`, `simulation.html`, the `library.html` redirect, their scripts/styles, and `cases/`. **`builder.html` and `builder.js` are never copied**, so the builder URL returns the friendly `404.html` explanation instead of the editor.
- Old simulation links (`index.html?case=<id>`) redirect to `simulation.html?case=<id>` so existing bookmarks keep working.
- The builder remains available locally by opening `builder.html` from the repository. Draft cards in the library show their **Edit** link only when the builder is available (`file://` or localhost). It is not secret code — anyone who clones the public repository can run it locally — but it is not deployed or linked from the public pages.
- After changing public files or cases, run `node tools/sync-public-docs.mjs`, run `node --test`, and push to `main`; GitHub Pages republishes from `docs/`.
- Drafts and learner progress remain local to each browser. They do not sync between devices.

## Published cases

- **Sudden shortness of breath** (`pe-post-op-dyspnea`) — intermediate pulmonology/emergency case: post-operative dyspnea, risk stratification, and anticoagulation.
- **Thirst, vomiting and weight loss** (`dka-new-onset-diabetes`) — intermediate endocrinology/emergency case: new-onset diabetic ketoacidosis, high anion-gap acidosis, hypokalemia, and initial management.

## The simulation

Nothing is revealed by default. The learner makes the decisions:

1. **Chief complaint** — only the presenting complaint is visible. Request HPI, vitals, physical exam, past history, and medications as you choose. Core sections affect your score, but **Continue is always available** — you can move on without requesting everything.
2. **Investigations** — search a case-specific catalogue, filter by category, and order only what you choose. Results appear only after ordering.
3. **Differential & provisional diagnosis** — build a bucket, work through at least `scoring.minWorkedDd` possibilities with a discriminating finding, then choose a provisional diagnosis from a picker. The provisional choice is starred inside the bucket too. Each bucket diagnosis asks **what argues against it** unless it is your provisional diagnosis, in which case it asks **what argues for it**; changing the provisional swaps the question and options. Choosing an option highlights it without immediate right/wrong feedback; the evaluation appears in the Review step.
4. **Treatment plan** — search a case-specific catalogue, add or remove interventions, and add your own custom actions. Optional authored **Decision checkpoints** live here and also use silent selection with explanations deferred to Review.
5. **Review** — a scored 0–100 debrief with domain breakdowns, "did well / went wrong / missed" lists, checkpoint explanations, and a case-specific teaching note.

Steps are sequential: there is no clickable step list. Use **Continue** (and **Previous** to revisit an earlier step) at the bottom; later steps stay locked until the current step's requirement is met (for investigations, at least one test ordered; for differential, provisional diagnosis + minimum worked differentials; for treatment, at least one intervention or custom action + all authored checkpoints answered). Progress is saved per case. The case header has two actions:

- **Reset case** — clears this case's saved answers and restarts it at step 1 (asks for confirmation first).
- **Exit case** — returns to the case library; current progress is saved automatically.

Print/PDF export is available from the review step.

## Case library

- The **case library is the home page** and lists all published cases and local drafts.
- Search by title, description, specialty, difficulty, case code, or id.
- Filter by specialty, difficulty, and source (published / drafts).
- See descriptions, learning objectives, progress, and a `Local draft` badge on drafts.
- Click anywhere on a case card (or its **Start/Continue** button) to open `simulation.html?case=<id>`; drafts are playable too. The card's other buttons (Edit, Export, Delete, Copy) still perform only their own action.
- **Copy to draft** duplicates a published case for editing without altering the published original.
- **Export** downloads registry-compatible JSON.
- **Import JSON** validates schema v1, required fields, duplicate ids, and reference integrity before saving a new local draft.

## Case builder (local only)

The builder edits **local drafts only**. It cannot modify published cases. It runs locally from `builder.html` and is excluded from the public GitHub Pages deployment.

- Sectioned editor: details, request-driven information, investigations, differentials, decision checkpoints, treatments, scoring, attachments, preview, and JSON export.
- Repeatable rows for investigations, differentials (including the optional provisional support question/options for "what argues for it"), questions, and treatments; ids can be left blank and are generated from names.
- Attachments are embedded as data URLs (small files only) so they travel with exported JSON.
- **Validate** reports useful errors (missing fields, duplicate ids, invalid references, advanced JSON syntax) and warnings (external URLs, missing objectives).
- **Preview** renders a read-only case sheet and can save-and-open the case in the simulation.
- **Save draft** persists to `medcase-drafts-v1` in this browser and survives refresh.
- **Export JSON** produces a schema v1 case file plus a manifest entry for publishing.

Local drafts are private to the current browser. They are **not** shared with other users; export JSON is the path to sharing or publishing.

## Case format (schema v1)

Published cases live in `cases/<case-id>.json`; `cases/manifest.json` is the registry. Key fields:

```text
schemaVersion: "1.0.0"
id, caseCode, title, specialty, secondarySpecialty, difficulty,
estimatedMinutes, description, learningObjectives[]
patientSnapshot { ageSex, setting, arrival, triage }
chiefComplaint { quote, meta[] }
info { <id>: { label, hint, html } }
investigations[] { id, name, cat, points, value, result, interpretation, teaching }
dds[] { id, name, prompt?, options[{value,label}], correct, requires[],
        support? { prompt?, options[], correct, requires[] } }
provisionalOptions[] { id, name }
questions[] { id, prompt, options[], correct, explanation, points }
treatments[] { id, name, cat, points, value, teaching }
attachments[] { name, url, type, caption }
scoring {
  correctDiagnosis, requiredInfo[], keyDds[], minWorkedDd,
  normalization { offset, divisor }, clamps { inv, dd, tx },
  infoPoints, missedHighValuePenalty, infoWeights?, requiredTreatments[]
}
disclaimer, teachingNote
```

All case ids must be unique across published cases and local drafts. IDs may contain letters, numbers, hyphens, and underscores.

## Publishing a case

1. Validate and export the case JSON in the builder (or author a JSON file directly).
2. Save it as `cases/<case-id>.json`.
3. Add an entry to `cases/manifest.json` with `id`, `file`, `title`, `specialty`, `difficulty`, `description`, and `estimatedMinutes`.
4. Rebuild the offline bundle:

   ```text
   python tools\build-case-bundle.py
   ```

5. Reload the pages. `cases/case-bundle.js` is generated — do not edit it by hand.
6. Bump the `cases/case-bundle.js?v=<number>` query in `index.html`, `simulation.html`, and `builder.html` whenever cases change, so cached browsers fetch the new bundle.
7. Run `node tools/sync-public-docs.mjs` to update the published `docs/` folder, then `node --test`, commit, and push to `main`; GitHub Pages redeploys from `docs/`.

The generator checks the manifest schema version, missing files, duplicate ids, and id/schema mismatches. `tools/migrate-existing-case.py` documents how the original hardcoded PE case was extracted into schema v1 (`cases/_extracted.json` is the source extract).

## Tests

The zero-dependency test suite uses Node.js built-ins only (`node:test` and `node:assert/strict`) and requires no `package.json` or packages:

```text
node --test
```

It lives in `tests/` and covers `case-schema.js`, both published case files, pure scoring in `scoring.js` (including optimal and unsafe runs for each case), and learner progress persistence in `progress-store.js`. The browser app still loads `scoring.js` as a classic script, so `file://` use is unchanged.

## Storage

| Data | Key / location |
|---|---|
| Published cases | `cases/case-bundle.js` (static, generated) |
| Local drafts | `localStorage["medcase-drafts-v1"]` |
| Learner progress | `localStorage["medcase-progress-v1"]`, keyed by case id |
| Legacy progress | `medcase-simulation-v2` is migrated once into the new progress key |

Published cases, drafts, and progress are deliberately separate. `case-store.js` and `progress-store.js` are the only modules that touch storage, so a future backend can replace them without changing the simulation or UI.

## Limitations

- No backend, accounts, sync, or sharing. Drafts are local to one browser; exported JSON is the transfer mechanism.
- `file://` pages have origin-dependent `localStorage` in some embedded previews; use real Chrome for persistence checks.
- Attachments embedded as data URLs count against browser storage limits; keep them small.
- Score can saturate at 100 because domain subscores and final normalization are clamped.
- Custom actions and written reasoning are shown in the review but not scored.
- `case-schema.js` uses a small HTML scrubber (not a full sanitizer) for authored content; only use trusted case authors.
- Content is fictional and educational only. It must not be used for clinical decision-making; clinical accuracy requires educator review.

> Educational simulation only.
