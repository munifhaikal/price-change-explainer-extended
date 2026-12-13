# Developing

## Requirements

- **Node.js 22.13 or later.** The app uses Node's built-in `node:sqlite`. It was developed on Node 26, and CI and Docker use Node 24.
- npm 10 or later.
- Optional: Docker, and Inno Setup 6 for building the Windows installer.

## First run

```powershell
git clone https://github.com/munifhaikal/price-change-explainer-extended.git
cd price-change-explainer-extended
copy .env.example .env      # set LLM_API_KEY (or "stub"), SAMPLE_MODE=true for the sample data
cd src
npm ci
npm run dev                 # http://localhost:3000, hot reload
```

With `SAMPLE_MODE=true` and no folders set, the app imports `../sample_data` and creates the demo accounts. The password is `Sample-Demo-2026!`. The full legacy data is not in the repository. Point `EXPORTS_DIR` and `COMPANY_DIR` at your copy.

## Commands (run in `src/`)

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` then `npm start` | Production build and start (reads `../.env`) |
| `npm test` | Unit tests (vitest), then a build and the Playwright end-to-end tests |
| `npm run test:unit` | Unit tests only (about 10 s) |
| `npm run test:e2e` | Build, then the e2e tests against the built server, using the sample data, a throw-away database and the stand-in AI. On Windows without Playwright's Chromium, set `PW_CHANNEL=msedge`. |
| `npm run lint`, `npm run typecheck` | ESLint (`@nuxt/eslint`), vue-tsc |
| `npm run import` | Run the legacy import job |
| `npm run backup`, `npm run restore -- <file> --yes`, `npm run create-admin -- --email …` | Operator scripts (see `docs/runbook.md`) |
| `npm run load-test -- --url http://localhost:3000` | 20-user load test (needs `SAMPLE_MODE`) |
| `npx tsx tools/check-recost.ts <exports> <company>` | Checks that re-costing reproduces CS03 line by line |
| `npx tsx --env-file=../.env tools/evaluate.ts` | The AI evaluation (`submission/evaluation.md`). Real key, about USD 0.05. |

## Layout

```
.env.example        settings (copy to .env)
prompts/            versioned AI prompts (explain_v1.md)
sample_data/        small cut of the legacy files for tests and demos
logs/               ai_runs.jsonl (every AI call)
docs/               runbook, backup/restore drill, load test, security, data protection, diagram
submission/         cost estimate, evaluation (+ eval/ raw results)
installer/          Windows launcher, build script, Inno Setup script, icon
.github/workflows/  ci.yml (lint, typecheck, tests, build, audit, Docker), release.yml (installer on v* tags)
compose.yaml        includes src/docker-compose.yml
src/                the Nuxt project
  app/              pages, layout, components, composables
  server/api/       routes (one file per route and method)
  server/services/  business logic (no HTTP), so it can be tested directly
  server/legacy/    file readers and the import job
  server/ai/        AI client, payload, checker, fallback
  server/db/        SQLite and migrations
  scripts/          operator scripts
  tests/unit, tests/e2e
  tools/            developer tools (re-cost check, evaluation)
```

## Rules for changes

- **Money:**
  - Use `D()` from `server/utils/money.ts` (decimal.js). Never use JavaScript numbers for money.
  - Store money as decimal text plus a currency.
- **Dates:**
  - Use `todayKL()`, because effective dates are Malaysia calendar dates.
  - Timestamps are `nowIso()` (UTC).
- **Schema changes:** add a new file in `server/db/migrations/` and register it. Never edit an applied migration.
- **New routes:**
  - Call `requireActor(event, …roles)` first.
  - Parse input with a zod schema through `parseBody` or `parseQuery`.
  - Wrap the handler with `wrap()`, so errors become plain messages.
- **Changes of state:** write an `audit()` row.
- **Prompts:** to change one, add `explain_v2.md` and bump `PROMPT_VERSION`. Keep the old file for the record.
- **The legacy system:** never connect to it or write to it. Read the exported files only.

## Release

1. Bump `version` in `src/package.json`.
2. Commit, then `git tag v1.0.1 && git push --tags`.
3. `release.yml` tests the code, builds the installer, smoke-tests the packaged app and attaches the installer to a GitHub Release.

To build the installer locally:

```powershell
cd src; npm run build; cd ..
node installer/build.mjs
& "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe" /DAppVersion=1.0.0 installer\setup.iss
```
