# Security (PR-6, PR-7, PR-10, PR-11)

## Dependency audit

`npm audit --omit=dev` on 5 December 2026:

```
found 0 vulnerabilities
```

Production dependencies: nuxt 4.7.1, vue, vue-router, zod 4, decimal.js, bcryptjs, fflate and fast-xml-parser. The last two are for our own .xlsx reader. I dropped exceljs because its dependency tree carried audit findings.

Two `overrides` in `src/package.json` lift transitive build-time packages to fixed versions:

| Override | Pulled in by | Fixes |
| --- | --- | --- |
| `tar ^8.1.3` | `@vercel/nft` (via nitropack) | A high-severity advisory |
| `minimatch ^11.0.10` | `archiver` → `readdir-glob` | GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4 (moderate) |

CI runs `npm audit --omit=dev --audit-level=high` on every push.

## Controls and where they are

| Control | Where | Tested by |
| --- | --- | --- |
| **Passwords:** bcrypt cost 12, at least 12 characters with 3 character classes, no e-mail name or common passwords | `server/services/users.ts` | `tests/unit/auth.test.ts` |
| **No default or shared password.** The first admin comes from setup or `FIRST_ADMIN_*`. New accounts must change the password the admin gave them. Demo accounts only exist in `SAMPLE_MODE`. | `services/bootstrap.ts`, `users.ts` | auth test |
| **Lockout** after 5 failures for 15 min. The same message for an unknown e-mail and a wrong password. The same bcrypt cost for both, so timing reveals nothing. | `users.ts` | auth test |
| **Sign-in rate limit:** 20 per 10 min per IP | `api/auth/login.post.ts` | |
| **Sessions:** 256-bit random token in an httpOnly, sameSite=strict cookie, `secure` when `COOKIE_SECURE=true`. Only its SHA-256 is stored. 8 h expiry. Deleted on sign-out or when the account is disabled. | `api/auth/login.post.ts`, `users.ts` | auth test |
| **Role check on every route** (`requireActor(event, …roles)`). Suppliers are scoped to their own `supplier_id` in every query. Another supplier's submission returns 404, not 403. | `server/api/**`, `services/submissions.ts` | `workflow.test.ts` "permissions", e2e |
| **Validation:** zod schema on every body and query, then business rules. JSON only, at most 64 KB, chunked bodies refused. | `utils/app.ts`, `middleware/00.request.ts` | `validation.test.ts` |
| **Output encoding:** Vue escapes all text (no `v-html` anywhere). The SAP export defuses `= + - @` cells. | `services/submissions.ts` `csvCell` | validation test |
| **Security headers:** CSP with a per-request nonce (`default-src 'self'`, no inline scripts without the nonce, `frame-ancestors 'none'`, `object-src 'none'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, HSTS over HTTPS | `middleware/00.request.ts`, `plugins/01.csp.ts` | smoke test (headers checked on the built server) |
| **Cross-site requests:** a POST from another origin is refused (403) | `middleware/00.request.ts` | desktop smoke test |
| **API rate limit:** 300 per minute per IP | `middleware/00.request.ts`, `utils/rateLimit.ts` | |
| **No secrets or personal data in logs:** keys named password, token, cookie, e-mail, key or secret are redacted. The startup log only says whether the AI key is set. The key is never sent to the browser; the setup page shows it masked. | `utils/logger.ts`, `api/setup/status.get.ts` | |
| **Audit log:** append-only (database triggers) with a hash chain | `db/migrations/001_init.ts`, `services/core.ts` | `workflow.test.ts` "audit trail" |
| **Prompt injection:** supplier text is wrapped as data. Instruction-like text is refused at submission and labelled `suspicious` (never a reason) on import. The checker accepts only real citations. | `legacy/remarks.ts`, `ai/explain.ts`, `prompts/explain_v1.md` | `ai.test.ts`, evaluation Q9 and Q10 |
| **Legacy system untouched:** the import opens files read only. There is no SAP connection anywhere. | `server/legacy/*` | |
| **Desktop setup** works only from 127.0.0.1, only in desktop mode, and only until setup is done (later: admin only) | `utils/local.ts`, `api/setup/*` | desktop smoke test |
| **Container** runs as user `node`, read-only root filesystem, `no-new-privileges`, port bound to 127.0.0.1 | `src/Dockerfile`, `src/docker-compose.yml` | Docker smoke test |
