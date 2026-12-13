# Runbook (PR-16)

This guide is for the person who installs and runs the system. Requirement ids (PR-x) refer to the brief.

## 1. Install

### Server with Docker (recommended)

You need Docker with Compose v2 and a copy of the repository.

```bash
git clone https://github.com/munifhaikal/price-change-explainer-extended.git
cd price-change-explainer-extended
cp .env.example .env            # then edit .env (section 2)
docker compose up -d            # builds the production image and starts it
curl http://localhost:3000/api/health
```

| | |
| --- | --- |
| **Port** | Listens on `127.0.0.1:3000` only. Put a reverse proxy in front of it for HTTPS (section 2.3). |
| **Data** | The named volume `pcx-data`, mounted at `/data`: the database, AI log and backups |
| **Legacy files** | Mounted read-only at `/legacy`. Set `LEGACY_DATA_DIR` to the folder that holds the export folders, and set `EXPORTS_DIR_IN_CONTAINER=/legacy/exports` and `COMPANY_DIR_IN_CONTAINER=/legacy/company_files`. |

### Server without Docker

You need **Node.js 22.13 or later**, because the system uses Node's built-in SQLite. CI runs on Node 24.

```bash
cd src
npm ci
npm run build
npm start              # = node --env-file-if-exists=../.env .output/server/index.mjs
```

To keep it running on Linux, use a systemd unit. The process stops cleanly on SIGTERM and closes the database.

```
[Service]
WorkingDirectory=/opt/pcx/src
ExecStart=/usr/bin/node --env-file=/opt/pcx/.env .output/server/index.mjs
Restart=on-failure
User=pcx
```

### One Windows PC

Run `PriceChangeExplainerExtended-Setup-<version>.exe` from the GitHub Release. It installs per user and needs no administrator rights. A first-run page asks for:

- the OpenAI key, with a Test key button
- the two data folders, or "Use the sample data"
- the first administrator

## 2. Configure

All settings are environment variables. They are listed with defaults in [`.env.example`](../.env.example). The desktop program stores the same names in `settings.json`.

### 2.1 Required

| Setting | Meaning |
| --- | --- |
| `LLM_API_KEY` | OpenAI key. Without it the system still works and shows the comparison and raw reasons instead of an AI answer. |
| `EXPORTS_DIR`, `COMPANY_DIR` | The export folders. They are read only. |
| `LLM_MODEL` | `gpt-6-luna` (tested, see `submission/evaluation.md`). Slower models such as gpt-4.1-mini usually miss the 30 s limit and fall back to raw reasons. |
| `FIRST_ADMIN_NAME`, `FIRST_ADMIN_EMAIL`, `FIRST_ADMIN_PASSWORD` | Used once, while no administrator exists. Remove the password from `.env` after the first start. |

### 2.2 Limits

| Setting | Default |
| --- | --- |
| `AI_RATE_LIMIT_PER_HOUR` | 20 answers per user |
| `AI_DAILY_COST_CAP_USD` | 2 USD per day, Malaysia time |
| `API_RATE_LIMIT_PER_MINUTE` | 300 per IP address |
| `LOGIN_MAX_FAILURES` / `LOGIN_LOCK_MINUTES` | 5 failures / 15 minutes |
| `SESSION_HOURS` | 8 |
| `LARGE_CHANGE_PCT` | 30. Submissions that move the price more than this are flagged. |

### 2.3 HTTPS

The system does not terminate TLS itself. Put it behind a reverse proxy (nginx, Caddy, IIS ARR), then set:

| Setting | Value |
| --- | --- |
| `COOKIE_SECURE` | `true`. Session cookies are then sent only over HTTPS, and HSTS is switched on. |
| `TRUST_PROXY` | `true`, only when the proxy is yours. Rate limits then use `X-Forwarded-For`. |

Example for Caddy:

