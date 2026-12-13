/**
 * Accounts and sessions (PR-6). Passwords are hashed with bcrypt (cost 12). Sessions are random
 * 256-bit tokens; only their SHA-256 is stored. Failed sign-ins lock the account for a while
 * after a set number of attempts. There is no default or shared password: the first
 * administrator comes from the setup pop-up or from FIRST_ADMIN_* settings chosen by the
 * operator, and new users must change the password the administrator gave them.
 */
import bcrypt from 'bcryptjs'
import { createHash, randomBytes } from 'node:crypto'
import { all, get, run, tx, type DB, type Row } from '../db'
import { nowIso } from '../utils/dates'
import { AppError, ROLES, audit, forbidden, notFound, requireRole, type Actor, type RequestMeta, type Role } from './core'

const BCRYPT_COST = 12
// same cost as real hashes, so an unknown e-mail takes as long as a wrong password (no probing)
let dummyHash: string | null = null
const DUMMY = () => (dummyHash ??= bcrypt.hashSync('timing-equaliser-not-a-password', BCRYPT_COST))

export interface LoginPolicy { maxFailures: number; lockMinutes: number; sessionHours: number }

export function passwordProblem(pw: string, email?: string): string | null {
  if (pw.length < 12) return 'Use at least 12 characters.'
  if (pw.length > 200) return 'Use at most 200 characters.'
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length
  if (classes < 3) return 'Mix at least three of: lower case, upper case, digits and symbols.'
  if (email && pw.toLowerCase().includes(email.split('@')[0]!.toLowerCase())) return 'Do not use your e-mail name in the password.'
  if (/^(password|passw0rd|123456|qwerty|letmein|welcome|admin)/i.test(pw)) return 'This password is too easy to guess.'
  return null
}

export function hashPassword(pw: string): string {
  return bcrypt.hashSync(pw, BCRYPT_COST)
}

export function toActor(u: Row): Actor {
  return { id: Number(u.id), role: u.role as Role, supplierId: u.supplier_id === null ? null : Number(u.supplier_id), name: u.name }
}

export function publicUser(u: Row) {
  return {
    id: Number(u.id), name: u.name, email: u.email, role: u.role, supplierId: u.supplier_id, supplierName: u.supplier_name ?? null,
    disabled: !!u.disabled, locked: !!(u.locked_until && u.locked_until > nowIso()), mustChangePassword: !!u.must_change_password,
    isDemo: !!u.is_demo, createdAt: u.created_at, lastLoginAt: u.last_login_at,
  }
}

const sha = (t: string) => createHash('sha256').update(t).digest('hex')

export interface LoginResult { token: string; user: Row; expiresAt: string }

/** Async: the bcrypt check yields to the event loop, so many sign-ins at once do not stall other requests. */
export async function login(db: DB, email: string, password: string, policy: LoginPolicy, meta: RequestMeta = {}): Promise<LoginResult> {
  const generic = new AppError(401, 'The e-mail or password is not right.', 'bad_credentials')
  const u = get(db, 'SELECT * FROM users WHERE email = ?', email.trim())
  if (!u) {
    await bcrypt.compare(password, DUMMY()) // same time as a real check, so e-mails cannot be probed
    audit(db, null, 'login_failed', 'user', null, { reason: 'unknown account' }, meta)
    throw generic
  }
  const now = nowIso()
  if (u.locked_until && u.locked_until > now) {
    audit(db, toActor(u), 'login_blocked', 'user', u.id, { reason: 'account locked' }, meta)
    throw new AppError(423, `This account is locked after too many failed attempts. Try again after ${new Date(u.locked_until).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', hour: '2-digit', minute: '2-digit' })} (Malaysia time), or ask an administrator to unlock it.`, 'locked')
  }
  const passwordOk = await bcrypt.compare(password, u.password_hash)
  if (!passwordOk) {
    // read again after the await: other attempts may have run meanwhile
    const failures = Number(get(db, 'SELECT failed_logins FROM users WHERE id = ?', u.id)!.failed_logins) + 1
    const lock = failures >= policy.maxFailures ? new Date(Date.now() + policy.lockMinutes * 60000).toISOString() : null
    run(db, 'UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?', lock ? 0 : failures, lock, u.id)
    audit(db, toActor(u), lock ? 'account_locked' : 'login_failed', 'user', u.id, { reason: lock ? `${failures} failed attempts` : 'wrong password' }, meta)
    if (lock) throw new AppError(423, `Too many failed attempts. The account is locked for ${policy.lockMinutes} minutes.`, 'locked')
    throw generic
  }
  if (u.disabled) {
    audit(db, toActor(u), 'login_blocked', 'user', u.id, { reason: 'account disabled' }, meta)
    throw new AppError(403, 'This account has been disabled. Ask an administrator.', 'disabled')
  }
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + policy.sessionHours * 3600000).toISOString()
  tx(db, () => {
    run(db, 'INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)', sha(token), u.id, now, expiresAt, now)
    run(db, 'UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = ? WHERE id = ?', now, u.id)
    run(db, 'DELETE FROM sessions WHERE expires_at < ?', now)
    audit(db, toActor(u), 'login', 'user', u.id, {}, meta)
  })
  return { token, user: u, expiresAt }
}

export function userForToken(db: DB, token: string | undefined | null): Row | null {
  if (!token || token.length > 100) return null
  const now = nowIso()
  const row = get(db, `SELECT u.*, s.name AS supplier_name, ses.token_hash, ses.last_seen_at AS session_seen FROM sessions ses JOIN users u ON u.id = ses.user_id
    LEFT JOIN suppliers s ON s.id = u.supplier_id WHERE ses.token_hash = ? AND ses.expires_at > ?`, sha(token), now)
  if (!row || row.disabled) return null
  return row
}

