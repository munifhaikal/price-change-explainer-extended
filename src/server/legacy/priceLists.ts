/**
 * Read the item manager's Excel price lists, whatever their layout (ported from Scenario 1,
 * src/ingest/price_lists.py). The header row is found by recognising column names, so the
 * four layouts in use (and a new one using known names) are read by one reader. Every quote
 * keeps its source: file, sheet and Excel row number.
 */
import { basename } from 'node:path'
import type { Decimal } from '../utils/money'
import { UnsafeFileError } from './files'
import * as n from './normalize'
import type { Source } from './sapReader'
import { cellText, openWorkbook, sortedRows, type Cell } from './xlsx'

const COLUMN_NAMES: Record<string, Set<string>> = {
  no: new Set(['NO', 'NUMBER']),
  date: new Set(['DATE', 'EFFDATE', 'EFFECTIVE', 'EFFECTIVEDATE', 'VALIDFROM']),
  supplier: new Set(['SUPPLIER', 'VENDOR', 'SUPPLIERNAME', 'VENDORNAME']),
  origin: new Set(['ORIGIN', 'LOCALOS']),
  currency: new Set(['CUR', 'CCY', 'CURR', 'CURRENCY', 'CRCY']),
  per: new Set(['PER', 'UOMQTY', 'PRICEUNIT']),
  old_price: new Set(['OLDPRICE', 'BEFORE']),
  price: new Set(['PRICE', 'NEWPRICE', 'AFTER', 'UNITPRICE', 'NETPRICE']),
  change: new Set(['CHG', 'CHANGE']),
  remark: new Set(['WHY', 'REASON', 'REASONSUPPLIER', 'REMARKS', 'REMARK', 'SUPPLIERREMARKS']),
  received: new Set(['DATERECD', 'RECV', 'RECEIVED', 'DATERECEIVED']),
}

export interface Quote {
  material: string | null
  supplierText: string
  origin: string
  currency: string | null
  per: number | null
  price: Decimal | null
  oldPrice: Decimal | null
  validFrom: string | null
  remark: string
  received: string | null
  pending: boolean
  source: Source
  issues: string[]
  perFromSheet: boolean
  vendor: string | null
  vendorMatch: string
}

export interface PriceList {
  material: string | null
  description: string
  sourceFile: string
  sheet: string
  quotes: Quote[]
  issues: string[]
}

function matchHeader(cells: Cell[]): Record<string, number> | null {
  const found: Record<string, number> = {}
  cells.forEach((cell, idx) => {
    const key = n.nameKey(cellText(cell))
    if (!key) {
      if (cellText(cell) === '%' && !('change' in found)) found.change = idx
      return
    }
    for (const [field, names] of Object.entries(COLUMN_NAMES)) {
      if (names.has(key) && !(field in found)) { found[field] = idx; break }
    }
  })
  return ('supplier' in found && 'price' in found && 'date' in found) ? found : null
}

const CODE = /(?<!\d)(\d{6,18})(?!\d)/

function materialFromHeading(heading: Cell[][]): [string | null, string] {
  let code: string | null = null
  let description = ''
  for (const cells of heading) {
    const texts = cells.map(cellText).filter(Boolean)
    texts.forEach((t, i) => {
      const label = n.nameKey(t)
      if ((label === 'PARTNAME' || label === 'DESCRIPTION') && i + 1 < texts.length) description = texts[i + 1]!
      if (code === null) {
        const m = CODE.exec(t)
        if (m && !/\d{2}[/.-]\d{2}[/.-]\d{2,4}/.test(t)) {
          code = n.materialCode(m[1]!)
          const rest = t.slice(m.index + m[0].length).trim().replace(/^[ \-:]+|[ \-:]+$/g, '')
          if (rest && !description && !rest.toLowerCase().startsWith('supplier')) description = rest
        }
      }
    })
    if (!description && texts.length && texts[0]!.toLowerCase().startsWith('price history:')) {
      description = texts[0]!.split(':').slice(1).join(':').trim()
    }
  }
  return [code, description]
}

