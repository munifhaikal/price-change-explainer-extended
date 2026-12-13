// Put together the folder the installer ships:  node installer/build.mjs  (after cd src && npm run build)
//   installer/build/app/
//     node.exe        the Node.js runtime (the one running this script, unless --node <path>)
//     launcher.mjs    starts the server on 127.0.0.1 and opens the browser
//     server/ public/ nitro.json   the built system (src/.output)
//     prompts/ sample_data/ scripts/ LICENSE README.txt
// Then: ISCC installer/setup.iss  ->  installer/output/PriceChangeExplainerExtended-Setup-<version>.exe
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'installer', 'build', 'app')
const i = process.argv.indexOf('--node')
const nodeExe = i > 0 ? process.argv[i + 1] : process.execPath
const major = Number(process.versions.node.split('.')[0])
if (i < 0 && major < 22) throw new Error('Run this with Node 22.13 or later (it is copied into the installer).')
const output = join(root, 'src', '.output')
if (!existsSync(join(output, 'server', 'index.mjs'))) throw new Error('Build first: cd src && npm run build')

rmSync(join(root, 'installer', 'build'), { recursive: true, force: true })
mkdirSync(out, { recursive: true })
cpSync(nodeExe, join(out, 'node.exe'))
cpSync(output, out, { recursive: true })
cpSync(join(root, 'installer', 'launcher.mjs'), join(out, 'launcher.mjs'))
cpSync(join(root, 'prompts'), join(out, 'prompts'), { recursive: true })
cpSync(join(root, 'sample_data'), join(out, 'sample_data'), { recursive: true })
mkdirSync(join(out, 'scripts'))
for (const f of ['_db.mjs', 'backup.mjs', 'restore.mjs', 'create-admin.mjs']) cpSync(join(root, 'src', 'scripts', f), join(out, 'scripts', f))
cpSync(join(root, 'LICENSE'), join(out, 'LICENSE.txt'))
const version = JSON.parse(readFileSync(join(root, 'src', 'package.json'), 'utf8')).version
writeFileSync(join(out, 'README.txt'), [
  `Price Change Explainer ${version} (Scenario 2: supplier submissions, approval and explained re-costing)`,
  '',
  'Start it from the Start menu. A black window opens and your browser shows the system.',
  'Closing the black window stops the system.',
  '',
  'First start: a setup page asks for your OpenAI key, the two data folders (or the sample data)',
  'and the first administrator. Your settings and database are kept in',
  '%APPDATA%\PriceChangeExplainerExtended (not in this folder), so updating keeps them.',
  '',
  'Backup (while it runs): open a command prompt in this folder and run',
  '  set DESKTOP_MODE=true && node.exe scripts\backup.mjs',
  '',
  'Help: https://github.com/munifhaikal/price-change-explainer-extended',
].join('\r\n'))
console.log(JSON.stringify({ folder: out, node: process.versions.node, version }, null, 2))
