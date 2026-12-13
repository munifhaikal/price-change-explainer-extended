# Price Change Explainer Extended

A production-ready supplier price system for Randicor Epic Sdn Bhd:

1. **Suppliers** submit new prices through a web page, with a required reason.
2. The **item manager** approves or rejects each one.
3. **Procurement** sees any product re-costed with the approved prices and compared with SAP's cost today and last year's BOM, with an AI answer that explains which items changed and why. Every reason is traced to its supplier and date.

The system never touches SAP. It reads SAP's export files and writes an update file that the item manager enters into SAP.

- Author: Munif Haikal
- Built with Nuxt 4.7 on **Node.js 22.13 or later** (CI and Docker: Node 24). Licence: MIT.

## Quick start (Windows, one step)

1. Download **`PriceChangeExplainerExtended-Setup-<version>.exe`** from the [latest release](https://github.com/munifhaikal/price-change-explainer-extended/releases/latest) and run it. If Windows shows "Windows protected your PC", click **More info**, then **Run anyway**.
2. Open **Price Change Explainer Extended** from the Start menu. On the setup page paste your own OpenAI API key and press **Test key**, keep **Use the sample data** ticked, and create the first administrator.
3. Sign in as your administrator, or with one of the [test accounts](#test-accounts-sample-mode-only) to see the supplier, item manager and procurement pages.

Nothing else is needed: no Node.js, Docker or administrator rights. More detail: [Try it](#try-it).

## Which scenario fits you?

This is **Scenario 2**: the company changes how it collects prices. Suppliers use a submission page and must give a reason.

If your company is **not ready to roll out a new system**, use [Price Change Explainer](https://github.com/munifhaikal/price-change-explainer) (Scenario 1). It explains price changes from the existing SAP exports and Excel price lists, with no change to how anyone works.

## Demo video

https://github.com/user-attachments/assets/3a0d79f3-d420-42f6-abf4-a0e5b6e24803

## Problem

When a product costs more than last year, distributors and customers ask why. Today:

- Suppliers e-mail price lists.
- The item manager copies each price, and the reason if one is given, into an Excel price list.
- Procurement answers each "why?" by hand: download the BOM from SAP, compare it with last year's `Old Product Bom` sheet, find the changed items, then read the remarks in each item's price list. That is over an hour per question.

About a third of the 2026 price steps have a blank, dash or vague remark, so often there is no reason to find.

This system fixes the source:

- Every price arrives with a reason, checked when it is entered.
- Every approval is recorded.
- The explanation is ready in about 20 seconds.

## What it does

### Built and working

| Page | Who | What |
| --- | --- | --- |
| Sign-in | everyone | Roles: supplier, item manager, procurement, administrator. Lockout after 5 failures. Users must change the password an administrator gave them. Includes a privacy notice. |
| Submit a price | supplier | Only the items this supplier supplies, with the latest price pre-filled. Fields: price, currency, per 1/100/1000, effective date, **required reason**. Checked on the page and again on the server. Vague ("price increase") or instruction-like reasons are refused in plain words. Double submits are prevented. |
| My submissions | supplier | Every submission with its reason and status: waiting, approved (in effect / from date), rejected with the manager's reason, withdrawn, in SAP. Nothing is overwritten. |
| Approval queue | item manager | Flagged items first: change over 30%, currency changed, supplier not in SAP, no earlier price. Shows old and new price, change % and the reason. **Approve**, or **Reject** with a reason. |
| SAP export | item manager | Approved prices as `SAP_PRICE_UPDATE_*.csv` in SAP's format, then "mark entered in SAP". The next import confirms them. |
| Procurement | procurement (also item manager, admin) | Choose a product and a re-cost date, and optionally preview pending prices. Shows three totals (last year, SAP today, re-costed) and item rows with their share of the change, per-supplier prices, every price change with its reason, verdict and source. **Explain with AI** gives an answer within 30 s, with a progress bar, and every citation is checked. |
| Administration | administrator | Users (create, disable, unlock, reset), import (run again, flags), audit log (filter, verify the hash chain), AI usage (calls, cost today, errors). |
| Setup | desktop program, first start | AI key with **Test key** (Save stays disabled until the key works), two folder pickers with checks or "Use the sample data", the first administrator. |

**Behind the pages:**

- An import job that can be run again reads the exports and company files read only. Unknown suppliers and items are flagged, never dropped.
- The re-costing **reproduces SAP CS03 exactly for all 12 products, line by line**, before any submission is applied. See [ARCHITECTURE.md](ARCHITECTURE.md) for SAP's rule.
- Exact decimal money with its currency. An append-only audit log with a hash chain. On-page notifications.
- Plus: backup and restore scripts, Docker, CI, a Windows installer and a runbook.

### Simulated (allowed by the brief)

| Thing | How it is simulated |
| --- | --- |
| E-mail | Notifications appear on the page (*Notifications* in the menu) |
| Writing to SAP | The SAP update file; the item manager types it in |
| HTTPS | Documented reverse proxy, plus `COOKIE_SECURE=true` |
| Cloud hosting | Docker compose; the cost estimate gives VM options |
| Single sign-on | Not built: own accounts |

### Designed only

The roll-out and process changes in the improvement plan below.

## Try it

### Windows (one PC)

1. Download `PriceChangeExplainerExtended-Setup-<version>.exe` from [Releases](https://github.com/munifhaikal/price-change-explainer-extended/releases) and run it. No administrator rights are needed.
2. Start it from the Start menu. A black window opens and the browser shows the system at `http://127.0.0.1:47321`. **Closing the window stops the system.**
3. On the setup page:
   - paste your OpenAI key and press **Test key**
   - tick **Use the sample data**, or choose the SAP export folder and the company files folder
   - create your administrator
4. Data is kept in `%APPDATA%\PriceChangeExplainerExtended`. Uninstalling asks "Also remove my data?".

### Server (production build)

```bash
cp .env.example .env     # set LLM_API_KEY, folders, FIRST_ADMIN_*
docker compose up -d     # builds and starts the production image on 127.0.0.1:3000
```

Without Docker:

```bash
cd src && npm ci && npm run build && npm start
```

`npm start` runs `node --env-file-if-exists=../.env .output/server/index.mjs`. Health is at `/api/health`. Full guide: [docs/runbook.md](docs/runbook.md).

### Test accounts (sample mode only)

With `SAMPLE_MODE=true` (or "Use the sample data") the system imports [sample_data/](sample_data/) and creates demonstration accounts. All use the password `Sample-Demo-2026!`.

| Account | Role |
| --- | --- |
| `harmoni.industrial@demo.test`, `taipei.thermal@demo.test`, `anggun.packaging@demo.test` | Suppliers known to SAP |
| `foshan.greenline@demo.test` | A supplier SAP does **not** know (flagged) |
| `manager@demo.test` | Item manager |
| `procurement@demo.test` | Procurement |

The administrator is the one you create. A normal installation has **no** default or shared password. The demo accounts and demo password exist only in sample mode.

## Architecture

![Architecture](docs/architecture.png)

[ARCHITECTURE.md](ARCHITECTURE.md) covers:

- how the system stays in step with SAP without writing to it
- which files it reads
- SAP's costing rule
- the database, time zone rules and the AI flow

## Production readiness (PR-1 to PR-17)

| ID | How it is met | Evidence |
| --- | --- | --- |
| PR-1 Deployment | One command: `docker compose up -d` (Dockerfile, compose), or `npm run build && npm start`. A production build, not the dev server. All settings from environment variables ([.env.example](.env.example)). Node.js 22.13+ stated. | [runbook §1](docs/runbook.md), CI Docker job |
| PR-2 Health and logs | `/api/health` reports the app, database, schema, last import and AI (503 when degraded). JSON logs to the console with a request ID (`X-Request-Id`). Clean start and stop: migrations on start, database closed on SIGTERM. | [runbook §3, §7](docs/runbook.md) |
| PR-3 Data | SQLite with numbered migrations, on a volume (`/data`) or in `%APPDATA%`. Prices are exact decimal text plus currency, calculated with decimal.js. Effective dates are Malaysia calendar dates (Asia/Kuala_Lumpur); timestamps are UTC. | [ARCHITECTURE.md](ARCHITECTURE.md#the-database) |
| PR-4 Audit trail | Login (and failures), submission, withdrawal, approval, rejection, price change, user changes, imports, exports and settings: who, what, when, old and new value, reason. Triggers refuse UPDATE and DELETE. A SHA-256 hash chain, with a Verify button. | `tests/unit/workflow.test.ts` "audit trail" |
| PR-5 Backup | `npm run backup` (VACUUM INTO while running, integrity check), `npm run restore` (refuses while running, keeps the old file). Drill: a submission before the backup is back after the restore. | [docs/backup_restore.md](docs/backup_restore.md) |
| PR-6 Accounts | Four roles. bcrypt cost 12. httpOnly, sameSite=strict cookie, `secure` with HTTPS. Lockout after 5 failures plus a sign-in rate limit. The admin creates, disables and unlocks accounts. No default password. | `tests/unit/auth.test.ts`, [docs/security.md](docs/security.md) |
| PR-7 Access control | `requireActor(event, roles)` on every route. Supplier queries are scoped to their own company; another supplier's submission returns 404. | `workflow.test.ts` "permissions", e2e "supplier cannot open manager pages" |
| PR-8 Workflow | Pending → approved / rejected (with reason) → in effect on its date (→ in SAP). Idempotency key plus one pending price per supplier, item and date. Over 30% (`LARGE_CHANGE_PCT`) is flagged. Suppliers see the status. | `workflow.test.ts` "approval flow" |
| PR-9 Legacy link | Import job (on start, admin page, `npm run import`), read only, run again with stable ids. SAP update file. Unknown suppliers and items flagged (`import_flags`), never dropped. | [ARCHITECTURE.md](ARCHITECTURE.md#the-legacy-system) |
| PR-10 Validation | zod on every body and query, then business rules. Vue escapes all output (no `v-html`), and the CSV export is safe against formula injection. 64 KB body limit, JSON only. | `tests/unit/validation.test.ts` |
| PR-11 Hardening | CSP with nonce, nosniff, no framing, no-referrer, HSTS over HTTPS. API rate limit. Secrets and e-mails redacted from logs; the key never reaches the browser. **`npm audit --omit=dev`: 0 vulnerabilities.** | [docs/security.md](docs/security.md) |
| PR-12 AI controls | Server only, with a 28 s deadline, retries and a fallback without AI. 20 per user per hour and US$2 per day. Versioned prompt ([prompts/explain_v1.md](prompts/explain_v1.md)). Only the changed items' fields are sent. Every citation is checked against the data, and the verdict is set by code. Every call is logged (`ai_calls`, [logs/ai_runs.jsonl](logs/ai_runs.jsonl)). | `tests/unit/ai.test.ts`, [evaluation](submission/evaluation.md) |
| PR-13 Tests and CI | 58 unit tests: re-costing against CS03, validation, permissions, approval flow, audit, AI checks and fallback, sign-in. 5 Playwright e2e tests: the main journey, phone layout, access, wrong password. `npm test` runs both. GitHub Actions: lint, type check, tests, build, e2e, audit, Docker. | [.github/workflows/ci.yml](.github/workflows/ci.yml) |
| PR-14 Usability | Phone first, with a phone e2e test (no sideways scrolling). Keyboard: skip link, visible focus. Labelled fields with plain-language errors linked by `aria-describedby`. Loading, empty and failure states. AA contrast colours. English. | `tests/e2e/phone.spec.ts` |
| PR-15 Capacity | 20 users for 60 s: 2,879 requests, 0 failed, **page p95 35 ms**. AI answers under 30 s, with a progress bar and timer, or the fallback. | [docs/load_test.md](docs/load_test.md) |
| PR-16 Runbook | Install, configure, start and stop, users, backup and restore, rotating secrets, logs, AI or database down, upgrade | [docs/runbook.md](docs/runbook.md) |
| PR-17 Data protection | Only name and work e-mail are kept. Retention stated (sessions 8 h, records 7 years). PDPA points, including the 2024 amendments. No personal data sent to the AI. Privacy notice page. | [docs/data_protection.md](docs/data_protection.md) |

## Example

**Product:** 200012 SLOW COOKER 3.5L, re-costed for 31 Dec 2026 with one approved submission and one pending submission previewed.

| Total | MYR |
| --- | --- |
| Last year (Old BOM) | 66.2678 |
| SAP today (CS03, reproduced exactly) | 71.3584 |
| Re-costed, with S1 and the pending S2 | 71.4355 |

Up 5.1677 MYR (7.8%) on last year, and 0.0771 MYR on SAP.

**Answer (gpt-6-luna, 17.3 s, US$0.0031).** The summary names the biggest rises already in SAP (100018 AIR FRYER BASKET, 100009 INNER POT, 100017 HEATING ELEMENT), then the two changes since SAP. Item by item, every reason is quoted with its source:

- **100027 TRIAC BTA16:** *explained* by **S1**, "Silicon wafer shortage: our chip cost rose 5% in November 2026." (NINGBO SUNRISE METAL CO LTD, effective 2026-12-15, approved)
- **100048 THERMAL PASTE:** **S2**, "Silicone oil base price up 7% from our chemical supplier.", marked **not approved yet**. The older remarks are "price up" (vague) and blank.
- **100016 NICKEL PLATED PLUG PIN:** *no reason recorded*. Two suppliers wrote "Cost up across the board" (vague) and one left it blank. The rejected submission S3 is not used.

All 45 citations passed the checker. The verdicts shown are set by code. The model itself called 100027 "partly explained", because the April change had no reason; the code's rule counts suppliers, and that supplier has a reason.

Full run: `logs/ai_runs.jsonl`, tag `evaluation run2 Q3 gpt-6-luna`.

## Time saved

### One "why did this product's price change?" question

The example is 200010 INDUCTION COOKER 2000W: 15 items, 14 changed.

| Step | Before (min) | After (min) |
| --- | --- | --- |
| 1. Download the new BOM and costs from SAP | 5 | 0 (imported automatically from the export files) |
| 2. Compare with last year's Old Product Bom sheet | 15 | 0.5 (choose the product and press Show; computed in 0.03 s, p50 26 ms measured) |
| 3. Find the items that changed and their share | 10 | 0 (on the page) |
| 4. Open each changed item's price list and read the reasons (14 × 3 min) | 42 | 0.25 (AI answer: 14.7 s average, measured) |
| 5. Write the answer with sources | 10 | 5 (read and check the cited answer) |
| **Total** | **82** | **5.75** |

**Time saved per question: about 76 minutes (93%).**

### The item manager, per supplier price change

| Step | Before (min) | After (min) |
| --- | --- | --- |
| Read the supplier's e-mail and find the item and price | 3 | 0 (the submission arrives in the queue) |
| Ask the supplier for a missing reason (about 1 in 3 e-mails) | 3 (average) | 0 (the reason is required and checked) |
| Update the Excel price list, with the remark | 4 | 0 |
| Check the price and reason, then approve or reject | 1 | 1.5 (the queue shows old, new, % and flags) |
| Enter the price in SAP | 2 | 1.5 (typed from the SAP update file; several prices per file) |
| **Total per submission** | **13** | **3** |

**Time saved per submission: about 10 minutes (77%).**

The supplier spends about 3 minutes per submission instead of writing an e-mail, which is about the same.

### Assumptions

- **"Before"** minutes are my estimates of the manual steps in the brief.
- **"After"** machine times are measured on the built system (load test and evaluation logs).
- Reading and checking the AI answer (5 min), and the item manager's 1.5 min per check, are estimates.
- 100 submissions in a price round save about 17 hours of item-manager time. 20 questions a month save about 25 hours of procurement time.

## Cost estimate

| Item | Cost |
| --- | --- |
| One AI answer | **US$0.0026** (10,167 input and 3,169 output tokens at gpt-6-luna prices, average of the evaluation run) |
| AI per month | About **US$0.25**; US$1.05 in a busy month. Hard cap US$2 per day. |
| Hosting, small VM | US$6 to 12 per month |
| Hosting, on-premises | US$0 |

Details: [submission/cost_estimate.md](submission/cost_estimate.md).

## Evaluation

Ten questions on three products **never used during development**. They include:

- blank reasons
- vague reasons
- four suppliers on one item
- an approved, a pending and a rejected supplier submission
- prompt injection, both with the defences on and against the model alone

| | gpt-6-luna (chosen) | gpt-5.6-luna | gpt-4.1-mini |
| --- | --- | --- | --- |
| Answered within 28 s | **5 / 5** | 4 / 5 | 2 / 5 |
| Correct reasons found | **108 / 108** | 108 / 108 | 61 / 63 (Q1, Q2 only) |
| Made up, raw → shown | 0 → 0 | 0 → 0 | 3 → 0 |
| Item verdicts right as shown | 50 / 50 | 50 / 50 | 32 / 32 |
| Time / cost per answer | 14.7 s / US$0.0026 | 21.5 s / US$0.0054 | 23.0 s / US$0.0064 |

Neither luna model followed the injected instruction. Every error is explained in [submission/evaluation.md](submission/evaluation.md), including a first run that I re-did because my test submissions were set up wrongly. One gap the evaluation found is fixed: the fallback answer now warns about instruction-like text.

## Security

Summary: [docs/security.md](docs/security.md).

- bcrypt passwords, lockout and rate limits
- httpOnly, sameSite session cookies
- a role check on every route
- zod validation
- CSP and security headers
- redacted logs
- an append-only audit log
- the AI receives no personal data
- `npm audit --omit=dev`: 0 vulnerabilities

## Assumptions, risks and where not to trust the AI

### Assumptions

- SAP costs a BOM as described in ARCHITECTURE.md. This is worked out from CS03 and reproduces it exactly, but a future SAP change, such as a new costing variant, could break it. The re-costing shows "does NOT reproduce" in red if that happens.
- An approved price is SAP's next price for that supplier from its effective date. The SAP export rounds prices to 2 decimals.
- Supplier accounts are per company. One person's account acts for that company.
- Exchange rates come from the latest SAP export (TCURR). A submission in a currency SAP has no rate for is flagged, and its change cannot be measured.

### Risks

| Risk | How it is reduced |
| --- | --- |
| The item manager approves but never enters the price in SAP | "Approved, not yet in SAP" stays visible until the next import confirms it |
| Suppliers write thin reasons that pass the checks | The item manager can reject with a reason. The AI shows the supplier's own words, so a thin reason stays visible as thin. |
| One server, one SQLite file | Daily backups and a restore drill. Moving to PostgreSQL is in the plan. |
| Sign-in is slow when 20 people sign in in the same 2 seconds (about 8 s) | Pages stay fast during it. Fix in the plan below. |

### Where the AI answer should not be trusted

- **It only knows what was written.** A cited reason is the supplier's claim, not a verified fact: "copper up 6%" is not checked against the LME.
- **Themes and summary wording** are the model's words. The citations and the verdict per item are checked by code; the prose is not.
- **When the data is flagged** (price conflict, supplier not in SAP, exchange-rate-only change), read the flags. The AI may describe them loosely.
- **Pending prices in a preview** are marked "NOT approved yet". Never pass them on as final.

## Improvement plan

### The prototype

| Weakness | Next step |
| --- | --- |
| Single SQLite file and server | PostgreSQL behind the same migration system, for two servers and point-in-time backups |
| Sign-in bursts (bcrypt on one core) | Move password checks to worker threads, or argon2 with a native module |
| No real e-mail | Send notifications by e-mail, with a link only and no prices in the e-mail body |
| Former users | Anonymise their name and e-mail after the retention period while keeping their audit rows |
| SAP stays a manual step | If IT allows it later, a supported SAP import (for example an IDoc or LSMW file in SAP's own upload format) instead of typing. Still no database access. |
| Reasons are free text | Add a reason code (raw material, labour, duty, freight, exchange rate, discount, other) next to the text, so themes are exact |

### Rolling it out to real suppliers and keeping SAP in step

1. **First, 1 month:** a pilot with the 5 largest suppliers by spend and one item manager.
   - Create accounts, send a 1-page guide, and run it next to e-mail for one price round.
   - Measure: share of submissions with a valid reason, approval time, and errors found when entering into SAP.
2. **Suppliers who will not use the page:** the item manager submits on their behalf.
   - *Planned:* a "submitted by item manager for supplier X" option, with the e-mail attached as the source.
   - Every price still goes through one queue with a reason, and the page becomes the only way a price reaches SAP.
3. **Who approves:** the item manager, for changes up to the limit.
   - *Planned:* changes over 30%, or above a value threshold, need a second approval from the procurement manager (four-eyes).
4. **Who enters the price in SAP:** the item manager, from the update file, in the same week.
   - The next import confirms it, and an "approved more than 7 days, not in SAP" list goes to the item manager every week.
5. **Then, months 2 to 3:** all suppliers. Procurement uses the explanation page for every customer question.

| | |
| --- | --- |
| **Effort** | About 3 to 4 weeks of development for the planned items, plus 1 day per pilot supplier for onboarding |
| **Cost** | Hosting US$6 to 12 per month. AI under US$2 per month. |
| **Who changes** | Suppliers (a page instead of e-mail). The item manager (a queue instead of Excel). Procurement (reads answers instead of building them). IT (runs a small server). |
| **Main risks** | Supplier refusal (on-behalf submissions). Prices skipped in SAP (the weekly not-in-SAP list). The item manager seeing it as extra work (it removes the Excel step and the reason-chasing, and the time table above shows the saving). |

## Repository layout

| Path | Contents |
| --- | --- |
| `src/` | The Nuxt project: `package.json` and lock file, Dockerfile, compose, tests |
| `prompts/` | Versioned prompts |
| `sample_data/` | Sample of the legacy files |
| `logs/` | AI run log |
| `docs/` | Runbook, diagram, drills, security, data protection, demo script |
| `submission/` | Cost estimate, evaluation and raw results |
| `installer/` | Windows installer |
| `.github/workflows/` | CI and release |

How to develop: [DEVELOPING.md](DEVELOPING.md).

## AI assistance
I used AI tools to assist my work on this project. I used Claude to help with planning, tracking progress and writing documentation. I used Antigravity as a coding assistant during development. I then used Claude again to help review the full flow and suggest fixes and improvements.

## License

[MIT](LICENSE)