export function readPriceList(path: string): PriceList {
  const file = basename(path)
  let sheets
  try {
    sheets = openWorkbook(path)
  } catch (e) {
    if (e instanceof UnsafeFileError) return { material: null, description: '', sourceFile: file, sheet: '', quotes: [], issues: [e.message] }
    throw e
  }
  const fm = CODE.exec(file.replace(/\.[^.]+$/, ''))
  const fileCode = fm ? n.materialCode(fm[1]!) : null

  for (const sheet of sheets) {
    if (sheet.hidden) continue
    const order = sortedRows(sheet)
    let headerRow: number | null = null
    let columns: Record<string, number> | null = null
    for (const r of order) {
      columns = matchHeader(sheet.rows.get(r)!)
      if (columns) { headerRow = r; break }
    }
    if (headerRow === null || !columns) continue
    const cols = columns
    const heading = order.filter((r) => r < headerRow!).map((r) => sheet.rows.get(r)!)
    const [code, description] = materialFromHeading(heading)
    const result: PriceList = { material: code ?? fileCode, description, sourceFile: file, sheet: sheet.name, quotes: [], issues: [] }
    if (code === null) result.issues.push(`${file}: item code not found in the sheet; taken from the file name`)
    else if (fileCode && code !== fileCode) result.issues.push(`${file}: sheet says item ${code}, file name says ${fileCode}`)

    let lastSupplier = ''
    let lastOrigin = ''
    for (const rowNo of order.filter((r) => r > headerRow!)) {
      const cells = sheet.rows.get(rowNo)!
      const get = (name: string): Cell | null => {
        const idx = cols[name]
        return idx !== undefined && idx < cells.length ? cells[idx]! : null
      }
      const texts = cells.map(cellText)
      if (!texts.some(Boolean)) continue
      if (texts[0]!.startsWith('---') || (texts.filter(Boolean).length === 1 && !get('price'))) continue

      const rawDate = get('date')?.value ?? null
      const validFrom = n.dateValue(rawDate)
      let supplier = cellText(get('supplier'))
      let origin = cellText(get('origin'))
      if (supplier) {
        lastSupplier = supplier
        lastOrigin = origin || lastOrigin
      } else if (validFrom !== null) {
        supplier = lastSupplier
        origin = origin || lastOrigin
      }
      if (validFrom === null && !supplier) continue

      const source: Source = { file, sheet: sheet.name, row: rowNo }
      const issues: string[] = []
      const priceCell = get('price')
      const oldCell = get('old_price')
      const price = priceCell ? n.decimalValue(priceCell.value) : null
      const oldPrice = oldCell ? n.decimalValue(oldCell.value) : null
      if (priceCell && cellText(priceCell) && price === null) issues.push(`price '${cellText(priceCell)}' is not a number`)
      if (validFrom === null) issues.push(`date '${cellText(get('date'))}' could not be read`)
      const perCell = get('per')
      let per = n.priceUnit(perCell ? perCell.value : null)
      if (per === null && perCell !== null) {
        issues.push(`price unit '${cellText(perCell)}' not understood; assumed 1`)
        per = 1
      }
      const cur = n.currency(cellText(get('currency')))
      if (cur === null) issues.push('currency missing')
      if (cells.some((c) => c.formula)) issues.push('row contains a formula; its saved value was used')
      const yellow = cells.some((c) => c.yellow)
      const rec = get('received')
      result.quotes.push({
        material: result.material,
        supplierText: n.text(supplier),
        origin,
        currency: cur,
        per,
        price,
        oldPrice,
        validFrom,
        remark: n.text(cellText(get('remark'))),
        received: rec ? n.dateValue(rec.value) : null,
        pending: yellow || price === null,
        source,
        issues,
        perFromSheet: 'per' in cols,
        vendor: null,
        vendorMatch: '',
      })
    }
    return result
  }
  return { material: fileCode, description: '', sourceFile: file, sheet: '', quotes: [], issues: [`${file}: no price table found`] }
}
