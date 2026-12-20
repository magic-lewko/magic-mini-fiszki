// Deploys the Apps Script of the Google Sheet "Fiszki" (apps-script/) under the same web app address.
// Run: npm run script:deploy
// `npm run script:push` (--push-only) only pushes the code: the menu of the sheet runs it at once, while the phone
// keeps the deployed version until the next script:deploy. Use it when new code needs a new permission: push, use the
// menu Fiszki once and agree, then script:deploy.
// Needs `npx clasp login` once (the private Google account) and the Apps Script API turned on in
// https://script.google.com/home/usersettings.
// The first run creates the sheet "Fiszki" with its script. With `--sheet <link or id>` it binds the script to a sheet
// you already have instead. It keeps the ids in files ignored by git: .clasp.json (script id) and
// apps-script/deployment.local.json + deployment.local.js (web app id). Never commit or print them.
// clasp pushes only appsscript.json and the .js files of apps-script/ (its default rules; there is no .claspignore).
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPT_DIR = join(ROOT, 'apps-script')
const CLASP_JSON = join(ROOT, '.clasp.json')
const MANIFEST = join(SCRIPT_DIR, 'appsscript.json')
const DEPLOYMENT_JSON = join(SCRIPT_DIR, 'deployment.local.json')
const DEPLOYMENT_JS = join(SCRIPT_DIR, 'deployment.local.js')
const TITLE = 'Fiszki'
const PUSH_ONLY = process.argv.includes('--push-only')
const DEPLOYMENT_PATTERN = /AKfy[\w-]+/
const label = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')

function argument(name) {
  const index = process.argv.indexOf(name)
  return index < 0 ? '' : String(process.argv[index + 1] || '')
}

function sheetId(text) {
  const match = text.match(/\/spreadsheets\/d\/([\w-]{20,})/)
  if (match) return match[1]
  return /^[\w-]{20,}$/.test(text) ? text : ''
}

const SHEET_ID = sheetId(argument('--sheet'))

function claspSettings() {
  if (!existsSync(CLASP_JSON)) return {}
  try {
    return JSON.parse(readFileSync(CLASP_JSON, 'utf8'))
  } catch {
    return {}
  }
}

function savedDeployment() {
  if (!existsSync(DEPLOYMENT_JSON)) return ''
  return String(JSON.parse(readFileSync(DEPLOYMENT_JSON, 'utf8')).deploymentId || '')
}

// clasp prints ids and links with ids; they stay on this computer.
function hideIds(text) {
  const settings = claspSettings()
  let hidden = String(text).replace(new RegExp(DEPLOYMENT_PATTERN.source, 'g'), '<deployment id>')
  const known = [
    [settings.scriptId, '<script id>'],
    [settings.parentId, '<sheet id>'],
    [settings.projectId, '<project id>'],
    [SHEET_ID, '<sheet id>'],
  ]
  for (const [id, name] of known) if (id) hidden = hidden.split(String(id)).join(name)
  // Any other long Google id, for example in a link printed before .clasp.json existed.
  return hidden.replace(/[\w-]{30,}/g, '<id>')
}

// Every argument is a fixed word or an id made of [\w-], so joining them into one command line is safe.
function clasp(args) {
  const result = spawnSync(['npx', 'clasp', ...args].join(' '), { cwd: ROOT, encoding: 'utf8', shell: true })
  const output = `${result.stdout || ''}${result.stderr || ''}`
  if (result.status !== 0) throw new Error(`clasp ${args[0]} failed:\n${hideIds(output)}`)
  return output
}

// The id goes into the code too, so the link from the menu always points at the deployed web app.
function saveDeployment(deploymentId) {
  writeFileSync(DEPLOYMENT_JSON, `${JSON.stringify({ deploymentId }, null, 2)}\n`)
  writeFileSync(
    DEPLOYMENT_JS,
    `// Made by scripts/deploy-script.mjs, ignored by git: the web app id for the link in the menu Fiszki.\nvar DEPLOYMENT_ID = '${deploymentId}'\n`,
  )
}

function createScript() {
  // clasp pulls the new empty project (its own appsscript.json and Code.js) into apps-script/: put ours back.
  const manifest = readFileSync(MANIFEST, 'utf8')
  const strays = ['Code.js', 'Code.gs'].filter((name) => !existsSync(join(SCRIPT_DIR, name)))
  const args = SHEET_ID
    ? ['create-script', '--title', TITLE, '--parentId', SHEET_ID, '--rootDir', 'apps-script']
    : ['create-script', '--type', 'sheets', '--title', TITLE, '--rootDir', 'apps-script']
  try {
    clasp(args)
  } finally {
    writeFileSync(MANIFEST, manifest)
    for (const name of strays) rmSync(join(SCRIPT_DIR, name), { force: true })
  }
  console.log(SHEET_ID ? 'Bound the script to your sheet.' : `Created the Google sheet "${TITLE}" with its script.`)
}

function push() {
  const deploymentId = savedDeployment()
  if (deploymentId) saveDeployment(deploymentId)
  clasp(['push', '--force'])
  return deploymentId
}

function pushOnly() {
  if (!existsSync(CLASP_JSON)) throw new Error('No .clasp.json yet: run npm run script:deploy once to create the script.')
  push()
  console.log('Script code pushed. The phone uses the old version until npm run script:deploy.')
}

function deploy() {
  if (!existsSync(CLASP_JSON)) createScript()
  let deploymentId = push()
  if (!deploymentId) {
    const output = clasp(['create-deployment', '--description', `first-${label}`])
    deploymentId = (output.match(DEPLOYMENT_PATTERN) || [''])[0]
    if (!deploymentId) throw new Error(`No deployment id in the clasp output:\n${hideIds(output)}`)
    saveDeployment(deploymentId)
    clasp(['push', '--force'])
  }
  clasp(['create-deployment', '--deploymentId', deploymentId, '--description', `app-${label}`])
  console.log('Script deployed. The web app address did not change.')
}

try {
  if (!existsSync(join(ROOT, 'node_modules', '@google', 'clasp'))) throw new Error('No clasp yet: run npm install first.')
  if (process.argv.includes('--sheet') && !SHEET_ID) throw new Error('--sheet needs the link or the id of a Google Sheet.')
  if (PUSH_ONLY) pushOnly()
  else deploy()
} catch (error) {
  console.error(hideIds(error.message))
  process.exitCode = 1
}
