# Architecture

![Architecture and data flow](docs/architecture.png)

The diagram's source is [docs/architecture.html](docs/architecture.html). It is rendered to PNG with Playwright.

## The legacy system

| Rule | How the system keeps it |
| --- | --- |
| **Never connect to SAP or its database** | There is no database driver for SAP and no network address for it anywhere in the code. The import job opens files only. |
| **Read the exports only** | Folders come from `EXPORTS_DIR` and `COMPANY_DIR`. Each file is checked before reading: .csv, .txt or .xlsx only, at most 20 MB, and never opened for writing. |
| **Stay in step without writing to SAP** | 1. Approved prices go into `SAP_PRICE_UPDATE_<time>.csv` on the item manager's *SAP export* page. The file uses SAP's own format: `;` separators, decimal comma, dd.mm.yyyy dates, zero-padded codes, and is safe against CSV injection.<br>2. The item manager enters those prices in SAP and marks the file "entered in SAP".<br>3. The next SAP export contains them. When the import job sees an approved submission's price in SAP's price conditions, it marks that submission `in SAP`.<br>4. Anything not entered stays visible as "approved, not yet in SAP". |
| **Unknown suppliers and items** | A supplier or item SAP does not know is imported and flagged (`import_flags`), never dropped. Examples are a price-list supplier missing from LFA1, or a BOM component missing from MARA. These suppliers do not count in SAP's costing: SAP has no price for them. |

## Files read

| File | Used for |
| --- | --- |
| `SAP_EXPORT_BOM.csv` | Product structure: components and quantities |
| `SAP_EXPORT_COSTED_BOM.csv` (CS03) | Today's SAP cost per line and per product, and the costing date (2026-12-01). The re-costing must reproduce it. |
| `SAP_EXPORT_PRICE_CONDITIONS.csv` | Vendor price records with validity dates (shown as `P<id>`) |
| `SE16_MARA.txt`, `SE16_LFA1.txt`, `SE16_TCURR.txt` | Items, vendors, exchange rates |
| `Old Product Bom/*.xlsx` | Last year's cost per line (dated 2025-12-31) |
| `price_lists/*.xlsx` | Each supplier's price history with the item manager's remarks (`L<id>`). Yellow rows are offers with no reply yet. Rows dated after the costing date are next year's quotes and are reference only. |

## How SAP costs a BOM (worked out from CS03, reproduced exactly)

1. **Unit cost of an item:** the average, over the item's vendors, of each vendor's latest price-condition record valid on the costing date. Each price is divided by its price unit (1, 100 or 1000) and converted to MYR with the latest TCURR rate on or before that date. Vendors not in LFA1 do not count.
2. **Rounding:**
   - The unit cost is rounded to 5 decimals, half up.
   - The line value is quantity × unit cost, rounded to 4 decimals the way SAP's binary floating point does it. For example, 1 × 2.00005 shows 2.0000.
3. **Exported prices:** SAP's export rounds prices to 2 decimals. Where the supplier's unrounded quote in the price list belongs to the same record (same supplier, currency and unit, dated inside the record's validity, rounding to SAP's price), the unrounded quote is used. When the two disagree, SAP wins and the conflict is shown.

This reproduces every line of all 12 products in CS03. The developer check is `tools/check-recost.ts`, and the automated test is `tests/unit/recost.test.ts` (sample data). Only after that check passes are approved submissions applied, from their effective date.

## Inside the system

The system is one Nuxt 4 project (`src/`):

- **Pages** (`app/pages`): an SPA rendered in the browser.
- **API** (`server/api`): Nitro server routes.
- **Server code:**

