// The Apps Script of the sheet "Fiszki" running in Node: the real code of apps-script/ loaded with node:vm, and fake
// Google services (a sheet as a 2D array of texts, Drive, fetch, properties, lock). Used by apps-script.test.mjs and by
// browser-tests.mjs, where the app talks to the real script logic instead of Google.

import { readFileSync } from 'node:fs'
import vm from 'node:vm'

export const SOURCES = ['core.js', 'main.js', 'menu.js'].map((name) => [
  name,
  readFileSync(new URL(`./apps-script/${name}`, import.meta.url), 'utf8'),
])

export function loadScript(globals = {}, deployment) {
  const context = vm.createContext({ console, ...globals })
  for (const [name, source] of SOURCES) vm.runInContext(source, context, { filename: `apps-script/${name}` })
  if (deployment !== undefined) vm.runInContext(`var DEPLOYMENT_ID = ${JSON.stringify(deployment)}`, context)
  return context
}

const filled = (cell) => String(cell == null ? '' : cell).trim() !== ''
export const lastFilled = (row) => {
  for (let index = row.length - 1; index >= 0; index--) if (filled(row[index])) return index + 1
  return 0
}

// Fake services for handleRequest. The sheet is a 2D array of texts; `onRow` runs once, at the first row check, so a
// test can move rows the way Claude does between the read and the write.
export function fakeServices({ values = [], key, folder = '', locked = false, onRow = null, files = {}, web = {}, sheetUrl = '' } = {}) {
  const grid = values.map((row) => row.slice())
  const events = []
  const properties = {}
  if (key !== null) properties.KEY = key
  if (folder) properties.PHOTO_FOLDER = folder
  const folders = new Map(folder ? [[folder, { name: 'Fiszki zdjęcia', trashed: false }]] : [])
  const driveFiles = new Map(Object.entries(files))
  const lock = { waited: 0, taken: 0, released: 0 }
  let reads = 0
  let ids = 0
  const height = () => {
    for (let index = grid.length - 1; index >= 0; index--) if (lastFilled(grid[index] || [])) return index + 1
    return 0
  }
  const read = () => {
    reads++
    const width = Math.max(0, ...grid.map((row) => lastFilled(row || [])))
    return grid.slice(0, height()).map((row) => Array.from({ length: width }, (_, index) => String((row || [])[index] ?? '')))
  }
  const services = {
    sheet: {
      read,
      row(nr) {
        if (onRow) {
          const move = onRow
          onRow = null
          move(grid)
        }
        return (read()[nr - 1] || []).slice()
      },
      write(nr, column, list) {
        while (grid.length < nr) grid.push([])
        list.forEach((value, index) => {
          grid[nr - 1][column - 1 + index] = value
        })
        events.push(`write ${nr}:${column}`)
      },
      remove(nr) {
        grid.splice(nr - 1, 1)
        events.push(`remove ${nr}`)
      },
      append(rows) {
        const first = height()
        grid.splice(first, grid.length - first, ...rows.map((row) => row.slice()))
        events.push(`append ${first + 1}+${rows.length}`)
      },
      url: () => sheetUrl,
    },
    properties: {
      get: (name) => (name in properties ? properties[name] : null),
      set: (name, value) => {
        properties[name] = value
      },
    },
    lock: {
      take(ms) {
        lock.waited = ms
        if (locked) return false
        lock.taken++
        return true
      },
      release: () => lock.released++,
    },
    drive: {
      folderExists: (id) => folders.has(id) && !folders.get(id).trashed,
      createFolder(name) {
        const id = `folder-new-${String(++ids).padStart(6, '0')}`
        folders.set(id, { name, trashed: false })
        return id
      },
      save(folderId, name, type, data) {
        const id = `file-saved-${String(++ids).padStart(6, '0')}`
        driveFiles.set(id, { parents: [folderId], name, type, data, size: Buffer.from(data, 'base64').length })
        return id
      },
      file(id) {
        const file = driveFiles.get(id)
        if (!file) throw new Error('No item with the given ID could be found.')
        return { trashed: false, ...file, data: () => file.data }
      },
    },
    fetch(url) {
      const page = web[url]
      if (!page) throw new Error(`DNS error: ${url}`)
      return { code: page.code || 200, type: page.type || '', size: page.size ?? page.data.length, data: () => page.data }
    },
  }
  return { services, grid, events, properties, folders, driveFiles, lock, reads: () => reads }
}

