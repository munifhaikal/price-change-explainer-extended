/**
 * The legacy import job (PR-9). Reads the SAP export files and the company's Excel files
 * READ ONLY, links them (products -> BOM lines -> items -> suppliers -> price history) and
 * writes them into this system's own database. It is safe to run again: rows are upserted
 * by their natural keys, nothing is duplicated, and every run is recorded in import_runs.
 * A supplier or item that SAP does not know is kept and flagged, never dropped.
 *
 * The legacy database is never touched: this job only reads files.
 */
import { basename } from 'node:path'
import { all, get, run, tx, type DB } from '../db'
import { D, dstr, type Decimal } from '../utils/money'
import { nowIso } from '../utils/dates'
import { listFiles } from './files'
import { nameKey } from './normalize'
import { materialTotal, readOldBom, type OldBom } from './oldBom'
import { readPriceList, type PriceList, type Quote } from './priceLists'
import { loadSap, type SapData } from './sapTables'
import { SupplierMatcher } from './suppliers'

export interface Flag { kind: string; message: string; material?: string | null; source?: string | null }

export interface ImportSummary {
  runId: number
  costingDate: string | null
  products: number
  items: number
  suppliers: number
  suppliersNotInSap: number
  quotes: number
  nextYearQuotes: number
  flags: number
  flagKinds: Record<string, number>
  reconciled: number
  checks: { product: string; sapTotal: string | null; oldTotal: string | null }[]
}

export class ImportError extends Error {}

function src(s: { file: string; sheet: string; row: number }): string {
  return s.sheet ? `${s.file} / ${s.sheet} / row ${s.row}` : `${s.file} line ${s.row}`
}

export interface LinkedData {
  sap: SapData
  priceLists: Map<string, PriceList>
  oldBoms: Map<string, OldBom>
  flags: Flag[]
}

