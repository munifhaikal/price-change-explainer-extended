# Backup and restore

## How to back up

The database is one SQLite file. A backup can run while people use the system:

```powershell
cd src
npm run backup
```

The script makes a consistent copy with SQLite's `VACUUM INTO`, checks the copy with `PRAGMA integrity_check`, writes a `backup_created` row to the audit log and keeps the newest 14 copies.

| Option | Default | Meaning |
| --- | --- | --- |
| `--out <folder>` | `backups` next to the database | Where the copies go |
| `--keep <n>` | 14 | How many copies to keep |

For a server, run it on a schedule:

- **Windows:** Task Scheduler, `npm run backup` daily
- **Linux:** cron, `0 2 * * * cd /app && node scripts/backup.mjs --out /backups`

Copy the backup folder to another machine or disk as well.

The desktop program keeps its database in `%APPDATA%\PriceChangeExplainerExtended\pcx.sqlite`. Back up that file in the same way: set `DESKTOP_MODE=true` before running the script.

## How to restore

1. Stop the system: close the program window, or `docker compose down`.
2. See what the backup holds. Without `--yes`, the script only reports its contents:
   ```powershell
   npm run restore -- <backup file>
   ```
3. Restore:
   ```powershell
   npm run restore -- <backup file> --yes
   ```
4. Start the system again.

The script checks that the file is a healthy backup of this system. It refuses to run while the system has the database open. The current database is not deleted: it is kept beside the restored one as `pcx.sqlite.before-restore-<time>`.

## Drill, 5 December 2026 (built server, sample data)

Steps: submit a price, back up while running, submit a second price, restore, then check that only the first price is there.

```
## 1. Start, submit a price (BEFORE the backup)
S1
## 2. Back up while the system runs
{ "backup": "<data>/backups/pcx-20261205T103607.sqlite", "bytes": 323584, "integrity": "ok",
  "rows": { "users": 6, "submissions": 1, "audit_log": 9, "products": 3 }, "removedOld": 0 }
## 3. Submit another price (AFTER the backup)
S2
## 4. Restore while the system runs
Error: the database is in use. Stop the system first.
## 5. Stop, restore
current database kept as <data>/pcx.sqlite.before-restore-20261205T103611
{ "restored": "<data>/pcx.sqlite", "from": "<data>/backups/pcx-20261205T103607.sqlite",
  "rows": { "users": 6, "submissions": 1, "audit": 9 } }
## 6. Start again, list the supplier's submissions
[["S1","100008","Before backup: resin price up 5%"]]
health: ok db: up
```

**Result:**

- S1, made before the backup, is back.
- S2, made after the backup, is not, as expected. It is still in the kept `before-restore` file if anyone needs it.
- The system started normally on the restored database.

Step 4 is from a re-run after I tightened the "in use" check. In the first run the script stopped with a Windows file-lock error and changed nothing.
