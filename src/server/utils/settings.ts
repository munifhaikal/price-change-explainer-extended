/**
 * One settings loader for everyone (PR-1, SUBMISSION 3.3 rule 6). Order:
 *   1. environment variables (developers, Docker; names as in .env.example)
 *   2. settings.json in the user's data folder (the installed Windows program writes it)
 *   3. safe defaults (never a password or key)
 * The AI key is never logged and never sent to the browser in full.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

export interface Settings {
  llmApiKey: string
  llmModel: string
  llmBaseUrl: string
  llmTimeoutSeconds: number
  llmPriceInPerM: number
  llmPriceOutPerM: number
  aiDailyCostCapUsd: number
  aiRateLimitPerHour: number
  databasePath: string
  exportsDir: string
  companyDir: string
  importOnStart: boolean
  cookieSecure: boolean
  sessionHours: number
  trustProxy: boolean
  largeChangePct: number
  loginMaxFailures: number
  loginLockMinutes: number
  apiRateLimitPerMinute: number
  firstAdminName: string
  firstAdminEmail: string
  firstAdminPassword: string
  sampleMode: boolean
  demoPassword: string
  desktopMode: boolean
  settingsFile: string
  promptsDir: string
  aiLogFile: string
  logLevel: string
  appVersion: string
}

/** Names that settings.json may hold (the setup pop-up writes these). */
export const STORED_NAMES = ['LLM_API_KEY', 'LLM_MODEL', 'EXPORTS_DIR', 'COMPANY_DIR', 'SAMPLE_MODE'] as const

let cached: Settings | null = null

function dataDir(): string {
  if (process.env.DATA_DIR) return process.env.DATA_DIR
  const base = process.env.APPDATA || join(process.env.HOME || '.', '.config')
  return join(base, 'PriceChangeExplainerExtended')
}

export function settingsFilePath(): string {
  return process.env.SETTINGS_FILE || join(dataDir(), 'settings.json')
}

function readStored(path: string): Record<string, string> {
  if (!existsSync(path)) return {}
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'))
    return typeof parsed === 'object' && parsed ? parsed : {}
  } catch {
    return {}
  }
}

function findUp(names: string[]): string {
  for (const n of names) {
    const p = resolve(n)
    if (existsSync(p)) return p
  }
  return resolve(names[0]!)
}

export function getSettings(): Settings {
  if (cached) return cached
  const desktop = /^(1|true|yes)$/i.test(process.env.DESKTOP_MODE ?? '')
  const file = settingsFilePath()
  const stored = desktop || process.env.SETTINGS_FILE ? readStored(file) : {}
  const pick = (name: string, fallback = ''): string => {
    const env = process.env[name]
    if (env !== undefined && env !== '') return env
    const s = stored[name]
    if (s !== undefined && s !== null && String(s) !== '') return String(s)
    return fallback
  }
  const num = (name: string, fallback: number) => {
    const v = Number(pick(name, String(fallback)))
    return Number.isFinite(v) && v >= 0 ? v : fallback
  }
  const bool = (name: string, fallback: boolean) => /^(1|true|yes|on)$/i.test(pick(name, fallback ? 'true' : 'false'))
  const dbDefault = desktop ? join(dataDir(), 'pcx.sqlite') : './.data/pcx.sqlite'
  const dbPath = pick('DATABASE_PATH', dbDefault)
  cached = {
    llmApiKey: pick('LLM_API_KEY'),
    llmModel: pick('LLM_MODEL', 'gpt-6-luna'),
    llmBaseUrl: pick('LLM_BASE_URL', 'https://api.openai.com/v1').replace(/\/+$/, ''),
    llmTimeoutSeconds: num('LLM_TIMEOUT_SECONDS', 25),
    llmPriceInPerM: num('LLM_PRICE_IN_PER_M', 0.10),
    llmPriceOutPerM: num('LLM_PRICE_OUT_PER_M', 0.50),
    aiDailyCostCapUsd: num('AI_DAILY_COST_CAP_USD', 2),
    aiRateLimitPerHour: num('AI_RATE_LIMIT_PER_HOUR', 20),
    databasePath: dbPath === ':memory:' || isAbsolute(dbPath) ? dbPath : resolve(dbPath),
    exportsDir: pick('EXPORTS_DIR'),
    companyDir: pick('COMPANY_DIR'),
    importOnStart: bool('IMPORT_ON_START', true),
    cookieSecure: bool('COOKIE_SECURE', false),
    sessionHours: num('SESSION_HOURS', 8),
    trustProxy: bool('TRUST_PROXY', false),
    largeChangePct: num('LARGE_CHANGE_PCT', 30),
    loginMaxFailures: num('LOGIN_MAX_FAILURES', 5),
    loginLockMinutes: num('LOGIN_LOCK_MINUTES', 15),
    apiRateLimitPerMinute: num('API_RATE_LIMIT_PER_MINUTE', 300),
    firstAdminName: pick('FIRST_ADMIN_NAME'),
    firstAdminEmail: pick('FIRST_ADMIN_EMAIL'),
    firstAdminPassword: pick('FIRST_ADMIN_PASSWORD'),
    sampleMode: bool('SAMPLE_MODE', false),
    demoPassword: pick('DEMO_PASSWORD'),
    desktopMode: desktop,
    settingsFile: file,
    promptsDir: pick('PROMPTS_DIR', findUp(['prompts', '../prompts'])),
    aiLogFile: pick('AI_LOG_FILE', desktop ? join(dataDir(), 'logs', 'ai_runs.jsonl') : findUp(['../logs', 'logs']) + '/ai_runs.jsonl'),
    logLevel: pick('LOG_LEVEL', 'info'),
    appVersion: pick('APP_VERSION', '1.0.0'),
  }
  return cached
}

export function resetSettingsCache(): void {
  cached = null
}

/** Write settings.json (setup pop-up only). Written atomically; never logged. */
export function writeStoredSettings(values: Partial<Record<(typeof STORED_NAMES)[number], string>>): void {
  const file = settingsFilePath()
  const current = readStored(file)
  const next: Record<string, string> = { ...current }
  for (const k of STORED_NAMES) if (values[k] !== undefined) next[k] = String(values[k])
  mkdirSync(dirname(file), { recursive: true })
  const tmp = file + '.tmp'
  writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 })
  renameSync(tmp, file)
  resetSettingsCache()
}

export function maskKey(key: string): string {
  return key.length >= 8 ? '****' + key.slice(-4) : ''
}

/** The sample data folders shipped next to the program (or in the repository). */
export function sampleDirs(): { exports: string; company: string } | null {
  const base = process.env.SAMPLE_DATA_DIR || findUp(['../sample_data', 'sample_data'])
  const exports = join(base, 'exports')
  const company = join(base, 'company_files')
  return existsSync(exports) && existsSync(company) ? { exports, company } : null
}
