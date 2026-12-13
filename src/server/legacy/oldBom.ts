/**
 * Read the frozen 'Old Product Bom' costing sheets (last year's BOM cost). Ported from
 * Scenario 1 (src/ingest/old_bom.py). Columns found by header name; each line keeps its
 * file, sheet and row.
 */
import { basename } from 'node:path'
import type { Decimal } from '../utils/money'
import { UnsafeFileError } from './files'
import * as n from './normalize'
import type { Source } from './sapReader'
import { cellText, openWorkbook, sortedRows, type Cell } from './xlsx'

const COLUMN_NAMES: Record<string, Set<string>> = {
  item_no: new Set(['ITEM']),
  material: new Set(['PARTNO', 'PARTNUMBER', 'MATERIAL', 'COMPONENT']),
  description: new Set(['PARTDESCRIPTION', 'DESCRIPTION']),
  qty: new Set(['QTY', 'QUANTITY']),
  uom: new Set(['UOM']),
  supplier: new Set(['SUPPLIER', 'VENDOR']),
  origin: new Set(['ORIGIN']),
  currency: new Set(['CUR', 'CCY', 'CURRENCY']),
  price: new Set(['PRICE']),
  per: new Set(['PER']),
  myr_per_piece: new Set(['MYRUNIT']),
  unit_cost: new Set(['UNITCOSTAVG', 'UNITCOST']),
  value: new Set(['EXTCOST', 'VALUE']),
}

export interface OldSupplierRow {
  supplierText: string; currency: string | null; price: Decimal | null; per: number | null
  myrPerPiece: Decimal | null; source: Source
}
export interface OldLine {
  itemNo: string; material: string | null; description: string; qty: Decimal | null; uom: string
  unitCost: Decimal | null; value: Decimal | null; category: string; suppliers: OldSupplierRow[]; source: Source
}
export interface OldBom {
  product: string | null; description: string; costingDate: string | null; sourceFile: string; sheet: string
  lines: OldLine[]; totals: Map<string, Decimal>; fx: Map<string, Decimal>; issues: string[]
}

export function materialTotal(ob: OldBom): Decimal | null {
  for (const [label, amount] of ob.totals) {
    const u = label.toUpperCase()
    if (u.includes('MATERIAL') && u.includes('TOTAL')) return amount
  }
  return null
}

function header(cells: Cell[]): Record<string, number> | null {
  const found: Record<string, number> = {}
  cells.forEach((c, idx) => {
    const key = n.nameKey(cellText(c))
    for (const [name, keys] of Object.entries(COLUMN_NAMES)) {
      if (keys.has(key) && !(name in found)) { found[name] = idx; break }
    }
  })
  return ('material' in found && 'supplier' in found && 'value' in found) ? found : null
}

function empty(file: string, product: string | null, issue: string): OldBom {
  return { product, description: '', costingDate: null, sourceFile: file, sheet: '', lines: [], totals: new Map(), fx: new Map(), issues: [issue] }
}

