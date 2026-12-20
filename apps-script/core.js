// The word database in the first tab of the Google Sheet "Fiszki": the whole web app request, without Google
// services. main.js gives it the real services, apps-script.test.mjs gives it fakes and loads this file with node:vm.
// Apps Script runs all files of apps-script/ in one global scope (no modules), so every top-level name must be
// unique in all files. Plain ES2019: no `?.` and no `??`.
//
// Protocol version 1 (the app is written against it):
//   { v: 1, key, action: 'sync', ops: [...] }  -> { v: 1, ok: true, data: { rows, results, sheet } }
//   { v: 1, key, action: 'photo', id }         -> { v: 1, ok: true, data: { link, type, data } }
//   failure                                    -> { v: 1, ok: false, error, message? }

const PROTOCOL_VERSION = 1
const MAX_BODY = 3000000
const MAX_OPS = 200
const MAX_PHOTO_OPS = 3
const MAX_TEXT = 2000
const MAX_PHOTO_DATA = 2000000
const MAX_PHOTO_BYTES = 5 * 1024 * 1024
const MIN_KEY = 32
const LOCK_WAIT_MS = 20000
const KEY_PROPERTY = 'KEY'
const PHOTO_FOLDER_PROPERTY = 'PHOTO_FOLDER'
const PHOTO_FOLDER_NAME = 'Fiszki zdjęcia'
const APP_URL = 'https://magic-lewko.github.io/magic-mini-fiszki/'

// Word fields in the order of the default header, and the header written for each one.
const FIELDS = ['w', 'pl', 'zdanie', 'zdaniePl', 'zdjecie', 'id']
const FIELD_HEADERS = { w: 'english', pl: 'polish', zdanie: 'sentence', zdaniePl: 'sentence pl', zdjecie: 'image', id: 'id' }
const DEFAULT_HEADERS = FIELDS.map((field) => FIELD_HEADERS[field])

// Header names (lowercase, "_", "-" and "." read as spaces) and the field each one fills. Like src/sheet.js.
const HEADER_FIELDS = {
  english: 'w',
  en: 'w',
  word: 'w',
  polish: 'pl',
  pl: 'pl',
  translation: 'pl',
  sentence: 'zdanie',
  example: 'zdanie',
  'sentence pl': 'zdaniePl',
  'sentence polish': 'zdaniePl',
  'polish sentence': 'zdaniePl',
  image: 'zdjecie',
  photo: 'zdjecie',
  picture: 'zdjecie',
  'zdjęcie': 'zdjecie',
  zdjecie: 'zdjecie',
  id: 'id',
}

const OP_NAMES = ['add', 'edit', 'remove', 'photo', 'image']
const EDIT_FIELDS = ['w', 'pl', 'zdanie', 'zdaniePl']
const PHOTO_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png' }
// The image cell of a row that gets a photo in this request, until the photo is in Drive. No text can equal it.
const PENDING_PHOTO = '\u0000photo'
const DRIVE_HOST = /^https?:\/\/(?:drive|docs)\.google\.com(?:[/?#]|$)/i

const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key)
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value) => typeof value === 'string'
const errorText = (error) => (error && error.message ? String(error.message) : String(error))

function answerText(body) {
  return JSON.stringify(Object.assign({ v: PROTOCOL_VERSION }, body))
}

function failureText(error, message) {
  return answerText(message ? { ok: false, error, message } : { ok: false, error })
}

