# Cost estimate

## AI

| | |
| --- | --- |
| **Model** | `gpt-6-luna` (OpenAI), reasoning effort "low" |
| **Price** | US$0.10 per 1M input tokens, US$0.50 per 1M output tokens (output includes hidden reasoning). Read from the OpenAI pricing page (standard tier) on 2026-12-05. |
| **Measured** | 5 gpt-6-luna answers in the evaluation run 2 (`logs/ai_runs.jsonl`, tag `evaluation run2`) |

| Per answer | Average |
| --- | --- |
| Input tokens | 10,167 (only the product's changed items, their suppliers, price changes and reasons) |
| Output tokens | 3,169 |
| Time | 14.7 s |
| **Cost** | 10,167 × 0.10 / 1M + 3,169 × 0.50 / 1M = US$0.0010 + US$0.0016 = **US$0.0026 (about 0.012 RM)** |

Check against the log: the 5 answers cost US$0.0130 in total, which is US$0.0026 each. The whole evaluation (two runs, three models, 30 calls) cost about US$0.09. The cached-input discount is not counted, so the real bill can only be lower.

### Per month

| Volume | Answers per month | Cost |
| --- | --- | --- |
| Usual: 12 products, about 6 questions per product per month (distributors plus procurement's own checks) | 72 to 90 | **about US$0.20 to 0.25** |
| Busy price round, or a 50-product catalogue | 400 | **about US$1.05** |
| Hard limit (`AI_DAILY_COST_CAP_USD`, default) | | US$2 per day, about US$60 per month at most |

The per-user limit (20 answers per hour) stops a runaway script long before the daily cap.

## Hosting (simulated; the brief allows simulating cloud hosting)

| Option | What | Cost per month |
| --- | --- | --- |
| On-premises | The company's existing Windows or Linux server, or one office PC with the desktop installer | US$0 extra (staff time to run backups) |
| Small cloud VM | 1 vCPU, 1 to 2 GB RAM, 20 GB disk (for example a basic droplet or Lightsail instance), Docker, Caddy for HTTPS | about US$6 to 12 |
| Backups off the machine | Object storage for the daily SQLite copies (a few MB each) | under US$1 |
| Domain and TLS | Existing company domain; Let's Encrypt certificate via Caddy | US$0 |

The load test (20 users at once, page p95 35 ms) ran on a laptop, so the smallest VM is enough.

## People (one-off and running)

| Item | Effort |
| --- | --- |
| Set-up: install, accounts for suppliers, first import | about 1 day for IT or the item manager |
| Supplier onboarding: invitation, a 1-page guide, the first submission | about 15 minutes per supplier |
| Running: daily backup check, monthly `npm audit` and updates | about 1 hour per month |

## Total

About **US$7 to 13 per month** in the cloud (US$0 to 1 on-premises), plus about 1 hour per month of IT time. The time saved is in the README: about 70 minutes of procurement time per question, minus about 2 minutes of item-manager time per submission.
