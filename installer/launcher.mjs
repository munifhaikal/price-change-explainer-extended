// Desktop launcher: starts the system on this PC only (127.0.0.1), on a free port, and opens the
// browser. The black window IS the system: closing it stops the server. Data and settings live in
// %APPDATA%\PriceChangeExplainerExtended, outside the install folder, so updates keep them.
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const PREFERRED = 47321
process.title = 'Price Change Explainer'

const free = (port) => new Promise((res) => {
  const s = createServer().once('error', () => res(null)).once('listening', () => { const p = s.address().port; s.close(() => res(p)) }).listen(port, '127.0.0.1')
})
async function alreadyRunning(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1500) })
    return (await r.json()).app?.name === 'price-change-explainer-extended'
  } catch { return false }
}
const openBrowser = (url) => process.env.PCX_NO_BROWSER ? console.log(`(browser not opened) ${url}`) : spawn('cmd.exe', ['/c', 'start', '""', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref()

if (await alreadyRunning(PREFERRED)) {
  console.log('Price Change Explainer is already running. Opening it in your browser...')
  openBrowser(`http://127.0.0.1:${PREFERRED}/`)
  setTimeout(() => process.exit(0), 1500)
} else {
  const port = (await free(PREFERRED)) ?? (await free(0))
  Object.assign(process.env, {
    DESKTOP_MODE: 'true',
    HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1',
    PORT: String(port), NITRO_PORT: String(port),
    PROMPTS_DIR: join(here, 'prompts'),
    SAMPLE_DATA_DIR: join(here, 'sample_data'),
    NODE_ENV: 'production',
  })
  console.log('==============================================================')
  console.log('  Price Change Explainer is starting...')
  console.log(`  Address: http://127.0.0.1:${port}/  (only this computer)`)
  console.log('  Keep this window open while you use it.')
  console.log('  CLOSE THIS WINDOW to stop the system.')
  console.log('==============================================================')
  await import(pathToFileURL(join(here, 'server', 'index.mjs')).href)
  for (let i = 0; i < 60; i++) {
    if (await alreadyRunning(port)) { openBrowser(`http://127.0.0.1:${port}/`); break }
    await new Promise((r) => setTimeout(r, 500))
  }
}
