/** Turn the raw SAP export rows into tidy, typed records with provenance (from Scenario 1). */
import { D, type Decimal } from '../utils/money'
import { readText } from './files'
import * as n from './normalize'
import { col, findExports, readReport, readSe16, type Source } from './sapReader'

export interface Material { material: string; type: string; group: string; description: string; uom: string; source: Source }
export interface Vendor { vendor: string; name: string; country: string; currency: string | null; source: Source }
export interface FxRate { from: string | null; to: string | null; validFrom: string; rate: Decimal; source: Source }
export interface BomLine {
  product: string; productDescription: string; itemNo: string; material: string | null; description: string
  qty: Decimal | null; uom: string; validFrom?: string | null; unitCost?: Decimal | null; value?: Decimal | null
  currency?: string | null; source: Source
}
export interface PriceCondition {
  vendor: string | null; vendorName: string; material: string | null; price: Decimal | null; currency: string | null
  per: number | null; validFrom: string | null; validTo: string | null; source: Source
}

export interface SapData {
  materials: Map<string, Material>
  vendors: Map<string, Vendor>
  fx: FxRate[]
  bom: Map<string, BomLine[]>
  costed: Map<string, BomLine[]>
  costedTotals: Map<string, Decimal>
  costingDate: string | null
  priceConditions: PriceCondition[]
  files: Record<string, string>
  issues: string[]
}

export const NEEDED_EXPORTS = ['bom', 'costed_bom', 'price_conditions', 'se16:MARA', 'se16:LFA1', 'se16:TCURR']

export function loadSap(exportsDir: string): SapData {
  const data: SapData = {
    materials: new Map(), vendors: new Map(), fx: [], bom: new Map(), costed: new Map(),
    costedTotals: new Map(), costingDate: null, priceConditions: [], files: {}, issues: [],
  }
  const files = findExports(exportsDir)
  data.files = files
  for (const k of NEEDED_EXPORTS) if (!(k in files)) data.issues.push(`missing export: ${k}`)

  if (files['se16:MARA']) {
    const res = readSe16(files['se16:MARA'])
    data.issues.push(...res.issues)
    for (const r of res.rows) {
      const code = n.materialCode(col(r, 'MATNR'))
      if (code) data.materials.set(code, {
        material: code, type: n.text(col(r, 'MTART')), group: n.text(col(r, 'MATKL')),
        description: n.text(col(r, 'MAKTX')), uom: n.text(col(r, 'MEINS')), source: r.source,
      })
    }
  }
  if (files['se16:LFA1']) {
    const res = readSe16(files['se16:LFA1'])
    data.issues.push(...res.issues)
    for (const r of res.rows) {
      const code = n.vendorCode(col(r, 'LIFNR'))
      if (code) data.vendors.set(code, {
        vendor: code, name: n.text(col(r, 'NAME1')), country: n.text(col(r, 'LAND1')),
        currency: n.currency(col(r, 'WAERS')), source: r.source,
      })
    }
  }
  if (files['se16:TCURR']) {
    const res = readSe16(files['se16:TCURR'])
    data.issues.push(...res.issues)
    for (const r of res.rows) {
      const rate = n.decimalValue(col(r, 'UKURS'))
      const ffact = n.decimalValue(col(r, 'FFACT')) ?? D(1)
      const tfact = n.decimalValue(col(r, 'TFACT')) ?? D(1)
      const valid = n.sapInvertedDate(col(r, 'GDATU'))
      if (rate === null || valid === null) {
        data.issues.push(`${r.source.file} line ${r.source.row}: unreadable rate, skipped`)
        continue
      }
      data.fx.push({
        from: n.currency(col(r, 'FCURR')), to: n.currency(col(r, 'TCURR')), validFrom: valid,
        rate: rate.times(tfact).div(ffact), source: r.source,
      })
    }
  }
  if (files.bom) {
    const res = readReport(files.bom)
    data.issues.push(...res.issues)
    for (const r of res.rows) {
      const product = n.materialCode(col(r, 'Product')) ?? ''
      const list = data.bom.get(product) ?? []
      list.push({
        product, productDescription: n.text(col(r, 'Product description')), itemNo: n.text(col(r, 'Item')),
        material: n.materialCode(col(r, 'Component')), description: n.text(col(r, 'Component description')),
        qty: n.sapNumber(col(r, 'Qty')), uom: n.text(col(r, 'UoM')), validFrom: n.dateValue(col(r, 'Valid from')),
        source: r.source,
      })
      data.bom.set(product, list)
    }
  }
  if (files.costed_bom) {
    const path = files.costed_bom
    const res = readReport(path)
    data.issues.push(...res.issues)
    const m = readText(path).slice(0, 600).match(/Costing date:\s*([\d.]+)/)
    data.costingDate = m ? n.dateValue(m[1]!) : null
    if (!data.costingDate) data.issues.push('costing date not found in the costed BOM export')
    for (const r of res.rows) {
      const product = n.materialCode(col(r, 'Product')) ?? ''
      const list = data.costed.get(product) ?? []
      list.push({
        product, productDescription: n.text(col(r, 'Product description')), itemNo: n.text(col(r, 'Item')),
        material: n.materialCode(col(r, 'Component')), description: n.text(col(r, 'Component description')),
        qty: n.sapNumber(col(r, 'Qty')), uom: n.text(col(r, 'UoM')), unitCost: n.sapNumber(col(r, 'Unit cost')),
        value: n.sapNumber(col(r, 'Value')), currency: n.currency(col(r, 'Crcy')), source: r.source,
      })
      data.costed.set(product, list)
    }
    for (const f of res.footer) {
      const label = f.cells.find((c) => c.includes('Material cost')) ?? ''
      if (!label) continue
      const product = n.materialCode(label.split(/\s+/).pop()!.replace(/:+$/, ''))
      const amounts = f.cells.slice(5).map((c) => n.sapNumber(c)).filter((x): x is Decimal => x !== null)
      if (product && amounts.length) data.costedTotals.set(product, amounts[0]!)
    }
  }
  if (files.price_conditions) {
    const res = readReport(files.price_conditions)
    data.issues.push(...res.issues)
    for (const r of res.rows) {
      data.priceConditions.push({
        vendor: n.vendorCode(col(r, 'Vendor')), vendorName: n.text(col(r, 'Vendor name')),
        material: n.materialCode(col(r, 'Material')), price: n.sapNumber(col(r, 'Net price')),
        currency: n.currency(col(r, 'Crcy')), per: n.priceUnit(n.sapNumber(col(r, 'Per'))),
        validFrom: n.dateValue(col(r, 'Valid from')), validTo: n.dateValue(col(r, 'Valid to')), source: r.source,
      })
    }
  }
  return data
}