function headerKey(cell) {
  return String(cell == null ? '' : cell)
    .trim()
    .toLowerCase()
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// The column of every field (index from 0), -1 when the sheet has none. The first column with a name wins.
function headerMap(header) {
  const map = { w: -1, pl: -1, zdanie: -1, zdaniePl: -1, zdjecie: -1, id: -1 }
  ;(header || []).forEach((cell, index) => {
    const key = headerKey(cell)
    const field = own(HEADER_FIELDS, key) ? HEADER_FIELDS[key] : ''
    if (field && map[field] === -1) map[field] = index
  })
  return map
}

function cellText(row, index) {
  if (index < 0 || !row || row[index] == null) return ''
  return String(row[index]).trim()
}

function isBlank(values) {
  return (values || []).every((row) => (row || []).every((cell) => String(cell == null ? '' : cell).trim() === ''))
}

// Every row that counts (english or polish not empty), in sheet order. nr is the sheet row number (2 = first word).
function readRows(values, map) {
  const rows = []
  for (let index = 1; index < values.length; index++) {
    const row = values[index]
    const word = { nr: index + 1 }
    for (const field of ['id', 'w', 'pl', 'zdanie', 'zdaniePl', 'zdjecie']) word[field] = cellText(row, map[field])
    if (word.w || word.pl) rows.push(word)
  }
  return rows
}

// Rows that get id = english: an empty id, an english without "|", and no row above or with an id has it already.
// So of several rows with the same english only the top one gets the id; the app reports the others as repeated.
function idsToFill(rows) {
  const taken = new Set(rows.filter((row) => row.id).map((row) => row.id))
  const fills = []
  for (const row of rows) {
    if (row.id || !row.w || row.w.indexOf('|') >= 0 || taken.has(row.w)) continue
    taken.add(row.w)
    fills.push(row)
  }
  return fills
}

// A column (index from 0) with nothing in it, else the first one after the table.
function freeColumn(values, used) {
  const width = values.reduce((most, row) => Math.max(most, (row || []).length), 0)
  for (let column = 0; column < width; column++) {
    if (used.has(column)) continue
    if (values.every((row) => cellText(row, column) === '')) return column
  }
  let column = width
  while (used.has(column)) column++
  return column
}

// Header cells to add: [{ column (from 1), name }]. An empty sheet gets the whole default header.
function headersToAdd(values, fields) {
  if (isBlank(values)) return DEFAULT_HEADERS.map((name, index) => ({ column: index + 1, name }))
  const map = headerMap(values[0])
  const used = new Set()
  const adds = []
  for (const field of fields) {
    if (map[field] >= 0) continue
    const column = freeColumn(values, used)
    used.add(column)
    adds.push({ column: column + 1, name: FIELD_HEADERS[field] })
  }
  return adds
}

// The values with the added header cells, so the rest of the request sees the new columns.
function withHeaders(values, adds) {
  const copy = (isBlank(values) ? [] : values).map((row) => (row || []).slice())
  if (!copy.length) copy.push([])
  for (const add of adds) {
    while (copy[0].length < add.column) copy[0].push('')
    copy[0][add.column - 1] = add.name
  }
  return copy
}

// Compares the whole key every time, so the answer time says nothing about how much matched.
function sameKey(given, stored) {
  let difference = given.length ^ stored.length
  for (let index = 0; index < stored.length; index++) {
    difference |= stored.charCodeAt(index) ^ given.charCodeAt(index % (given.length || 1))
  }
  return difference === 0
}

function keyMatches(given, stored) {
  if (!isText(given) || given.length < MIN_KEY) return false
  if (!isText(stored) || stored.length < MIN_KEY) return false
  return sameKey(given, stored)
}

// The request, or null when it is not a valid request of protocol version 1.
function parseRequest(body) {
  if (!isText(body) || body.length > MAX_BODY) return null
  let value
  try {
    value = JSON.parse(body)
  } catch (error) {
    return null
  }
  if (!isRecord(value) || value.v !== PROTOCOL_VERSION) return null
  if (value.action === 'sync') {
    if (!Array.isArray(value.ops) || value.ops.length > MAX_OPS) return null
    const photos = value.ops.filter((op) => isRecord(op) && op.op === 'photo').length
    if (photos > MAX_PHOTO_OPS) return null
    return { key: value.key, action: 'sync', ops: value.ops }
  }
  if (value.action === 'photo') {
    if (!isText(value.id) || !value.id.trim()) return null
    return { key: value.key, action: 'photo', id: value.id.trim() }
  }
  return null
}

function textError(name, value, required) {
  if (value === undefined || value === null) return required ? `${name} is required` : ''
  if (!isText(value)) return `${name} must be text`
  if (required && !value.trim()) return `${name} must not be empty`
  if (value.length > MAX_TEXT) return `${name} is longer than ${MAX_TEXT} characters`
  return ''
}

// Why an op cannot be applied, or '' when it is fine. `map` tells which columns the sheet has.
function opError(op, map) {
  if (!isRecord(op)) return 'the op is not an object'
  if (!isText(op.op) || OP_NAMES.indexOf(op.op) < 0) return 'unknown op'
  const idError = textError('id', op.id, true)
  if (idError) return idError
  if (op.op === 'add') {
    if (op.id.indexOf('|') >= 0) return 'the sign "|" is not allowed in the id'
    for (const name of ['w', 'pl']) {
      const error = textError(name, op[name], true)
      if (error) return error
    }
    for (const name of ['zdanie', 'zdaniePl']) {
      const error = textError(name, op[name], false)
      if (error) return error
    }
    return ''
  }
  if (op.op === 'edit') {
    if (EDIT_FIELDS.indexOf(op.field) < 0) return 'field must be one of w, pl, zdanie, zdaniePl'
    if (map[op.field] < 0) return `the sheet has no column for ${op.field}`
    if (!isText(op.from)) return 'from is required'
    if (!isText(op.to)) return 'to is required'
    return textError('from', op.from, false) || textError('to', op.to, false)
  }
  if (op.op === 'image') {
    if (op.to !== '') return 'only clearing the image (to: "") is allowed'
    if (!isText(op.from)) return 'from is required'
    return textError('from', op.from, false)
  }
  if (op.op === 'photo') {
    if (!isText(op.type) || !own(PHOTO_TYPES, op.type)) return 'type must be image/jpeg or image/png'
    if (!isText(op.data) || !op.data) return 'data is required'
    if (op.data.length > MAX_PHOTO_DATA) return `data is longer than ${MAX_PHOTO_DATA} characters`
    if (op.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(op.data)) return 'data is not base64'
  }
  return ''
}

function findWord(table, id) {
  for (const row of table.rows.concat(table.added)) {
    if (!row.removed && row.id === id) return row
  }
  return null
}

function setField(row, field, value, index) {
  row[field] = isText(value) ? value : PENDING_PHOTO
  const before = own(row.sets, field) ? row.sets[field].ops : []
  row.sets[field] = { value, ops: before.concat(index) }
}

// Applies one op to the table in memory. The sheet is written later, in commitChanges.
function applyOp(table, op, index) {
  const error = opError(op, table.map)
  if (error) return { status: 'invalid', error }
  const id = op.id.trim()
  const row = findWord(table, id)
  if (op.op === 'add') {
    // The sheet wins: a word that is there already is not touched.
    if (row) return { status: 'exists' }
    const text = (value) => (isText(value) ? value.trim() : '')
    const word = { nr: 0, id, w: op.w.trim(), pl: op.pl.trim(), zdanie: text(op.zdanie), zdaniePl: text(op.zdaniePl) }
    table.added.push(Object.assign(word, { zdjecie: '', sets: {}, removed: false, removedBy: -1, filled: false }))
    return { status: 'done' }
  }
  if (!row) return { status: 'missing' }
  if (op.op === 'remove') {
    row.removed = true
    row.removedBy = index
    return { status: 'done' }
  }
  if (op.op === 'photo') {
    setField(row, 'zdjecie', { photo: { id, type: op.type, data: op.data } }, index)
    return { status: 'done' }
  }
  const field = op.op === 'image' ? 'zdjecie' : op.field
  if (row[field] !== op.from.trim()) return { status: 'skipped' }
  setField(row, field, op.to.trim(), index)
  return { status: 'done' }
}

// The Drive folder for photos: the saved one, else a new one in My Drive (also when the saved one is in the trash).
function photoFolder(services) {
  const saved = services.properties.get(PHOTO_FOLDER_PROPERTY)
  if (saved && services.drive.folderExists(saved)) return saved
  const id = services.drive.createFolder(PHOTO_FOLDER_NAME)
  services.properties.set(PHOTO_FOLDER_PROPERTY, id)
  return id
}

function photoName(id, type) {
  const safe = id.replace(/[\\/:*?"<>|#%\u0000-\u001f]/g, '_').slice(0, 100)
  return `${safe}.${PHOTO_TYPES[type]}`
}

const driveLink = (fileId) => `https://drive.google.com/file/d/${fileId}/view`

// The Drive file id of a link (/file/d/<id>/..., open?id=<id>, uc?id=<id>&...), '' for anything else.
function driveFileId(link) {
  const text = String(link == null ? '' : link).trim()
  if (!DRIVE_HOST.test(text)) return ''
  const path = text.match(/^[^?#]*\/file\/(?:u\/\d+\/)?d\/([\w-]{10,})/)
  if (path) return path[1]
  const query = text.match(/^[^?#]*\/(?:open|uc)\?(?:[^#]*&)?id=([\w-]{10,})/)
  return query ? query[1] : ''
}

// The sheet row that is still the expected one: at nr, or found again when other edits moved it. 0 when it is gone.
function locateRow(sheet, nr, matches) {
  if (matches(sheet.row(nr))) return nr
  const values = sheet.read()
  for (let index = 1; index < values.length; index++) {
    if (matches(values[index])) return index + 1
  }
  return 0
}

// Writes the table to the sheet. Claude edits the sheet at the same time without the lock (it appends and deletes
// rows), so every write and delete first checks that the row is still the one it was, and follows it when it moved.
// Order: ids, cells, deletes from the bottom up, then the new rows in one block at the end.
function commitChanges(table, ops, results, services) {
  const sheet = services.sheet
  const map = table.map
  const missing = (index) => {
    results[index] = { status: 'missing' }
  }
  const hasId = (id) => (cells) => cellText(cells, map.id) === id
  let folder = ''
  const save = (entry) => {
    const photo = entry.value.photo
    try {
      folder = folder || photoFolder(services)
      const link = driveLink(services.drive.save(folder, photoName(photo.id, photo.type), photo.type, photo.data))
      for (const index of entry.ops) if (ops[index].op === 'photo') results[index] = { status: 'done', link }
      return link
    } catch (error) {
      const failed = { status: 'invalid', error: `photo not saved: ${errorText(error)}` }
      for (const index of entry.ops) if (ops[index].op === 'photo') results[index] = failed
      return null
    }
  }

  for (const row of table.rows) {
    if (!row.filled) continue
    const nr = locateRow(sheet, row.nr, (cells) => cellText(cells, map.id) === '' && cellText(cells, map.w) === row.id)
    if (nr) sheet.write(nr, map.id + 1, [row.id])
  }

  for (const row of table.rows) {
    const fields = Object.keys(row.sets)
    if (row.removed || !fields.length) continue
    const nr = locateRow(sheet, row.nr, hasId(row.id))
    if (!nr) {
      for (const field of fields) row.sets[field].ops.forEach(missing)
      continue
    }
    for (const field of fields) {
      const entry = row.sets[field]
      const value = isText(entry.value) ? entry.value : save(entry)
      if (value !== null) sheet.write(nr, map[field] + 1, [value])
    }
  }

  const removed = table.rows.filter((row) => row.removed).sort((a, b) => b.nr - a.nr)
  for (const row of removed) {
    const nr = locateRow(sheet, row.nr, hasId(row.id))
    if (nr) sheet.remove(nr)
    else missing(row.removedBy)
  }

  const added = table.added.filter((row) => !row.removed)
  if (!added.length) return
  const block = added.map((row) => {
    const cells = []
    for (let column = 0; column < table.width; column++) cells.push('')
    for (const field of FIELDS) {
      if (map[field] < 0) continue
      let value = row[field]
      if (value === PENDING_PHOTO) value = save(row.sets.zdjecie) || ''
      cells[map[field]] = value
    }
    return cells
  })
  sheet.append(block)
}

function answerRows(values) {
  if (isBlank(values)) return []
  return readRows(values, headerMap(values[0]))
}

// The sync action, inside the lock: header, ids, ops, writes, then the rows as the sheet is now.
function runSync(ops, services) {
  const sheet = services.sheet
  const read = sheet.read()
  if (!isBlank(read)) {
    const found = headerMap(read[0])
    if (found.w < 0 || found.pl < 0) return { error: 'no-columns' }
  }
  const adds = headersToAdd(read, ['zdjecie', 'id'])
  if (isBlank(read)) sheet.write(1, 1, DEFAULT_HEADERS)
  else for (const add of adds) sheet.write(1, add.column, [add.name])
  const values = withHeaders(read, adds)

  const map = headerMap(values[0])
  const width = values.reduce((most, row) => Math.max(most, row.length), 0)
  const rows = readRows(values, map).map((word) =>
    Object.assign(word, { sets: {}, removed: false, removedBy: -1, filled: false }),
  )
  for (const row of idsToFill(rows)) {
    row.id = row.w
    row.filled = true
  }
  const table = { map, width, rows, added: [] }
  const results = ops.map((op, index) => applyOp(table, op, index))
  commitChanges(table, ops, results, services)
  return { data: { rows: answerRows(sheet.read()), results, sheet: sheet.url() } }
}

const photoFailure = (error) => ({ error })

function drivePhoto(link, fileId, services) {
  const folder = services.properties.get(PHOTO_FOLDER_PROPERTY)
  let file = null
  try {
    file = services.drive.file(fileId)
  } catch (error) {
    file = null
  }
  if (!file) return photoFailure('no-photo')
  // Only files from the photo folder: a leaked key must not open other files of the owner's Drive.
  if (!folder || file.parents.indexOf(folder) < 0) return photoFailure('not-allowed')
  if (file.trashed) return photoFailure('no-photo')
  const type = String(file.type || '').toLowerCase()
  if (type.indexOf('image/') !== 0) return photoFailure('not-image')
  if (file.size > MAX_PHOTO_BYTES) return photoFailure('too-big')
  return { data: { link, type, data: file.data() } }
}

function webPhoto(link, services) {
  let response
  try {
    response = services.fetch(link)
  } catch (error) {
    return photoFailure('fetch-failed')
  }
  if (response.code !== 200) return photoFailure('fetch-failed')
  const type = String(response.type || '').split(';')[0].trim().toLowerCase()
  if (!/^image\/[\w.+-]+$/.test(type)) return photoFailure('not-image')
  if (response.size > MAX_PHOTO_BYTES) return photoFailure('too-big')
  return { data: { link, type, data: response.data() } }
}

// The photo action: the photo of the word with this id. Chosen by the word only, never by a file id from the request.
function runPhoto(id, services) {
  const values = services.sheet.read()
  if (isBlank(values)) return photoFailure('no-photo')
  const map = headerMap(values[0])
  if (map.w < 0 || map.pl < 0) return { error: 'no-columns' }
  const row = readRows(values, map).find((word) => word.id === id)
  if (!row || !row.zdjecie) return photoFailure('no-photo')
  const link = row.zdjecie
  const fileId = driveFileId(link)
  if (fileId) return drivePhoto(link, fileId, services)
  if (DRIVE_HOST.test(link)) return photoFailure('not-allowed')
  if (/^https?:\/\/\S+$/i.test(link)) return webPhoto(link, services)
  return photoFailure('not-allowed')
}

// The whole web app request: the body text in, the answer JSON text out.
// services: { sheet, drive, fetch, properties, lock } (see main.js for the real ones).
function handleRequest(body, services) {
  const request = parseRequest(body)
  if (!request) return failureText('bad-request')
  try {
    if (!keyMatches(request.key, services.properties.get(KEY_PROPERTY))) return failureText('bad-key')
    let outcome
    if (request.action === 'photo') {
      outcome = runPhoto(request.id, services)
    } else {
      if (!services.lock.take(LOCK_WAIT_MS)) return failureText('busy')
      try {
        outcome = runSync(request.ops, services)
      } finally {
        services.lock.release()
      }
    }
    if (outcome.error) return failureText(outcome.error)
    return answerText({ ok: true, data: outcome.data })
  } catch (error) {
    return failureText('internal', errorText(error))
  }
}

// The link for the phone (Fiszki > Połącz z telefonem).
function connectLink(deploymentId, key) {
  return `${APP_URL}#/connect?s=${encodeURIComponent(deploymentId)}&k=${key}`
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}
