# Data protection (PR-17)

The system handles business data (prices and reasons) and a small amount of personal data: the people who sign in. Malaysia's **Personal Data Protection Act 2010 (PDPA)** applies, as amended in 2024.

## What personal data is kept, and why

| Data | Whose | Why it is needed | Where |
| --- | --- | --- | --- |
| Name, work e-mail | Every account holder: supplier staff, item managers, procurement, administrators | Sign-in. Showing who submitted or approved a price. | `users` |
| Password | Account holders | Sign-in | `users.password_hash`. Only a bcrypt hash (cost 12) is stored, never the password. |
| Session | Account holders | Staying signed in | `sessions`. Only a SHA-256 of the token. Deleted at expiry (8 h) or sign-out. |
| Who did what, and when, plus IP address | Account holders | The audit trail the business needs (PR-4) | `audit_log` |
| Supplier company name and SAP vendor code | Companies, not people | Linking prices to suppliers | `suppliers` |

The minimum is collected:

- **Not collected:** phone numbers, addresses, job titles, bank details or ID numbers. The supplier form asks for a price and a reason only.
- **No marketing, profiling or tracking:** no analytics, no third-party scripts, no cookies apart from the session cookie.

## Retention

| Data | Kept for | Then |
| --- | --- | --- |
| Sessions | 8 hours, or until sign-out | Deleted automatically |
| Accounts of people who leave | Disabled at once, so they can no longer sign in | Name and e-mail are kept while the audit rows that refer to them must be kept. After that, the administrator replaces them with "former user <id>" (see the improvement plan). |
| Submissions, approvals, audit log | **7 years**, the period Malaysian law requires accounting and pricing records to be kept (Companies Act 2016, s. 245) | Archived from the backup, then removed |
| `logs/ai_runs.jsonl` | 12 months | Holds product data and supplier reasons, no personal data. Rotate or delete older files. |
| Backups | 14 copies, rotated by the backup script | Older copies are deleted |
| Console logs | However long the host keeps them (for example Docker log rotation) | Passwords, tokens, cookies and e-mails are redacted before printing |

## PDPA points

1. **Notice and choice:** the sign-in page links to a privacy notice. The administrator states the purpose (price submissions and approvals) when creating supplier accounts. Supplier staff use work e-mails given by their employer under the supply contract.
2. **Disclosure:** personal data is not sent to the AI. The AI receives item numbers, prices, supplier **company** names and reason texts only (`server/ai/explain.ts`, `buildPayload`). A test checks that the payload holds no password or token. Nothing is shared with other third parties.
3. **Security:**
   - hashed passwords
   - httpOnly, sameSite=strict session cookies (`secure` over HTTPS)
   - lockout after failed sign-ins
   - role checks on every route, so a supplier never receives another supplier's data
   - security headers and CSP
   - an append-only audit log
   - backups
4. **Retention:** stated above.
5. **Data integrity:** users can change their own password. An administrator corrects names and e-mails on request.
6. **Access:** a person can ask the administrator for their data. Their account, submissions and audit rows can be listed from the database.
7. **Data breach notification (2024 amendment):** if personal data may have leaked, notify the Personal Data Protection Commissioner within 72 hours, and the people affected without undue delay. The audit log and request IDs help establish what was accessed.
8. **Cross-border transfer:** the OpenAI API may process data outside Malaysia. Only business data is sent (point 2). If the company's policy forbids even that, leave `LLM_API_KEY` empty. The system then shows the computed comparison and raw reasons without AI.
9. **Data Protection Officer (2024 amendment):** the company appoints one if its processing meets the Commissioner's thresholds. For a supplier portal of this size, this is the company's existing DPO, if it has one.

## Simulated

E-mail is simulated: notifications appear on the page (`notifications` table) instead. When real e-mail is added, send only the subject and a link, not prices or reasons.
