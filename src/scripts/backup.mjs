// Back up the database while the system runs: npm run backup [-- --out <folder>] [--keep 14]
// Uses SQLite's VACUUM INTO (a consistent copy even with users signed in), then checks the copy.
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { arg, audit, databasePath, fail, stamp } from './_db.mjs'

const src = databasePath()
if (!existsSync(src)) fail(`no database at ${src}`)
const outDir = resolve(arg('out', join(dirname(src), 'backups')))
const keep = Number(arg('keep', '14'))
mkdirSync(outDir, { recursive: true })
const target = join(outDir, `pcx-${stamp()}.sqlite`)
const db = new DatabaseSync(src)
db.exec('PRAGMA busy_timeout = 5000')
db.prepare('VACUUM INTO ?').run(target)
const copy = new DatabaseSync(target, { readOnly: true })
const ok = copy.prepare('PRAGMA integrity_check').get()
const counts = Object.fromEntries(['users', 'submissions', 'audit_log', 'products'].map((t) => [t, copy.prepare(`SELECT count(*) n FROM ${t}`).get().n]))
copy.close()
if (Object.values(ok)[0] !== 'ok') { rmSync(target); fail('the backup copy failed its integrity check and was deleted') }
audit(db, 'backup_created', 'database', null, { new: { file: target.replace(/.*[\\/]/, ''), ...counts } })
db.close()
// keep the newest N backups
const old = readdirSync(outDir).filter((f) => /^pcx-\d{8}T\d{6}\.sqlite$/.test(f)).sort().reverse().slice(keep)
for (const f of old) rmSync(join(outDir, f))
console.log(JSON.stringify({ backup: target, bytes: statSync(target).size, integrity: 'ok', rows: counts, removedOld: old.length }, null, 2))