export function touchSession(db: DB, token: string): void {
  run(db, 'UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?', nowIso(), sha(token))
}

export function logout(db: DB, token: string, actor: Actor | null, meta: RequestMeta = {}): void {
  run(db, 'DELETE FROM sessions WHERE token_hash = ?', sha(token))
  if (actor) audit(db, actor, 'logout', 'user', actor.id, {}, meta)
}

export async function changePassword(db: DB, actor: Actor, current: string, next: string, meta: RequestMeta = {}): Promise<void> {
  const u = get(db, 'SELECT * FROM users WHERE id = ?', actor.id)
  if (!u) throw notFound()
  if (!(await bcrypt.compare(current, u.password_hash))) throw new AppError(400, 'Your current password is not right.', 'bad_password')
  const problem = passwordProblem(next, u.email)
  if (problem) throw new AppError(400, problem, 'weak_password')
  if (await bcrypt.compare(next, u.password_hash)) throw new AppError(400, 'Choose a password different from the current one.', 'same_password')
  const newHash = await bcrypt.hash(next, BCRYPT_COST)
  tx(db, () => {
    run(db, 'UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', newHash, actor.id)
    audit(db, actor, 'password_changed', 'user', actor.id, {}, meta)
  })
}

export interface NewUser { name: string; email: string; role: Role; supplierId?: number | null; password: string }

export function createUser(db: DB, actor: Actor | null, input: NewUser, opts: { mustChange?: boolean; isDemo?: boolean } = {}, meta: RequestMeta = {}): Row {
  if (actor) requireRole(actor, 'admin')
  if (!ROLES.includes(input.role)) throw new AppError(400, 'Unknown role.')
  const problem = passwordProblem(input.password, input.email)
  if (problem && !opts.isDemo) throw new AppError(400, `Password: ${problem}`, 'weak_password')
  if (input.role === 'supplier') {
    if (!input.supplierId || !get(db, 'SELECT 1 FROM suppliers WHERE id = ?', input.supplierId)) throw new AppError(400, 'Choose the supplier this account belongs to.')
  } else input.supplierId = null
  if (get(db, 'SELECT 1 FROM users WHERE email = ?', input.email)) throw new AppError(409, 'An account with this e-mail already exists.', 'duplicate')
  return tx(db, () => {
    const id = run(db, `INSERT INTO users (email, name, role, supplier_id, password_hash, must_change_password, is_demo, created_at, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, input.email.trim(), input.name.trim(), input.role, input.supplierId ?? null,
    hashPassword(input.password), opts.mustChange === false ? 0 : 1, opts.isDemo ? 1 : 0, nowIso(), actor?.id ?? null).lastInsertRowid
    audit(db, actor, 'user_created', 'user', id, { new: { role: input.role, supplierId: input.supplierId ?? null, demo: !!opts.isDemo } }, meta)
    return get(db, 'SELECT * FROM users WHERE id = ?', id)!
  })
}

export function listUsers(db: DB, actor: Actor) {
  requireRole(actor, 'admin')
  return all(db, `SELECT u.*, s.name AS supplier_name FROM users u LEFT JOIN suppliers s ON s.id = u.supplier_id ORDER BY u.role, u.name`).map(publicUser)
}

export type UserChange = { action: 'disable' | 'enable' | 'unlock' | 'reset_password'; password?: string; reason?: string }

export function updateUser(db: DB, actor: Actor, userId: number, change: UserChange, meta: RequestMeta = {}) {
  requireRole(actor, 'admin')
  const u = get(db, 'SELECT * FROM users WHERE id = ?', userId)
  if (!u) throw notFound('No such account.')
  if (u.id === actor.id && change.action === 'disable') throw forbidden('You cannot disable your own account.')
  if (change.action === 'disable' && u.role === 'admin') {
    const admins = get(db, `SELECT count(*) n FROM users WHERE role = 'admin' AND disabled = 0`)!.n
    if (Number(admins) <= 1) throw forbidden('This is the last active administrator.')
  }
  tx(db, () => {
    if (change.action === 'disable') {
      run(db, 'UPDATE users SET disabled = 1 WHERE id = ?', userId)
      run(db, 'DELETE FROM sessions WHERE user_id = ?', userId) // signed out at once
    } else if (change.action === 'enable') {
      run(db, 'UPDATE users SET disabled = 0 WHERE id = ?', userId)
    } else if (change.action === 'unlock') {
      run(db, 'UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?', userId)
    } else if (change.action === 'reset_password') {
      const problem = passwordProblem(change.password ?? '', u.email)
      if (problem) throw new AppError(400, `Password: ${problem}`, 'weak_password')
      run(db, 'UPDATE users SET password_hash = ?, must_change_password = 1, failed_logins = 0, locked_until = NULL WHERE id = ?', hashPassword(change.password!), userId)
      run(db, 'DELETE FROM sessions WHERE user_id = ?', userId)
    }
    audit(db, actor, `user_${change.action}`, 'user', userId, { old: { disabled: !!u.disabled }, reason: change.reason ?? null }, meta)
  })
  return publicUser(get(db, 'SELECT u.*, s.name AS supplier_name FROM users u LEFT JOIN suppliers s ON s.id = u.supplier_id WHERE u.id = ?', userId)!)
}

export function hasAdmin(db: DB): boolean {
  return !!get(db, `SELECT 1 FROM users WHERE role = 'admin' LIMIT 1`)
}