| Folder | What it holds |
| --- | --- |
| `server/legacy/` | File readers (our own .xlsx reader, the SAP report parser), supplier matching, the remark judge, the import job |
| `server/services/` | Business logic: accounts, submissions and approval, the SAP export, costing, comparison, audit |
| `server/ai/` | OpenAI client (deadline, retries, error kinds), payload builder, citation checker, fallback |
| `server/middleware/` | Request ID and logging, security headers and CSP nonce, rate limits, origin check, body size, session loading |
| `server/db/` | SQLite (`node:sqlite`, built into Node.js 22.13+) and numbered migrations |
| `scripts/` | Backup, restore, create-admin, import, load test |
| `tests/` | vitest unit tests and Playwright end-to-end tests |

## The database

- **What it is:** one SQLite file. WAL mode, foreign keys on, migrations recorded in `schema_migrations`.
- **Money:** stored as exact decimal text with a currency column, and calculated with decimal.js, never with floating point. The one deliberate exception is SAP's line rounding, which copies SAP.
- **Times:** stored as UTC ISO-8601.
- **Effective dates:** calendar dates in **Malaysia time (Asia/Kuala_Lumpur, UTC+8)**. A price with effective date D applies to a re-costing on day D or later. "Today" is today in Kuala Lumpur.

| Tables | Content |
| --- | --- |
| `items`, `suppliers`, `supplier_items`, `products`, `bom_lines`, `old_bom_lines`, `fx_rates`, `sap_price_conditions`, `legacy_quotes`, `import_flags`, `import_runs` | Imported data. A re-import replaces the data and keeps stable ids. |
| `users`, `sessions` | Accounts and sign-ins. Only the SHA-256 of each session token is stored. |
| `submissions` | Supplier prices. Never deleted or overwritten: status moves pending → approved / rejected / withdrawn. |
| `sap_exports` | Each SAP update file, with its content |
| `notifications` | On-page notifications, standing in for e-mail |
| `audit_log` | Append-only: database triggers refuse UPDATE and DELETE, and each row carries the SHA-256 of the one before it (Administration → Audit log → Verify) |
| `ai_calls` | One row per AI call: tokens, cost, time, outcome |

## An AI answer, step by step

1. Procurement chooses a product and a re-cost date. The server computes the comparison in code: totals, item changes, shares, and the price changes per supplier with their reasons and verdicts.
2. The server checks the limits: 20 answers per user per hour, and USD 2 per day by default.
3. **Only the changed items** are sent, with:
   - their numbers
   - supplier names
   - each price change's id (`L…` or `S…`), date, direction and reason text, wrapped as data
   - the code's verdict on each reason (`reason`, `vague`, `none`, `suspicious`, `no change`)

   E-mails, users and unchanged items are never sent.
4. The prompt is versioned: `prompts/explain_v1.md`. The answer must follow a strict JSON schema. The call has a 28 s deadline that includes the retries, and retries on time-outs, 429 and 5xx errors.
5. **The checker** keeps a citation only if:
   - its id exists
   - it belongs to that item
   - its quote is the reason's own words
   - its reason status is `reason`

   The item verdict (explained, partly explained, no reason recorded) is then computed by code from the citations that survived. A summary that contradicts the computed direction is withheld.
6. **On any failure** (no key, time-out, rejected key, bad JSON, rate limit, cost cap), the page shows the computed comparison with every recorded reason, and says why the AI was not used.
7. **Logging:** each call goes into `ai_calls` and `logs/ai_runs.jsonl` with input, output, tokens, time, cost and the checker's verdicts.

## Two ways to run it

| | Server (Docker or Node) | Windows desktop program |
| --- | --- | --- |
| **Start** | `docker compose up -d`, or `npm start` | Start menu → node.exe + `launcher.mjs` |
| **Settings** | Environment variables / `.env` | Setup page on first start → `%APPDATA%\PriceChangeExplainerExtended\settings.json`. Environment variables still win. |
| **Listens on** | `PORT` (behind a reverse proxy for HTTPS) | 127.0.0.1 only, port 47321 (or a free one) |
| **Data** | Volume `/data` | `%APPDATA%\PriceChangeExplainerExtended` |
| **First admin** | `FIRST_ADMIN_*` or `npm run create-admin` | Setup page. It works only from this PC and only until setup is done. |