/** Read and link everything, exactly as Scenario 1 does, before writing anything. */
export function readLegacy(exportsDir: string, companyDir: string): LinkedData {
  const sap = loadSap(exportsDir)
  const flags: Flag[] = sap.issues.map((m) => ({ kind: 'export_issue', message: m }))
  if (!sap.files.costed_bom || !sap.files['se16:MARA'] || !sap.files['se16:LFA1']) {
    throw new ImportError(`The exports folder does not hold the SAP files this system needs (${sap.issues.join('; ')}).`)
  }

  const priceFiles: PriceList[] = []
  const bomFiles: OldBom[] = []
  for (const p of listFiles(companyDir)) {
    if (!p.toLowerCase().endsWith('.xlsx') || basename(p).startsWith('~$')) continue
    const ob = readOldBom(p)
    if (ob.lines.length) { bomFiles.push(ob); continue }
    priceFiles.push(readPriceList(p))
  }

  const itemVendors = new Map<string, Set<string>>()
  const sapPer = new Map<string, number>()
  for (const pc of sap.priceConditions) {
    if (!pc.material || !pc.vendor) continue
    if (!itemVendors.has(pc.material)) itemVendors.set(pc.material, new Set())
    itemVendors.get(pc.material)!.add(pc.vendor)
    if (pc.per) sapPer.set(`${pc.vendor}|${pc.material}`, pc.per)
  }
  const matcher = new SupplierMatcher(sap.vendors, itemVendors)

  const priceLists = new Map<string, PriceList>()
  for (const pl of priceFiles) {
    for (const m of pl.issues) flags.push({ kind: 'price_list_issue', message: m, material: pl.material })
    if (!pl.quotes.length || !pl.material) continue
    if (priceLists.has(pl.material)) {
      flags.push({ kind: 'duplicate_price_list', message: `item ${pl.material} has two price lists; ${pl.sourceFile} ignored`, material: pl.material })
      continue
    }
    if (!sap.materials.has(pl.material)) {
      flags.push({ kind: 'unknown_item', message: `${pl.sourceFile}: item ${pl.material} is not in SAP (MARA)`, material: pl.material })
    }
    for (const q of pl.quotes) {
      const [vendor, how] = matcher.match(q.supplierText, q.material)
      q.vendor = vendor
      q.vendorMatch = how
      if (vendor === null) {
        flags.push({ kind: 'unmatched_supplier', message: `supplier '${q.supplierText}' (${how})`, material: q.material, source: src(q.source) })
      } else if (q.material && itemVendors.has(q.material) && !itemVendors.get(q.material)!.has(vendor)) {
        flags.push({
          kind: 'supplier_not_in_sap_for_item',
          message: `${sap.vendors.get(vendor)!.name} has no SAP price record for item ${q.material}`,
          material: q.material, source: src(q.source),
        })
      }
      if (!q.perFromSheet && vendor && sapPer.has(`${vendor}|${q.material}`)) q.per = sapPer.get(`${vendor}|${q.material}`)!
      for (const m of q.issues) flags.push({ kind: 'unreadable_value', message: m, material: q.material, source: src(q.source) })
      if (q.pending) {
        flags.push({ kind: 'no_reply', message: `${q.supplierText}: no reply yet for ${q.validFrom} (remark: '${q.remark}')`, material: q.material, source: src(q.source) })
      }
    }
    priceLists.set(pl.material, pl)
  }

  const oldBoms = new Map<string, OldBom>()
  for (const ob of bomFiles) {
    for (const m of ob.issues) flags.push({ kind: 'old_bom_issue', message: m })
    if (ob.product) oldBoms.set(ob.product, ob)
  }
  for (const [product, lines] of sap.costed) {
    if (!oldBoms.has(product)) flags.push({ kind: 'no_old_bom', message: `product ${product} has no Old Product Bom sheet` })
    for (const l of lines) {
      if (l.material && !priceLists.has(l.material)) {
        flags.push({ kind: 'no_price_list', message: `item ${l.material} has no price list`, material: l.material, source: src(l.source) })
      }
    }
  }
  flags.push(...compareWithSapPrices(sap, priceLists))
  return { sap, priceLists, oldBoms, flags }
}

/** Cross-check the price lists against SAP's price records (SAP shows 2 decimals). */
function compareWithSapPrices(sap: SapData, priceLists: Map<string, PriceList>): Flag[] {
  const flags: Flag[] = []
  const byPair = new Map<string, typeof sap.priceConditions>()
  for (const pc of sap.priceConditions) {
    const k = `${pc.vendor}|${pc.material}`
    if (!byPair.has(k)) byPair.set(k, [])
    byPair.get(k)!.push(pc)
  }
  for (const [material, pl] of priceLists) {
    for (const q of pl.quotes) {
      if (!q.vendor || !q.price || !q.validFrom) continue
      if (sap.costingDate && q.validFrom > sap.costingDate) continue
      const records = byPair.get(`${q.vendor}|${material}`) ?? []
      const pc = records.find((r) => r.validFrom && r.validFrom <= q.validFrom! && (!r.validTo || q.validFrom! <= r.validTo))
      if (!pc) {
        flags.push({
          kind: 'price_not_in_sap',
          message: `${q.supplierText} quoted ${q.currency} ${dstr(q.price)} from ${q.validFrom}, but SAP has no price record for this supplier and item on that date`,
          material, source: src(q.source),
        })
        continue
      }
      if (!pc.price) continue
      const listed = q.price.toDecimalPlaces(2) // SAP shows prices with 2 decimals
      if (!listed.eq(pc.price) || (q.currency && pc.currency && q.currency !== pc.currency)) {
        const started = pc.validFrom === q.validFrom ? '' : ` (SAP's record started ${pc.validFrom}, so this change may never have been entered)`
        flags.push({
          kind: 'price_conflict',
          message: `${q.supplierText} from ${q.validFrom}: price list says ${q.currency} ${dstr(q.price)}, SAP says ${pc.currency} ${dstr(pc.price)}${started}. SAP's price is what CS03 costs (SAP ${pc.source.file} line ${pc.source.row})`,
          material, source: src(q.source),
        })
      }
    }
  }
  return flags
}

