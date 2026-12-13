// Create (or re-enable) an administrator from the command line, e.g. when every admin is locked out:
//   npm run create-admin -- --email you@company.com --name "Your Name"
// The password is asked for interactively (never on the command line) or read from ADMIN_PASSWORD.
import { DatabaseSync } from 'node:sqlite'
import { createInterface } from 'node:readline/promises'
import { existsSync } from 'node:fs'
import { arg, audit, databasePath, fail } from './_db.mjs'

let bcrypt
// bcryptjs: from node_modules (source checkout), else the copy bundled with the built server (Docker, installer)
for (const spec of ['bcryptjs', new URL('../.output/server/node_modules/bcryptjs/index.js', import.meta.url).href, new URL('../server/node_modules/bcryptjs/index.js', import.meta.url).href]) {
  try { bcrypt = (await import(spec)).default; break } catch { /* try the next place */ }
}
if (!bcrypt) fail('bcryptjs not found')
const email = arg('email'); const name = arg('name', 'Administrator')
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail('give --email')
let password = process.env.ADMIN_PASSWORD
if (!password) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  password = await rl.question('New password (12+ characters, mix of letters, digits, symbols): ')
  rl.close()
}
const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length
if (password.length < 12 || classes < 3) fail('the password is not strong enough')
const path = databasePath()
if (!existsSync(path)) fail(`no database at ${path}; start the system once first`)
const db = new DatabaseSync(path)
db.exec('PRAGMA busy_timeout = 5000')
const hash = bcrypt.hashSync(password, 12)
const now = new Date().toISOString()
const existing = db.prepare('SELECT id, role FROM users WHERE email = ?').get(email)
db.exec('BEGIN IMMEDIATE')
let id
if (existing) {
  if (existing.role !== 'admin') { db.exec('ROLLBACK'); fail('that e-mail belongs to a non-admin account') }
  db.prepare('UPDATE users SET password_hash = ?, disabled = 0, failed_logins = 0, locked_until = NULL, must_change_password = 0 WHERE id = ?').run(hash, existing.id)
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.id)
  id = existing.id
  audit(db, 'user_reset_by_operator', 'user', id, { reason: 'create-admin script' })
} else {
  id = db.prepare(`INSERT INTO users (email, name, role, supplier_id, password_hash, must_change_password, is_demo, created_at, created_by)
    VALUES (?, ?, 'admin', NULL, ?, 0, 0, ?, NULL)`).run(email, name, hash, now).lastInsertRowid
  audit(db, 'user_created', 'user', id, { new: { role: 'admin', by: 'create-admin script' } })
}
db.exec('COMMIT')
db.close()
console.log(`${existing ? 'Reset and re-enabled' : 'Created'} administrator ${email} (id ${id}).`)
