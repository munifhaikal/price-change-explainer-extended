/**
 * Readers for the SAP export files (the only legacy integration allowed). Ported from
 * Scenario 1 (src/ingest/sap.py).
 *
 * Files are recognised by their content (report title or SE16 table name), not by file name;
 * columns are found by header text, not position. Each row keeps its provenance: source file
 * and 1-based line number.
 */
import { basename, extname } from 'node:path'
import { UnsafeFileError, listFiles, readText } from './files'
import { nameKey, text } from './normalize'

export const REPORT_TITLES: Record<string, string> = {
  'bill of material listing': 'bom',
  'costed bill of material': 'costed_bom',
  'info record price conditions': 'price_conditions',
}

export interface Source { file: string; sheet: string; row: number }

export interface Row {
  values: Record<string, string>
  cells: string[]
  source: Source
}

export interface ReadResult {
  kind: string
  rows: Row[]
  footer: Row[]
  issues: string[]
}

export function classify(path: string): string | null {
  let head: string
  try {
    head = readText(path).slice(0, 400)
  } catch (e) {
    if (e instanceof UnsafeFileError) return null
    throw e
  }
  const first = head.trim() ? head.trimStart().split(/\r?\n/)[0]!.toLowerCase() : ''
  for (const [title, kind] of Object.entries(REPORT_TITLES)) if (first.startsWith(title)) return kind
  if (first.startsWith('table:')) return 'se16:' + first.split(':').slice(1).join(':').trim().toUpperCase()
  return null
}

export function findExports(folder: string): Record<string, string> {
  const found: Record<string, string> = {}
  for (const p of listFiles(folder, false)) {
    if (!['.csv', '.txt'].includes(extname(p).toLowerCase())) continue
    const kind = classify(p)
    if (kind && !(kind in found)) found[kind] = p
  }
  return found
}

/** Split CSV text into rows of cells (handles quotes, like Python's csv module). */
export function parseCsv(content: string, delimiter = ';'): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  let atStart = true
  for (let i = 0; i < content.length; i++) {
    const ch = content[i]!
    if (quoted) {
      if (ch === '"') {
        if (content[i + 1] === '"') { cell += '"'; i++ } else quoted = false
      } else cell += ch
      continue
    }
    if (ch === '"' && atStart) { quoted = true; atStart = false; continue }
    if (ch === delimiter) { row.push(cell); cell = ''; atStart = true; continue }
    if (ch === '\r') continue
    if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; atStart = true; continue }
    cell += ch
    atStart = false
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows
}

function isDashLine(cells: string[]): boolean {
  const joined = cells.join('').trim()
  return !!joined && [...joined].every((c) => c === '-')
}

/** A paged SAP list report (';' separated, header repeated on every page). */
export function readReport(path: string): ReadResult {
  const file = basename(path)
  const result: ReadResult = { kind: classify(path) ?? 'unknown', rows: [], footer: [], issues: [] }
  let header: string[] | null = null
  parseCsv(readText(path)).forEach((rawCells, idx) => {
    const lineNo = idx + 1
    const cells = rawCells.map((c) => c.trim())
    if (!cells.some(Boolean) || isDashLine(cells)) return
    const first = cells[0] ?? ''
    if (first && !/^\d/.test(first) && first !== '*' && !first.startsWith('**')) {
      const names = cells.filter(Boolean)
      if (names.length >= 5 && names.every((c) => !/^\d/.test(c))) header = cells.map((c) => text(c))
      return // a header, or the report title / plant / run date lines
    }
    if (first.startsWith('*')) {
      result.footer.push({ values: {}, cells, source: { file, sheet: '', row: lineNo } })
      return
    }
    if (!header) {
      result.issues.push(`${file} line ${lineNo}: data before any header, skipped`)
      return
    }
    const h: string[] = header
    if (cells.length !== h.length) {
      result.issues.push(`${file} line ${lineNo}: ${cells.length} columns, expected ${h.length}; skipped`)
      return
    }
    const values: Record<string, string> = {}
    h.forEach((name, i) => { values[name] = cells[i]! })
    result.rows.push({ values, cells, source: { file, sheet: '', row: lineNo } })
  })
  return result
}

/** An SE16 table dump (tab separated, 'Table:' title, then a header row). */
export function readSe16(path: string): ReadResult {
  const file = basename(path)
  const result: ReadResult = { kind: classify(path) ?? 'unknown', rows: [], footer: [], issues: [] }
  let header: string[] | null = null
  readText(path).split(/\r?\n/).forEach((line, idx) => {
    const lineNo = idx + 1
    const low = line.toLowerCase()
    if (!line.trim() || low.startsWith('table:') || low.startsWith('number of entries')) return
    const cells = line.split('\t').map((c) => c.trim())
    if (!header) { header = cells; return }
    const h: string[] = header
    if (cells.length !== h.length) {
      result.issues.push(`${file} line ${lineNo}: wrong column count, skipped`)
      return
    }
    const values: Record<string, string> = {}
    h.forEach((name, i) => { values[name] = cells[i]! })
    result.rows.push({ values, cells, source: { file, sheet: '', row: lineNo } })
  })
  return result
}

/** A value by any of several header names (case and spacing ignored). */
export function col(row: Row, ...names: string[]): string | null {
  const wanted = new Set(names.map(nameKey))
  for (const [k, v] of Object.entries(row.values)) if (wanted.has(nameKey(k))) return v
  return null
}
