// Developer check: import a pair of legacy folders into a scratch database and confirm the
// re-costing reproduces SAP's CS03 cost for every product (no submissions applied).
// Usage: npx tsx tools/check-recost.ts <exportsDir> <companyDir>
import { openDb, migrate, all } from '../server/db'
import { runImport } from '../server/legacy/importJob'
import { loadCostingData, costProduct } from '../server/services/costing'
import { D } from '../server/utils/money'

const [exportsDir, companyDir] = process.argv.slice(2)
if (!exportsDir || !companyDir) { console.error('usage: tsx tools/check-recost.ts <exports> <company>'); process.exit(2) }
const db = openDb(':memory:')
migrate(db)
const s = runImport(db, exportsDir, companyDir)
console.log(JSON.stringify({ ...s, checks: undefined }, null, 1))
const data = loadCostingData(db)
let bad = 0
for (const p of all(db, 'SELECT * FROM products ORDER BY material')) {
  const lines = all(db, 'SELECT material, qty, sap_unit_cost, sap_value FROM bom_lines WHERE product = ?', p.material)
  const r = costProduct(data, lines.map((l) => ({ material: l.material, qty: D(l.qty) })), p.sap_costing_date, { ignoreSubmissions: true })
  const ok = p.sap_total && r.total.eq(D(p.sap_total))
  if (!ok) bad++
  console.log(p.material, p.description, 'recost', r.total.toFixed(4), 'CS03', p.sap_total, ok ? 'MATCH' : 'MISMATCH')
  for (const l of r.lines) {
    const sl = lines.find((x) => x.material === l.material)!
    if (!l.value || !l.value.eq(D(sl.sap_value))) console.log('   line', l.material, l.unit.unitCost?.toString(), l.value?.toString(), 'vs', sl.sap_unit_cost, sl.sap_value, l.unit.issues)
  }
}
process.exit(bad ? 1 : 0)