export function readOldBom(path: string): OldBom {
  const file = basename(path)
  const m = /(?<!\d)(\d{6,18})(?!\d)/.exec(file.replace(/\.[^.]+$/, ''))
  const fileProduct = m ? n.materialCode(m[1]!) : null
  let sheets
  try {
    sheets = openWorkbook(path)
  } catch (e) {
    if (e instanceof UnsafeFileError) return empty(file, null, e.message)
    throw e
  }
  let result: OldBom | null = null

  for (const sheet of sheets) {
    if (sheet.hidden) continue
    const order = sortedRows(sheet)
    let headerRow: number | null = null
    let cols: Record<string, number> | null = null
    for (const r of order) {
      cols = header(sheet.rows.get(r)!)
      if (cols) { headerRow = r; break }
    }
    if (headerRow === null || !cols) continue
    const c = cols

    let product: string | null = null
    let description = ''
    let costingDate: string | null = null
    for (const r of order.filter((x) => x < headerRow!)) {
      const cells = sheet.rows.get(r)!
      const texts = cells.map(cellText)
      texts.forEach((t, i) => {
        const key = n.nameKey(t)
        const nxt = texts.slice(i + 1).find(Boolean) ?? ''
        if (key === 'PRODUCT' && nxt) {
          product = n.materialCode(nxt)
          const rest = texts.slice(i + 1).filter(Boolean)
          description = rest.length > 1 ? rest[1]! : ''
        }
        if (key.startsWith('COSTINGDATE')) {
          const j = cells.findIndex((cell, k) => k > i && cell.value !== null)
          if (j >= 0) costingDate = n.dateValue(cells[j]!.value as string | number)
        }
      })
    }
    result = {
      product: product ?? fileProduct, description, costingDate, sourceFile: file, sheet: sheet.name,
      lines: [], totals: new Map(), fx: new Map(), issues: [],
    }
    if (product && fileProduct && product !== fileProduct) result.issues.push(`${file}: sheet says product ${product}, file name says ${fileProduct}`)
    if (costingDate === null) result.issues.push(`${file}: costing date not found`)

    const get = (cells: Cell[], name: string): Cell | null => {
      const idx = c[name]
      return idx !== undefined && idx < cells.length ? cells[idx]! : null
    }
    const dec = (cell: Cell | null) => (cell ? n.decimalValue(cell.value as string | number | null) : null)
    let category = ''
    let current: OldLine | null = null
    for (const r of order.filter((x) => x > headerRow!)) {
      const cells = sheet.rows.get(r)!
      const texts = cells.map(cellText)
      if (!texts.some(Boolean)) continue
      const src: Source = { file, sheet: sheet.name, row: r }
      const supplier = cellText(get(cells, 'supplier'))
      const material = n.materialCode(cellText(get(cells, 'material')))
      const first = texts[0]!
      if (!supplier && !material) {
        const amount = dec(get(cells, 'value'))
        if (amount !== null && first) result.totals.set(first, amount)
        else if (first && texts.filter(Boolean).length === 1 && !first.startsWith('Unit cost') && !first.startsWith('Note')) {
          category = first.replace(/\w\S*/g, (w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase())
        }
        current = amount !== null ? null : current
        continue
      }
      const perCell = get(cells, 'per')
      const srow: OldSupplierRow = {
        supplierText: n.text(supplier),
        currency: n.currency(cellText(get(cells, 'currency'))),
        price: dec(get(cells, 'price')),
        per: perCell ? n.priceUnit(perCell.value as string | number | null) : null,
        myrPerPiece: dec(get(cells, 'myr_per_piece')),
        source: src,
      }
      if (material) {
        current = {
          itemNo: first, material, description: cellText(get(cells, 'description')), qty: dec(get(cells, 'qty')),
          uom: cellText(get(cells, 'uom')), unitCost: dec(get(cells, 'unit_cost')), value: dec(get(cells, 'value')),
          category, suppliers: [srow], source: src,
        }
        result.lines.push(current)
      } else if (current) {
        current.suppliers.push(srow)
      } else {
        result.issues.push(`${file} row ${r}: supplier row without a BOM line, skipped`)
      }
    }
    break
  }
  if (!result) return empty(file, fileProduct, `${file}: no costing table found`)

  for (const sheet of sheets) {
    const up = sheet.name.toUpperCase()
    if (!up.includes('FX') && !up.includes('RATE')) continue
    for (const r of sortedRows(sheet)) {
      const cells = sheet.rows.get(r)!
      const texts = cells.map(cellText)
      const cur = texts.length ? n.currency(texts[0]) : null
      const rate = cells.length > 1 ? n.decimalValue(cells[1]!.value as string | number | null) : null
      if (cur && rate !== null) result.fx.set(cur, rate)
    }
  }
  return result
}