function supplierKey(q: Quote): string {
  return q.vendor ? `V-${q.vendor}` : `X-${nameKey(q.supplierText)}`
}

/** Read the folders and write everything to the database in one transaction. */
export function runImport(db: DB, exportsDir: string, companyDir: string, triggeredBy: number | null = null): ImportSummary {
  const started = nowIso()
  const runId = run(db, `INSERT INTO import_runs (started_at, status, exports_dir, company_dir, triggered_by) VALUES (?, 'running', ?, ?, ?)`,
    started, exportsDir, companyDir, triggeredBy).lastInsertRowid
  let data: LinkedData
  try {
    data = readLegacy(exportsDir, companyDir)
  } catch (e) {
    run(db, `UPDATE import_runs SET status = 'failed', finished_at = ?, error = ? WHERE id = ?`, nowIso(), (e as Error).message, runId)
    throw e
  }
  const { sap, priceLists, oldBoms, flags } = data
  const now = nowIso()
  const summary = tx(db, () => {
    // ---- items ----
    run(db, 'UPDATE items SET known_in_sap = 0')
    const upItem = db.prepare(`INSERT INTO items (material, description, uom, known_in_sap, updated_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(material) DO UPDATE SET description = excluded.description, uom = excluded.uom,
      known_in_sap = excluded.known_in_sap, updated_at = excluded.updated_at`)
    for (const m of sap.materials.values()) upItem.run(m.material, m.description, m.uom, 1, now)
    const ensureItem = (material: string, description: string) => {
      if (!get(db, 'SELECT 1 FROM items WHERE material = ?', material)) upItem.run(material, description, null, 0, now)
    }

    // ---- suppliers ----
    run(db, 'UPDATE suppliers SET known_in_sap = 0')
    const upSupplier = db.prepare(`INSERT INTO suppliers (vendor_code, name_key, name, country, currency, known_in_sap, sap_source, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(name_key) DO UPDATE SET vendor_code = excluded.vendor_code, name = excluded.name, country = excluded.country,
      currency = excluded.currency, known_in_sap = excluded.known_in_sap, sap_source = excluded.sap_source, updated_at = excluded.updated_at`)
    for (const v of sap.vendors.values()) upSupplier.run(v.vendor, `V-${v.vendor}`, v.name, v.country || null, v.currency, 1, src(v.source), now)
    const supplierId = new Map<string, number>()
    for (const r of all(db, 'SELECT id, name_key FROM suppliers')) supplierId.set(r.name_key, Number(r.id))
    const ensureSupplier = (q: Quote): number => {
      const key = supplierKey(q)
      if (!supplierId.has(key)) {
        upSupplier.run(null, key, q.supplierText, null, q.currency, 0, null, now)
        supplierId.set(key, Number(get(db, 'SELECT id FROM suppliers WHERE name_key = ?', key)!.id))
      }
      return supplierId.get(key)!
    }

    // ---- supplier_items ----
    run(db, 'DELETE FROM supplier_items')
    const upPair = db.prepare(`INSERT INTO supplier_items (supplier_id, material, known_in_sap, sap_per, in_price_list) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(supplier_id, material) DO UPDATE SET known_in_sap = max(known_in_sap, excluded.known_in_sap),
      sap_per = coalesce(excluded.sap_per, sap_per), in_price_list = max(in_price_list, excluded.in_price_list)`)
    for (const pc of sap.priceConditions) {
      if (!pc.vendor || !pc.material) continue
      const sid = supplierId.get(`V-${pc.vendor}`)
      if (!sid) {
        flags.push({ kind: 'unknown_vendor', message: `price record for vendor ${pc.vendor} who is not in LFA1`, material: pc.material, source: src(pc.source) })
        continue
      }
      ensureItem(pc.material, '')
      upPair.run(sid, pc.material, 1, pc.per, 0)
    }

    // ---- products and BOMs ----
    run(db, 'DELETE FROM bom_lines')
    run(db, 'DELETE FROM old_bom_lines')
    const upProduct = db.prepare(`INSERT INTO products (material, description, sap_costing_date, sap_total, old_costing_date, old_total, old_fx_json, old_source, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(material) DO UPDATE SET description = excluded.description, sap_costing_date = excluded.sap_costing_date,
      sap_total = excluded.sap_total, old_costing_date = excluded.old_costing_date, old_total = excluded.old_total,
      old_fx_json = excluded.old_fx_json, old_source = excluded.old_source, updated_at = excluded.updated_at`)
    const insLine = db.prepare(`INSERT OR REPLACE INTO bom_lines (product, material, item_no, description, qty, uom, sap_unit_cost, sap_value, currency, source_file, source_row)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    const insOld = db.prepare(`INSERT OR REPLACE INTO old_bom_lines (product, material, description, qty, unit_cost, value, category, source_file, source_sheet, source_row)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    const checks: ImportSummary['checks'] = []
    for (const [product, lines] of sap.costed) {
      if (!product) continue
      const ob = oldBoms.get(product)
      const fx = ob ? Object.fromEntries([...ob.fx].map(([c, r]) => [c, dstr(r)])) : null
      const total = sap.costedTotals.get(product) ?? null
      const oldTotal = ob ? materialTotal(ob) : null
      upProduct.run(product, lines[0]!.productDescription, sap.costingDate, dstr(total), ob?.costingDate ?? null, dstr(oldTotal),
        fx ? JSON.stringify(fx) : null, ob ? `${ob.sourceFile} / ${ob.sheet}` : null, now)
      checks.push({ product, sapTotal: dstr(total), oldTotal: dstr(oldTotal) })
      for (const l of lines) {
        if (!l.material || !l.qty) continue
        ensureItem(l.material, l.description)
        insLine.run(product, l.material, l.itemNo, l.description, dstr(l.qty), l.uom, dstr(l.unitCost ?? null), dstr(l.value ?? null),
          l.currency ?? 'MYR', l.source.file, l.source.row)
      }
      if (ob) {
        for (const l of ob.lines) {
          if (!l.material) continue
          insOld.run(product, l.material, l.description, dstr(l.qty), dstr(l.unitCost), dstr(l.value), l.category,
            l.source.file, l.source.sheet, l.source.row)
        }
      }
    }

    // ---- exchange rates and SAP price records ----
    run(db, 'DELETE FROM fx_rates')
    const insFx = db.prepare('INSERT OR REPLACE INTO fx_rates (currency, valid_from, rate, source_row) VALUES (?, ?, ?, ?)')
    for (const r of sap.fx) if (r.from && r.to === 'MYR') insFx.run(r.from, r.validFrom, dstr(r.rate), r.source.row)
    run(db, 'DELETE FROM sap_price_conditions')
    const insPc = db.prepare(`INSERT INTO sap_price_conditions (vendor_code, material, price, currency, per, valid_from, valid_to, source_row)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    for (const pc of sap.priceConditions) {
      insPc.run(pc.vendor, pc.material, dstr(pc.price), pc.currency, pc.per, pc.validFrom, pc.validTo, pc.source.row)
    }

    // ---- price history from the price lists (stable ids: keyed by file, sheet and row) ----
    const upQuote = db.prepare(`INSERT INTO legacy_quotes (supplier_id, supplier_text, material, price, old_price, currency, per, valid_from, remark, pending, after_costing, source_file, source_sheet, source_row)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(source_file, source_sheet, source_row) DO UPDATE SET supplier_id = excluded.supplier_id, supplier_text = excluded.supplier_text,
      material = excluded.material, price = excluded.price, old_price = excluded.old_price, currency = excluded.currency, per = excluded.per,
      valid_from = excluded.valid_from, remark = excluded.remark, pending = excluded.pending, after_costing = excluded.after_costing`)
    const seen = new Set<string>()
    let quotes = 0, nextYear = 0
    for (const [material, pl] of priceLists) {
      ensureItem(material, pl.description)
      for (const q of pl.quotes) {
        const sid = ensureSupplier(q)
        upPair.run(sid, material, 0, null, 1)
        const after = !!(sap.costingDate && q.validFrom && q.validFrom > sap.costingDate)
        if (after) nextYear++
        upQuote.run(sid, q.supplierText, material, dstr(q.price), dstr(q.oldPrice), q.currency, q.per ?? 1, q.validFrom, q.remark,
          q.pending ? 1 : 0, after ? 1 : 0, q.source.file, q.source.sheet, q.source.row)
        seen.add(`${q.source.file}|${q.source.sheet}|${q.source.row}`)
        quotes++
      }
    }
    for (const r of all(db, 'SELECT id, source_file, source_sheet, source_row FROM legacy_quotes')) {
      if (!seen.has(`${r.source_file}|${r.source_sheet}|${r.source_row}`)) run(db, 'DELETE FROM legacy_quotes WHERE id = ?', r.id)
    }
    if (nextYear) {
      flags.push({
        kind: 'next_year_quotes',
        message: `${nextYear} price-list rows are dated after SAP's costing date (${sap.costingDate}). They are next year's offers and are not applied: suppliers submit them through the submission page.`,
      })
    }

    // ---- keep SAP in step: approved submissions that now appear in SAP's price records ----
    let reconciled = 0
    for (const s of all(db, `SELECT s.id, s.material, s.price, s.currency, s.per, s.effective_date, sup.vendor_code
        FROM submissions s JOIN suppliers sup ON sup.id = s.supplier_id
        WHERE s.status = 'approved' AND s.sap_status != 'in_sap' AND sup.vendor_code IS NOT NULL`)) {
      const pcs = sap.priceConditions.filter((pc) => pc.vendor === s.vendor_code && pc.material === s.material && pc.validFrom === s.effective_date)
      const target = D(s.price).toDecimalPlaces(2)
      if (pcs.some((pc) => pc.price && pc.price.eq(target) && pc.currency === s.currency && (pc.per ?? 1) === Number(s.per))) {
        run(db, `UPDATE submissions SET sap_status = 'in_sap' WHERE id = ?`, s.id)
        reconciled++
      }
    }

    // ---- flags ----
    const insFlag = db.prepare('INSERT INTO import_flags (run_id, kind, material, message, source) VALUES (?, ?, ?, ?, ?)')
    const kinds: Record<string, number> = {}
    for (const f of flags) {
      insFlag.run(runId, f.kind, f.material ?? null, f.message, f.source ?? null)
      kinds[f.kind] = (kinds[f.kind] ?? 0) + 1
    }
    const counts = get(db, `SELECT (SELECT count(*) FROM products) p, (SELECT count(*) FROM items) i,
      (SELECT count(*) FROM suppliers) s, (SELECT count(*) FROM suppliers WHERE known_in_sap = 0) x`)!
    return {
      runId, costingDate: sap.costingDate, products: Number(counts.p), items: Number(counts.i), suppliers: Number(counts.s),
      suppliersNotInSap: Number(counts.x), quotes, nextYearQuotes: nextYear, flags: flags.length, flagKinds: kinds, reconciled, checks,
    } satisfies ImportSummary
  })
  run(db, `UPDATE import_runs SET status = 'ok', finished_at = ?, costing_date = ?, summary_json = ? WHERE id = ?`,
    nowIso(), summary.costingDate, JSON.stringify(summary), runId)
  return summary
}

export type { Decimal }
