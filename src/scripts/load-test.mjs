// Load test: N people use the system at the same time for a while (PR-12).
//   node scripts/load-test.mjs --url http://localhost:3000 --users 20 --seconds 60 [--password <demo password>]
// Needs a server in SAMPLE_MODE (demo accounts). Each virtual user signs in, then loops over the
// pages of their role with 0.5-2 s think time; every procurement user also asks the AI once.
// Prints p50/p95/max per request type and whether the targets are met:
// pages p95 < 1 s; AI answer (or its fallback) < 30 s.
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d }
const B = arg('url', 'http://localhost:3000')
const USERS = Number(arg('users', '20'))
const SECONDS = Number(arg('seconds', '60'))
const PW = arg('password', 'Sample-Demo-2026!')
const stats = new Map()
const errors = []
const note = (k, ms, ok) => { if (!stats.has(k)) stats.set(k, { t: [], fail: 0 }); const s = stats.get(k); s.t.push(ms); if (!ok) s.fail++ }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function user(i, accounts) {
  const acc = accounts[i % accounts.length]
  let cookie = ''
  const call = async (label, path, body) => {
    const t0 = performance.now()
    try {
      const r = await fetch(B + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', origin: B, cookie }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(40000) })
      const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0]
      const text = await r.text()
      note(label, performance.now() - t0, r.ok)
      if (!r.ok) errors.push(`${label} ${r.status}`)
      try { return JSON.parse(text) } catch { return text }
    } catch (e) { note(label, performance.now() - t0, false); errors.push(`${label} ${e.name}`); return null }
  }
  await call('sign in', '/api/auth/login', { email: acc.email, password: PW })
  const end = Date.now() + SECONDS * 1000
  let asked = false
  let products = []
  while (Date.now() < end) {
    await call('page shell', '/')
    await call('who am I', '/api/auth/me')
    if (acc.role === 'procurement') {
      if (!products.length) products = (await call('product list', '/api/procurement/products'))?.products ?? []
      const p = products[Math.floor(Math.random() * products.length)]
      if (p) {
        await call('re-costed product', `/api/procurement/products/${p.material}`)
        if (!asked) { asked = true; const e = await call('AI explanation', '/api/procurement/explain', { product: p.material }); if (e?.explanation && !e.explanation.usedAi) note('AI fell back to raw reasons', 0, true) }
      }
    } else if (acc.role === 'supplier') {
      await call('supplier items', '/api/supplier/items')
      await call('supplier history', '/api/supplier/submissions')
    } else {
      await call('approval queue', '/api/manager/queue')
    }
    await sleep(500 + Math.random() * 1500)
  }
}

const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] ?? 0 }
const accounts = [
  ...Array(10).fill({ email: 'procurement@demo.test', role: 'procurement' }),
  ...Array(5).fill({ email: 'manager@demo.test', role: 'item_manager' }),
  ...['harmoni.industrial', 'taipei.thermal', 'anggun.packaging', 'foshan.greenline', 'harmoni.industrial'].map((s) => ({ email: `${s}@demo.test`, role: 'supplier' })),
]
const t0 = Date.now()
await Promise.all(Array.from({ length: USERS }, (_, i) => sleep(i * 100).then(() => user(i, accounts))))
const rows = [...stats.entries()].map(([k, s]) => ({ request: k, count: s.t.length, failed: s.fail, p50_ms: Math.round(pct(s.t, 50)), p95_ms: Math.round(pct(s.t, 95)), max_ms: Math.round(Math.max(...s.t)) }))
console.table(rows)
const pages = [...stats.entries()].filter(([k]) => !/AI|sign in/.test(k)).flatMap(([, s]) => s.t)
const ai = stats.get('AI explanation')?.t ?? []
const summary = {
  url: B, users: USERS, seconds: Math.round((Date.now() - t0) / 1000), requests: rows.reduce((a, r) => a + r.count, 0), failed: rows.reduce((a, r) => a + r.failed, 0),
  pages_p95_ms: Math.round(pct(pages, 95)), pages_target_met: pct(pages, 95) < 1000,
  ai_calls: ai.length, ai_max_ms: Math.round(Math.max(0, ...ai)), ai_target_met: ai.every((t) => t < 30000),
  errors: [...new Set(errors)].slice(0, 10),
}
console.log(JSON.stringify(summary, null, 2))
process.exit(summary.pages_target_met && summary.ai_target_met && summary.failed === 0 ? 0 : 1)
