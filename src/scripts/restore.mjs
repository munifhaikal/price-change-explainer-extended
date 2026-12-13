// Restore a backup: STOP the system first, then  npm run restore -- <backup file> --yes
// The current database is kept beside it as pcx.sqlite.before-restore-<time> (nothing is lost).
import { DatabaseSync } from 'node:sqlite'
import { copyFileSync, existsSync, renameSync, rmSync } from 'node:fs'
import { databasePath, fail, flag, stamp } from './_db.mjs'

const file = process.argv.slice(2).find((a) => !a.startsWith('--'))
if (!file || !existsSync(file)) fail('give the backup file: npm run restore -- <file> --yes')
const check = new DatabaseSync(file, { readOnly: true })
const ok = Object.values(check.prepare('PRAGMA integrity_check').get())[0]
const hasSchema = check.prepare("SELECT 1 FROM sqlite_master WHERE name = 'schema_migrations'").get()
const rows = hasSchema ? check.prepare('SELECT (SELECT count(*) FROM users) users, (SELECT count(*) FROM submissions) submissions, (SELECT count(*) FROM audit_log) audit').get() : null
check.close()
if (ok !== 'ok' || !hasSchema) fail('this file is not a healthy backup of this system')
const target = databasePath()
if (!flag('yes')) {
  console.log(`Would restore ${file}\n   into ${target}\n   backup holds ${JSON.stringify(rows)}\nStop the system, then run again with --yes.`)
  process.exit(0)
}
// refuse while the server holds the database open (an exclusive lock fails then)
if (existsSync(target)) {
  try {
    // EXCLUSIVE locking mode must take the WAL index for itself: this fails while the server has the file open
    const t = new DatabaseSync(target); t.exec('PRAGMA busy_timeout = 0'); t.exec('PRAGMA locking_mode = EXCLUSIVE')
    t.exec('BEGIN EXCLUSIVE'); t.prepare('SELECT count(*) FROM schema_migrations').get(); t.exec('COMMIT'); t.close()
  } catch { fail('the database is in use. Stop the system first.') }
  const keep = `${target}.before-restore-${stamp()}`
  try { renameSync(target, keep) } catch { fail('the database is in use. Stop the system first.') }
  for (const s of ['-wal', '-shm']) if (existsSync(target + s)) rmSync(target + s)
  console.log(`current database kept as ${keep}`)
}
copyFileSync(file, target)
console.log(JSON.stringify({ restored: target, from: file, rows }, null, 2))
