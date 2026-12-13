/**
 * Safe, read-only access to the legacy files: only expected file types, a size limit, and
 * clear errors. Nothing in this project opens a legacy file for writing.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'

export const ALLOWED_SUFFIXES = new Set(['.csv', '.txt', '.xlsx'])
export const MAX_BYTES = 20 * 1024 * 1024 // the real files are under 100 KB

export class UnsafeFileError extends Error {}

export function checkFile(path: string): string {
  const name = basename(path)
  const ext = extname(path).toLowerCase()
  if (!ALLOWED_SUFFIXES.has(ext)) throw new UnsafeFileError(`${name}: file type ${ext || '(none)'} is not accepted`)
  let st
  try {
    st = statSync(path)
  } catch {
    throw new UnsafeFileError(`${name}: not found`)
  }
  if (!st.isFile()) throw new UnsafeFileError(`${name}: not a file`)
  if (st.size > MAX_BYTES) throw new UnsafeFileError(`${name}: ${st.size} bytes is above the ${MAX_BYTES} byte limit`)
  if (name.startsWith('~$')) throw new UnsafeFileError(`${name}: Excel lock file, not a workbook`)
  return path
}

export function readBytes(path: string): Buffer {
  return readFileSync(checkFile(path))
}

/** SAP writes ANSI text; try UTF-8 first, fall back to Windows-1252 without crashing. */
export function readText(path: string): string {
  const raw = readBytes(path)
  try {
    const t = new TextDecoder('utf-8', { fatal: true }).decode(raw)
    return t.charCodeAt(0) === 0xfeff ? t.slice(1) : t
  } catch {
    return new TextDecoder('windows-1252').decode(raw)
  }
}

/** Every file below a folder (sorted, like Python's rglob + sorted). */
export function listFiles(folder: string, recursive = true): string[] {
  const out: string[] = []
  const walk = (dir: string) => {
    let entries: string[]
    try {
      entries = readdirSync(dir)
    } catch {
      return
    }
    for (const e of entries) {
      const p = join(dir, e)
      let st
      try {
        st = statSync(p)
      } catch {
        continue
      }
      if (st.isDirectory()) {
        if (recursive) walk(p)
      } else out.push(p)
    }
  }
  walk(folder)
  return out.sort()
}