```
pcx.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

## 3. Start and stop

| | Start | Stop |
| --- | --- | --- |
| **Docker** | `docker compose up -d` | `docker compose down`. Data stays in the volume. |
| **Node** | `npm start` | Ctrl+C or SIGTERM |
| **Desktop** | Start menu | Close the black window |

**Check:** `GET /api/health` returns `status`, the database state, schema version, the last import and whether the AI is configured:

- `"ok"`: everything works
- `"degraded"`, HTTP 503: the database is down

**After a start:** the legacy import runs on start (`IMPORT_ON_START=true`). An administrator can run it again under **Administration → Import**, or with `npm run import`.

## 4. Users

| Task | How |
| --- | --- |
| Create an account | **Administration → Users → New account**: name, e-mail, role. For a supplier, also choose the company. Give the user the first password through a separate channel. They must change it at first sign-in. |
| Disable an account | **Disable**. The user is signed out at once. Nothing is deleted, because the audit trail refers to the account. |
| Unlock or reset | **Unlock** clears a lockout after failed sign-ins. **Reset password** sets a new temporary one. |
| Every administrator is locked out | On the server: `cd src && npm run create-admin -- --email you@company.com --name "Your Name"`. In Docker: `docker compose exec app node scripts/create-admin.mjs --email ...`. It asks for the password, which never goes on the command line. |
| Demonstration accounts | Created **only** with `SAMPLE_MODE=true`. Never use sample mode in production. |

## 5. Backup and restore (PR-5)

See [backup_restore.md](backup_restore.md) for details and the tested drill.

| Task | Command |
| --- | --- |
| Back up, while running | `npm run backup`. In Docker: `docker compose exec app node scripts/backup.mjs`. Schedule it daily. |
| Restore | Stop the system, run `npm run restore -- <file> --yes`, then start it again |

## 6. Rotate secrets

| Secret | How to change it |
| --- | --- |
| **OpenAI key** | Make a new key in the OpenAI dashboard, put it in `.env` (desktop: **Setup** page, as administrator), restart, then revoke the old key. Health shows `ai.configured`. |
| **Session tokens** | Force everyone to sign in again by stopping the system and running `DELETE FROM sessions;` on the database (or restoring a backup). Disabling a user deletes that user's sessions. |
| **A user's password** | **Administration → Users → Reset password** |
| **`FIRST_ADMIN_PASSWORD`** | Only used while no admin exists. Delete it from `.env` after the first start. |

There are no other secrets: no signing keys, and no database password, because SQLite is a file.

## 7. Read the logs

Logs go to the console as one JSON object per line:

```json
{"time":"2026-12-05T10:33:51.891Z","level":"info","msg":"request","requestId":"f25110c9-…","method":"GET","path":"/api/health","status":200,"ms":23,"user":7}
```

| What | How |
| --- | --- |
| See them | `docker compose logs -f app`, journald, or the desktop window |
| Find one request | Search by `requestId`. The same id is in the `X-Request-Id` response header and in audit rows. |
| Redaction | Passwords, tokens, cookies, e-mails and keys are removed before printing |
| AI calls | `logs/ai_runs.jsonl`, or `/data/logs/ai_runs.jsonl` in Docker. **Administration → AI usage** shows calls, cost today and errors. |
| Who did what | **Administration → Audit log**. **Verify chain** recomputes every hash. |

## 8. When something is down

| Symptom | What it means | What to do |
| --- | --- | --- |
| The AI answer says "The AI explanation is not available right now…" | The fallback: the comparison and reasons are still correct | Check **AI usage** for the error kind |
| `auth` | The key is wrong, revoked or out of credit | Rotate the key (section 6) |
| `model` | The key has no access to `LLM_MODEL` | Choose another model |
| `timeout` / `server` / `network` | OpenAI is slow or unreachable | Nothing. Retries and the fallback handle it. Check https://status.openai.com |
| `cost_cap` / `rate_limited` | A limit was reached | Wait, or raise `AI_DAILY_COST_CAP_USD` / `AI_RATE_LIMIT_PER_HOUR` |
| Health is `degraded`, HTTP 503, `database: down` | The database file cannot be opened | Check disk space and permissions on the data folder or volume. If the file is damaged, restore the latest backup (section 5). |
| The import failed (**Administration → Import**, red) | A required export file is missing or unreadable | The previous import stays in use. Fix the folder and press **Run import again**. |
| A supplier says an item is missing | That item is not linked to the supplier in SAP or the price lists | Check **Import → flags**. Unknown suppliers and items are listed there. |
| A user is locked out | 5 wrong passwords | Wait 15 minutes, or **Unlock** in Administration |

## 9. Upgrade

| Install | Steps |
| --- | --- |
| **Server** | `git pull`, then `docker compose up -d --build`. Migrations run on start, and the database is kept. Take a backup first. |
| **Desktop** | Run the newer installer over the old one. Data in `%APPDATA%` is kept. |
