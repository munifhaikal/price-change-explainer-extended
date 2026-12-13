# Load test (PR-15)

Command: `node scripts/load-test.mjs --url <server> --users 20 --seconds 60`.

## Setup

| | |
| --- | --- |
| **Users** | 20 at once: 10 procurement, 5 item managers, 5 suppliers. They start 0.1 s apart. |
| **What each user does** | Signs in, then loops over the pages of their role with 0.5 to 2 s think time. Every procurement user also asks for one AI answer. |
| **Server** | The built server (`node .output/server/index.mjs`) on a Windows 11 laptop, Node 26, sample data |
| **AI** | The built-in stand-in AI with an **8 s delay**, which is about what the real model takes on these sample products (the real gpt-6-luna timings, 12 to 17 s, are in [submission/evaluation.md](../submission/evaluation.md)). This tests whether the server stays responsive while 10 answers are waiting, without spending money. |
| **Rate limit** | The API limit (300 per minute per IP) was raised for the test, because all 20 users came from one IP address. In real use each user has their own. |

## Result, 5 December 2026

| Request | Count | Failed | p50 ms | p95 ms | max ms |
| --- | --- | --- | --- | --- | --- |
| sign in | 20 | 0 | 8509 | 9178 | 9286 |
| page shell | 868 | 0 | 3 | 20 | 2233 |
| who am I | 868 | 0 | 2 | 6 | 107 |
| product list | 10 | 0 | 252 | 260 | 260 |
| re-costed product | 392 | 0 | 26 | 51 | 364 |
| approval queue | 241 | 0 | 2 | 26 | 265 |
| supplier items | 235 | 0 | 10 | 37 | 306 |
| supplier history | 235 | 0 | 2 | 27 | 362 |
| AI explanation | 10 | 0 | 8186 | 8280 | 8280 |

```json
{ "users": 20, "seconds": 71, "requests": 2879, "failed": 0,
  "pages_p95_ms": 35, "pages_target_met": true,
  "ai_calls": 10, "ai_max_ms": 8280, "ai_target_met": true }
```

- **Pages: p95 35 ms**, well under the 1 s target.
- **AI:** every answer finished in under 30 s. While answers were waiting, the progress bar and timer showed on the page.

## What the test found and changed

On the first run, 20 sign-ins within 2 seconds stopped the whole server for up to 8.8 s, and 3 page requests failed. The cause: bcrypt (cost 12) ran synchronously, so each check blocked the event loop.

I changed sign-in and password change to the asynchronous bcrypt calls, which hand control back between rounds. On the second run (the table above):

- no request failed
- pages kept their speed (p95 35 ms)
- the worst page wait fell from 8.8 s to 2.2 s

**Sign-in itself still takes about 8.5 s when 20 people sign in in the same 2 seconds**, because the 20 password checks share one CPU core. One sign-in on an idle server takes about 0.3 s. A burst like this is unusual: people sign in over the morning, and sessions last 8 hours.

To make bursts faster, the password checks could run in worker threads, or move to argon2 with a native module (see the improvement plan in the README).

The same change also fixed a timing leak. A sign-in with an unknown e-mail was checked against a cost-4 dummy hash, so it answered faster than a wrong password and could reveal which e-mails exist. The dummy hash now uses cost 12, like real hashes.
