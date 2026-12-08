// App PNG icons from tools/icon.svg: a tilted white card with a big gold lightning bolt (dark outline)
// on a violet to pink gradient with a glow. Full-bleed square, no transparency: iOS rounds the corners itself.
// Headless Chrome (the same one as browser-tests.mjs, the env CHROME changes it) takes a screenshot of the SVG
// at each size, no npm libraries. The size of every PNG is checked before it goes to src/public/.
// Run: npm run icons  (or node tools/icons.mjs)

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const TOOLS = dirname(fileURLToPath(import.meta.url))
const SOURCE = join(TOOLS, 'icon.svg')
const PUBLIC = join(TOOLS, '..', 'src', 'public')
const SIZES = [180, 192, 512]
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const CHROME_TIMEOUT_MS = 60000
const PNG_SIGNATURE = '89504e470d0a1a0a'

// Width and height from the IHDR chunk at the start of a PNG, or null when the data is not a PNG.
function pngSize(data) {
  if (data.length < 24 || data.toString('hex', 0, 8) !== PNG_SIGNATURE || data.toString('ascii', 12, 16) !== 'IHDR') return null
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) }
}

// A page that shows only the SVG at size x size, with no margin and no scrollbars.
function page(svg, size) {
  const style = `html, body { margin: 0; padding: 0; overflow: hidden; } svg { display: block; width: ${size}px; height: ${size}px; }`
  return `<!doctype html><html><head><meta charset="utf-8"><style>${style}</style></head><body>${svg}</body></html>`
}

function render(svg, size, work) {
  const html = join(work, `icon-${size}.html`)
  const shot = join(work, `icon-${size}.png`)
  writeFileSync(html, page(svg, size))
  const result = spawnSync(CHROME, [
    '--headless',
    `--user-data-dir=${join(work, 'profile')}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--force-device-scale-factor=1',
    '--hide-scrollbars',
    '--default-background-color=00000000',
    `--window-size=${size},${size}`,
    `--screenshot=${shot}`,
    pathToFileURL(html).href,
  ], { encoding: 'utf8', timeout: CHROME_TIMEOUT_MS })
  if (result.error) throw new Error(`Chrome did not run (${CHROME}): ${result.error.message}. Set CHROME to the path of chrome.exe.`)
  if (result.status !== 0) throw new Error(`Chrome ended with code ${result.status}:\n${result.stderr}`)
  if (!existsSync(shot)) throw new Error(`Chrome made no screenshot for ${size} px:\n${result.stderr}`)
  const data = readFileSync(shot)
  const found = pngSize(data)
  if (!found) throw new Error(`The screenshot for ${size} px is not a PNG`)
  if (found.width !== size || found.height !== size) {
    throw new Error(`The screenshot is ${found.width}x${found.height} px, expected ${size}x${size} px`)
  }
  return data
}

// Drop an XML declaration, if any, so the SVG can go inline into the HTML page.
const svg = readFileSync(SOURCE, 'utf8').replace(/^\s*<\?xml[^>]*>\s*/, '')
const work = mkdtempSync(join(tmpdir(), 'mmf-icons-'))
try {
  for (const size of SIZES) {
    const data = render(svg, size, work)
    const file = join(PUBLIC, `icon-${size}.png`)
    writeFileSync(file, data)
    console.log(`${file} (${size}x${size}, ${data.length} B)`)
  }
} finally {
  // Chrome can hold its profile for a moment after it ends, so try a few times.
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
