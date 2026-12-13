// End-to-end test of the main journey against the BUILT server (npm run build first), with the
// sample data, a throw-away database and the stand-in AI (no key, no cost).
import { defineConfig, devices } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 3990
const dir = mkdtempSync(join(tmpdir(), 'pcx-e2e-'))
const channel = process.env.PW_CHANNEL || undefined // e.g. msedge on a Windows PC without Playwright's Chromium

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60000,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, trace: 'off', channel },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel } },
    { name: 'phone', use: { ...devices['Pixel 7'], channel }, testMatch: /phone/ },
  ],
  webServer: {
    command: 'node .output/server/index.mjs',
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 60000,
    env: {
      PORT: String(PORT), DATABASE_PATH: join(dir, 'e2e.sqlite'), SAMPLE_MODE: 'true', LLM_API_KEY: 'stub',
      AI_LOG_FILE: join(dir, 'ai.jsonl'), EXPORTS_DIR: '', COMPANY_DIR: '', LOG_LEVEL: 'warn',
    },
  },
})
