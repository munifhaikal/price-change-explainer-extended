// Sign-in, lockout and sessions (PR-6).
import { beforeEach, describe, expect, it } from 'vitest'
import { get, migrate, openDb, type DB } from '../../server/db'
import { changePassword, createUser, login, logout, passwordProblem, toActor, updateUser, userForToken } from '../../server/services/users'

const policy = { maxFailures: 5, lockMinutes: 15, sessionHours: 8 }
const PW = 'Correct-Horse-42!'
let db: DB
beforeEach(() => {
  db = openDb(':memory:'); migrate(db)
  createUser(db, null, { name: 'Ada Admin', email: 'ada@test.test', role: 'admin', password: PW }, { mustChange: false })
})

describe('passwords', () => {
  it('are stored as bcrypt hashes with cost 12', async () => {
    const h = String(get(db, 'SELECT password_hash FROM users')!.password_hash)
    expect(h).toMatch(/^\$2[aby]\$12\$/)
    expect(h).not.toContain(PW)
  })
  it.each(['short1!A', 'alllowercaseletters', 'Password123!', 'ada-Secret-2026'])('refuses weak password %s', (pw) => {
    expect(passwordProblem(pw, 'ada@test.test')).toBeTruthy()
  })
})

describe('sign-in', () => {
  it('gives a session token that is stored only as a hash', async () => {
    const r = await login(db, 'ada@test.test', PW, policy)
    expect(r.token.length).toBeGreaterThanOrEqual(43)
    expect(get(db, 'SELECT token_hash FROM sessions')!.token_hash).not.toBe(r.token)
    expect(userForToken(db, r.token)!.email).toBe('ada@test.test')
  })
  it('gives the same message for an unknown e-mail and a wrong password', async () => {
    await expect(login(db, 'nobody@test.test', PW, policy)).rejects.toThrow('The e-mail or password is not right.')
    await expect(login(db, 'ada@test.test', 'wrong', policy)).rejects.toThrow('The e-mail or password is not right.')
  })
  it('locks the account after 5 failures, even for the right password', async () => {
    for (let i = 0; i < 4; i++) await expect(login(db, 'ada@test.test', 'wrong', policy)).rejects.toThrow(/not right/)
    await expect(login(db, 'ada@test.test', 'wrong', policy)).rejects.toThrow(/locked/)
    await expect(login(db, 'ada@test.test', PW, policy)).rejects.toThrow(/locked/)
  })
  it('signing out ends the session', async () => {
    const r = await login(db, 'ada@test.test', PW, policy)
    logout(db, r.token, toActor(r.user))
    expect(userForToken(db, r.token)).toBeNull()
  })
  it('disabling an account signs it out at once', async () => {
    const admin = toActor(get(db, 'SELECT * FROM users')!)
    const u = createUser(db, admin, { name: 'Pat Proc', email: 'pat@test.test', role: 'procurement', password: 'Another-Good-Pw-7' })
    const r = await login(db, 'pat@test.test', 'Another-Good-Pw-7', policy)
    updateUser(db, admin, Number(u.id), { action: 'disable' })
    expect(userForToken(db, r.token)).toBeNull()
  })
  it('a new user must change the password the administrator gave', async () => {
    const admin = toActor(get(db, 'SELECT * FROM users')!)
    const u = createUser(db, admin, { name: 'Sam Sup', email: 'sam@test.test', role: 'procurement', password: 'Given-By-Admin-9' })
    expect(Number(u.must_change_password)).toBe(1)
    await changePassword(db, toActor(u), 'Given-By-Admin-9', 'My-Own-Secret-55')
    expect(Number(get(db, 'SELECT must_change_password m FROM users WHERE id = ?', u.id)!.m)).toBe(0)
  })
})
