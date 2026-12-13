/**
 * A small, read-only .xlsx reader (an .xlsx file is a zip of XML parts).
 *
 * Why our own: it reads exactly what the import needs (cell values, the cached value of a
 * formula, the fill colour that marks "no reply yet", hidden sheets, merged cells) with two
 * small dependencies and no macros, external links or formula evaluation. Formulas are never
 * evaluated: the value Excel saved is used and the cell is marked as a formula.
 *
 * Rows mirror Scenario 1 (openpyxl): every row from the first to the last used row, each a
 * list of cells starting at the sheet's first used column. Merged ranges keep their value and
 * fill only in the top-left cell.
 */
import { unzipSync, strFromU8 } from 'fflate'
import { XMLParser } from 'fast-xml-parser'
import { basename, extname } from 'node:path'
import { UnsafeFileError, readBytes } from './files'

export const YELLOW_FILLS = new Set(['FFFFF2CC', '00FFF2CC', 'FFFFFF00', '00FFFF00', 'FFFFEB9C', '00FFEB9C'])

export interface Cell {
  value: string | number | boolean | null
  yellow: boolean
  formula: boolean
}

export interface Sheet {
  name: string
  hidden: boolean
  rows: Map<number, Cell[]> // Excel row number -> cells
}

const ARRAYS = new Set(['sheet', 'row', 'c', 'si', 'r', 'xf', 'fill', 'mergeCell', 'Relationship'])
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  processEntities: true,
  htmlEntities: false,
  isArray: (name) => ARRAYS.has(name),
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type X = any

function textOf(node: X): string {
  if (node === undefined || node === null) return ''
  if (typeof node === 'string') return node
  if (typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'object') {
    if ('#text' in node) return String(node['#text'])
    return ''
  }
  return ''
}

function sharedString(si: X): string {
  if (si.t !== undefined) return textOf(si.t)
  if (si.r) return (si.r as X[]).map((r) => textOf(r.t)).join('')
  return ''
}

function colIndex(ref: string): number {
  const letters = ref.match(/^[A-Z]+/)![0]
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n
}

function splitRef(ref: string): [number, number] {
  const m = ref.match(/^([A-Z]+)(\d+)$/)
  if (!m) throw new Error(`bad cell ref ${ref}`)
  return [Number(m[2]), colIndex(m[1]!)]
}

function resolvePath(target: string): string {
  const t = target.replace(/^\//, '')
  return t.startsWith('xl/') ? t : 'xl/' + t.replace(/^\.\.\//, '')
}

export function openWorkbook(path: string): Sheet[] {
  const name = basename(path)
  if (extname(path).toLowerCase() !== '.xlsx') throw new UnsafeFileError(`${name}: only .xlsx workbooks are read`)
  const bytes = readBytes(path)
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(new Uint8Array(bytes), {
      filter: (f) => f.name.endsWith('.xml') || f.name.endsWith('.rels'),
    })
  } catch (e) {
    throw new UnsafeFileError(`${name}: not a readable Excel workbook (${(e as Error).name})`)
  }
  const read = (p: string): X | null => (files[p] ? parser.parse(strFromU8(files[p]!)) : null)
  try {
    const wb = read('xl/workbook.xml')
    if (!wb) throw new Error('no workbook.xml')
    const rels = read('xl/_rels/workbook.xml.rels')
    const relMap = new Map<string, string>()
    for (const r of rels?.Relationships?.Relationship ?? []) relMap.set(r['@_Id'], resolvePath(r['@_Target']))

    const shared: string[] = []
    const sst = read('xl/sharedStrings.xml')
    for (const si of sst?.sst?.si ?? []) shared.push(sharedString(si))

    // style index -> is the fill one of the "yellow" colours?
    const styles = read('xl/styles.xml')
    const fills: boolean[] = []
    for (const f of styles?.styleSheet?.fills?.fill ?? []) {
      const pf = f.patternFill
      const type = pf?.['@_patternType']
      const rgb = String(pf?.fgColor?.['@_rgb'] ?? '').toUpperCase()
      fills.push(!!type && type !== 'none' && YELLOW_FILLS.has(rgb))
    }
    const xfYellow: boolean[] = []
    for (const xf of styles?.styleSheet?.cellXfs?.xf ?? []) xfYellow.push(!!fills[Number(xf['@_fillId'] ?? 0)])

    const sheets: Sheet[] = []
    for (const s of wb.workbook?.sheets?.sheet ?? []) {
      const target = relMap.get(s['@_r:id'])
      const xml = target ? read(target) : null
      const state = s['@_state'] ?? 'visible'
      const rows = new Map<number, Cell[]>()
      const sheet: Sheet = { name: String(s['@_name']), hidden: state !== 'visible', rows }
      sheets.push(sheet)
      const ws = xml?.worksheet
      if (!ws) continue
      const cells = new Map<string, Cell>()
      let minR = Infinity, maxR = 0, minC = Infinity, maxC = 0
      for (const row of ws.sheetData?.row ?? []) {
        for (const c of row.c ?? []) {
          const ref = String(c['@_r'])
          const [r, col] = splitRef(ref)
          minR = Math.min(minR, r); maxR = Math.max(maxR, r)
          minC = Math.min(minC, col); maxC = Math.max(maxC, col)
          const t = c['@_t'] ?? 'n'
          const v = c.v === undefined ? undefined : textOf(c.v)
          let value: Cell['value'] = null
          if (t === 's') value = v === undefined ? null : (shared[Number(v)] ?? null)
          else if (t === 'inlineStr') value = c.is ? sharedString(c.is) : null
          else if (t === 'str' || t === 'e' || t === 'd') value = v ?? null
          else if (t === 'b') value = v === undefined ? null : v === '1'
          else if (v !== undefined && v !== '') value = Number(v)
          cells.set(`${r}:${col}`, {
            value,
            yellow: !!xfYellow[Number(c['@_s'] ?? 0)],
            formula: c.f !== undefined,
          })
        }
      }
      for (const mc of ws.mergeCells?.mergeCell ?? []) {
        const [a, b] = String(mc['@_ref']).split(':')
        if (!a || !b) continue
        const [r1, c1] = splitRef(a)
        const [r2, c2] = splitRef(b)
        for (let r = r1; r <= r2; r++) {
          for (let c = c1; c <= c2; c++) {
            if (r === r1 && c === c1) continue
            const key = `${r}:${c}`
            if (cells.has(key)) cells.set(key, { value: null, yellow: false, formula: false })
          }
        }
      }
      if (maxR === 0) continue
      for (let r = minR; r <= maxR; r++) {
        const list: Cell[] = []
        for (let c = minC; c <= maxC; c++) list.push(cells.get(`${r}:${c}`) ?? { value: null, yellow: false, formula: false })
        rows.set(r, list)
      }
    }
    return sheets
  } catch (e) {
    if (e instanceof UnsafeFileError) throw e
    throw new UnsafeFileError(`${name}: not a readable Excel workbook (${(e as Error).message})`)
  }
}

export function cellText(cell: Cell | null | undefined): string {
  if (!cell || cell.value === null || cell.value === undefined) return ''
  if (typeof cell.value === 'boolean') return cell.value ? 'True' : 'False'
  return String(cell.value).trim()
}

export function sortedRows(sheet: Sheet): number[] {
  return [...sheet.rows.keys()].sort((a, b) => a - b)
}
