/**
 * First-run setup for the installed desktop program (SUBMISSION 3.3): AI key (tested), the two
 * legacy folders or the built-in sample, and the first administrator chosen by the user.
 * Accepted only from this computer (127.0.0.1) and only until setup is complete.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { basename, extname } from 'node:path'
import type { DB } from '../db'
import { listFiles } from '../legacy/files'
import { findExports } from '../legacy/sapReader'
import { NEEDED_EXPORTS } from '../legacy/sapTables'
import type { Settings } from '../utils/settings'
import { hasAdmin } from './users'

export function configured(s: Settings): boolean {
  return !!s.llmApiKey && ((!!s.exportsDir && !!s.companyDir) || s.sampleMode)
}

export function setupRequired(db: DB, s: Settings): boolean {
  return s.desktopMode && (!hasAdmin(db) || !configured(s))
}

export function isLocalRequest(remote: string | undefined, host: string | undefined, forwarded: string | undefined): boolean {
  if (forwarded) return false
  const ip = (remote ?? '').replace(/^::ffff:/, '')
  const hostname = (host ?? '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '')
  return (ip === '127.0.0.1' || ip === '::1') && ['127.0.0.1', 'localhost', '::1'].includes(hostname)
}

export interface FolderReport { ok: boolean; message: string; found: string[] }

export function describeFolder(path: string, kind: 'exports' | 'company'): FolderReport {
  if (!path || !existsSync(path) || !statSync(path).isDirectory()) return { ok: false, message: 'This folder does not exist.', found: [] }
  if (kind === 'exports') {
    const found = findExports(path)
    const missing = NEEDED_EXPORTS.filter((k) => !found[k])
    const names = Object.values(found).map((p) => basename(p))
    if (!names.length) return { ok: false, message: 'No SAP export files were found in this folder (expected SAP_EXPORT_*.csv and SE16_*.txt).', found: [] }
    if (missing.length) return { ok: false, message: `Found ${names.length} SAP files, but these are missing: ${missing.join(', ')}.`, found: names }
    return { ok: true, message: `Found all ${names.length} SAP export files.`, found: names }
  }
  const files = listFiles(path).filter((p) => extname(p).toLowerCase() === '.xlsx' && !basename(p).startsWith('~$'))
  if (!files.length) return { ok: false, message: 'No Excel workbooks (.xlsx) were found in this folder or its subfolders.', found: [] }
  const oldBoms = files.filter((p) => /bom/i.test(p)).length
  return { ok: true, message: `Found ${files.length} Excel workbooks (${oldBoms} look like old product BOMs, the rest like price lists).`, found: files.slice(0, 5).map((p) => basename(p)) }
}

/** Open the Windows folder picker on this computer (the server runs on the user's own PC). */
export function pickFolder(title: string): string {
  if (process.platform !== 'win32') return ''
  const script = `Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = '${title.replace(/'/g, "''")}'; $d.ShowNewFolderButton = $false; $f = New-Object System.Windows.Forms.Form; $f.TopMost = $true; if ($d.ShowDialog($f) -eq 'OK') { [Console]::Out.Write($d.SelectedPath) }`
  const r = spawnSync('powershell.exe', ['-NoProfile', '-STA', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 300000, windowsHide: true })
  return (r.stdout ?? '').trim()
}
