// T16: the Google Sheet "Fiszki" is the database of the user's own words. A script bound to the sheet (apps-script/)
// is a small web app: the app sends it the changes made on the phone and gets all rows back in the same answer.
// No DOM, tested in Node (sheet.test.mjs).
//
// The link from the sheet menu (Fiszki > Połącz z telefonem) carries the script address and a secret key:
// https://magic-lewko.github.io/magic-mini-fiszki/#/connect?s=<script>&k=<key>. It stays on the phone and in a backup.
//
// Protocol (version 1, the contract with apps-script/): a POST with a text/plain JSON body, so the browser sends no
// preflight. { v, key, action: 'sync', ops } answers { v, ok: true, data: { rows, results } }, and
// { v, key, action: 'photo', id } answers { v, ok: true, data: { link, type, data } }. An error is
// { v, ok: false, error, message? }. A row is { nr, id, w, pl, zdanie, zdaniePl, zdjecie }.
//
// The id of a sheet row is the id of the word in the app: the script fills an empty id with the English word, so
// progress (kept by id) matches, and a fixed typo in the english column keeps it. A word is marked `wArkuszu` once
// a full answer of the script had it. Only a marked word can disappear when its row is gone: a word added on the
// phone and not sent yet never does.

import { normalizeWord } from './words.js'
import { BUILT_IN_DECK, SHEET_DECK, deckOfWord, isSkipped } from './study.js'

export { SHEET_DECK }

export const APP_LINK = 'https://magic-lewko.github.io/magic-mini-fiszki/'
export const PROTOCOL_VERSION = 1
// Limits of one request, the same as in the script (apps-script/core.js).
export const MAX_OPS = 200
export const MAX_PHOTO_OPS = 3
// More words than this gone from the sheet at once is more likely a mistake (a sorted range pasted over, a deleted
// tab) than a wish, so the app asks first.
export const MAX_HIDE_WITHOUT_ASKING = 10
// The columns of a sheet row that the app sends and takes. A photo has its own operations.
export const SHEET_FIELDS = ['w', 'pl', 'zdanie', 'zdaniePl']

const SCRIPT_ID = /^[A-Za-z0-9_-]{20,200}$/
const KEY = /^[A-Za-z0-9_-]{32,128}$/

// The script address and the key from a pasted link. { old: true } for a link to the sheet itself (the T13 way, which
// no longer works), null for anything else.
export function parseConnectLink(text) {
  const s = String(text ?? '').trim()
  if (/docs\.google\.com\/spreadsheets\//.test(s)) return { old: true }
  const script = s.match(/[?&#/]s=([^&#\s]+)/)?.[1] || ''
  const key = s.match(/[?&#]k=([^&#\s]+)/)?.[1] || ''
  let decoded = script
  try {
    decoded = decodeURIComponent(script)
  } catch {
    return null
  }
  if (!SCRIPT_ID.test(decoded) || !KEY.test(key)) return null
  return { script: decoded, key }
}

// The link kept in the settings: always the same form, whatever the user pasted.
export const connectLink = ({ script, key }) => `${APP_LINK}#/connect?s=${encodeURIComponent(script)}&k=${key}`

// The address of the spreadsheet, which the script sends for "Open sheet".
export const isSheetAddress = (text) => /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]{20,}/.test(String(text ?? '').trim())

export const scriptUrl = (script) => `https://script.google.com/macros/s/${encodeURIComponent(script)}/exec`

export const syncBody = (link, ops) => JSON.stringify({ v: PROTOCOL_VERSION, key: link.key, action: 'sync', ops })
export const photoBody = (link, id) => JSON.stringify({ v: PROTOCOL_VERSION, key: link.key, action: 'photo', id })

// The answer of the script as { ok: true, data } or { ok: false, error, message }. Before the owner agrees to the
// permissions, and when the script is not deployed, Google answers with an HTML page instead of JSON.
export function readAnswer(text) {
  let answer
  try {
    answer = JSON.parse(text)
  } catch {
    return { ok: false, error: 'not-ready', message: '' }
  }
  if (!answer || typeof answer !== 'object' || answer.v !== PROTOCOL_VERSION) return { ok: false, error: 'not-ready', message: '' }
  if (answer.ok === true && answer.data && typeof answer.data === 'object') return { ok: true, data: answer.data }
  return { ok: false, error: typeof answer.error === 'string' ? answer.error : 'internal', message: typeof answer.message === 'string' ? answer.message : '' }
}

const ERROR_TEXTS = {
  'bad-key': 'The link no longer works. In the sheet open Fiszki > Połącz z telefonem and paste the new link here.',
  'not-ready': 'The sheet script is not ready. On a computer open the sheet, use Fiszki > Połącz z telefonem once and allow access.',
  busy: 'The sheet is busy. The app tries again in a moment.',
  'no-columns': 'The first row of the sheet must name the columns english and polish.',
  'bad-request': 'The sheet script did not take the changes. They wait on the phone. Update the app and try again.',
  // A script the owner has not allowed yet answers 403 without CORS, which the browser shows as a network error.
  network:
    'Could not reach the sheet. Check the internet. If it works, on a computer open the sheet and use Fiszki > Połącz z telefonem once to allow the script. The changes wait on the phone.',
  offline: 'No internet. The changes wait on the phone and go to the sheet when the internet is back.',
}

export const syncErrorText = (error, message = '') =>
  ERROR_TEXTS[error] || `The sheet script failed${message ? `: ${message}` : ''}. The changes wait on the phone.`

// Rows of the script into words: { words, errors: [{ nr, error }], keep }. `keep` has the ids of rows with an error,
// so a word does not disappear from the app only because its row is broken for a moment.
export function wordsFromRows(rows) {
  const result = { words: [], errors: [], keep: new Set() }
  const firstRow = new Map()
  const englishRow = new Map()
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row !== 'object') continue
    const nr = Number(row.nr) || 0
    const id = typeof row.id === 'string' ? row.id.trim() : ''
    const raw = { id, w: row.w, pl: row.pl, zdanie: row.zdanie, zdaniePl: row.zdaniePl }
    if (!id) {
      // The script leaves the id empty when another row already has this word, or when the word has a "|".
      const w = String(row.w ?? '').trim()
      const error = !w ? 'no English word' : w.includes('|') ? 'the sign "|" is not allowed in the word' : `repeated word "${w}"${englishRow.has(w) ? ` (first time: row ${englishRow.get(w)})` : ''}`
      result.errors.push({ nr, error })
      continue
    }
    const { word, error } = normalizeWord(raw, SHEET_DECK)
    if (error) {
      result.errors.push({ nr, error })
      result.keep.add(id)
      continue
    }
    if (firstRow.has(id)) {
      result.errors.push({ nr, error: `repeated word "${id}" (first time: row ${firstRow.get(id)})` })
      continue
    }
    firstRow.set(id, nr)
    englishRow.set(word.w, nr)
    const photo = typeof row.zdjecie === 'string' ? row.zdjecie.trim() : ''
    if (photo) word.zdjecie = photo
    result.words.push(word)
  }
  return result
}

const same = (a, b) => (a ?? '') === (b ?? '')

// The row content and the photo of a sheet word on a word of the app. The built-in deck keeps its own content (it has
// meanings, transcriptions and parts of speech), and only gets the mark that lets it into study at once (T13).
function joinRow(old, row) {
  const next = { ...old, wArkuszu: true }
  if (deckOfWord(old) === BUILT_IN_DECK) next.zArkusza = true
  else {
    for (const field of SHEET_FIELDS) {
      if (row[field] !== undefined) next[field] = row[field]
      else delete next[field]
    }
  }
  if (row.zdjecie) next.zdjecie = row.zdjecie
  else delete next.zdjecie
  return next
}

const changedContent = (a, b) => SHEET_FIELDS.some((f) => !same(a[f], b[f])) || !same(a.zdjecie, b.zdjecie)

// The word without the sheet: a built-in word goes back to its normal place, any other word leaves the library.
function withoutSheet(word) {
  const next = withoutRow(word)
  delete next.zArkusza
  return next
}

// A word in the trash whose row is gone keeps `zArkusza`, so "Restore" brings it back to study and to the sheet.
function withoutRow(word) {
  const next = { ...word }
  delete next.wArkuszu
  delete next.zdjecie
  return next
}

// The rows of a full answer into the library. The sheet wins: new rows become words of the sheet deck at the end of
// the study order, and a changed row changes its word. A marked word whose row is gone disappears (`hide`), except
// the ids in `protect` (changes still waiting to be sent, rows with an error). A word in the trash (`skipped`) stays in
// the library without the mark, so "Restore" can bring it back. Progress is kept by id in the save, so nothing here
// touches it: a word that comes back finds its cards.
// Returns { words, added, updated, unlocked, unchanged, missing, hidden, changed }. `missing` are the words that
// leave (or would leave, with `hide` false) the study.
export function mergeSheet(current, incoming, { protect = new Set(), hide = true, skipped = {} } = {}) {
  const positions = new Map(current.map((w, i) => [w.id, i]))
  const words = [...current]
  const counts = { added: 0, updated: 0, unlocked: 0, unchanged: 0 }
  let changed = false
  const seen = new Set()
  for (const row of incoming) {
    seen.add(row.id)
    const i = positions.get(row.id)
    if (i === undefined) {
      positions.set(row.id, words.length)
      words.push({ ...row, talia: SHEET_DECK, wArkuszu: true })
      counts.added += 1
      changed = true
      continue
    }
    const old = words[i]
    const next = joinRow(old, row)
    if (deckOfWord(old) === BUILT_IN_DECK && !old.zArkusza) counts.unlocked += 1
    else if (changedContent(old, next)) counts.updated += 1
    else counts.unchanged += 1
    if (JSON.stringify(old) !== JSON.stringify(next)) {
      words[i] = next
      changed = true
    }
  }
  const gone = words.filter((w) => w.wArkuszu && !seen.has(w.id) && !protect.has(w.id))
  const missing = gone.filter((w) => !isSkipped(skipped, w.id))
  let hidden = 0
  if (gone.length) {
    const goneIds = new Set((hide ? gone : gone.filter((w) => isSkipped(skipped, w.id))).map((w) => w.id))
    const kept = []
    for (const w of words) {
      if (!goneIds.has(w.id)) kept.push(w)
      else if (isSkipped(skipped, w.id)) kept.push(withoutRow(w))
      else if (deckOfWord(w) === BUILT_IN_DECK) kept.push(withoutSheet(w))
      if (goneIds.has(w.id) && !isSkipped(skipped, w.id)) hidden += 1
    }
    if (goneIds.size) {
      words.length = 0
      words.push(...kept)
      changed = true
    }
  }
  return { words, ...counts, missing, hidden, changed }
}

// Operations for the queue. Every one names the word by its id.

export function addOp(word) {
  const op = { op: 'add', id: word.id, w: word.w, pl: word.pl }
  if (word.zdanie) op.zdanie = word.zdanie
  if (word.zdaniePl) op.zdaniePl = word.zdaniePl
  return op
}

export const removeOp = (id) => ({ op: 'remove', id })

// A changed word (pasted again with a new translation) as edits field by field. `from` is the value the app knew,
// so the script changes a cell only when nobody changed it in the sheet in the meantime: the sheet wins.
export function editOps(old, next) {
  if (!old.wArkuszu) return []
  return SHEET_FIELDS.filter((f) => !same(old[f], next[f])).map((field) => ({ op: 'edit', id: old.id, field, from: old[field] ?? '', to: next[field] ?? '' }))
}

// The changes of adding or pasting words, for the sheet: a new word is added, a changed word of the sheet gets its
// edits, and a changed own word the sheet does not confirm yet is sent again (its first add may still wait). Built-in
// words are not sent: they are already in the app.
export function changeOps(before, after) {
  const ops = []
  for (const w of after) {
    const old = before.get(w.id)
    if (!old) ops.push(addOp(w))
    else if (deckOfWord(old) === BUILT_IN_DECK) continue
    else if (old.wArkuszu) ops.push(...editOps(old, w))
    else if (SHEET_FIELDS.some((f) => !same(old[f], w[f]))) ops.push(addOp(w))
  }
  return ops
}

// "Remove" in the word list takes the row out of the sheet too, when the sheet has it or may get it: an own word, or a
// built-in word asked for in the sheet (also one added in the app whose add still waits).
export const inSheet = (word) => !!word && (word.wArkuszu === true || word.zArkusza === true || deckOfWord(word) !== BUILT_IN_DECK)

// The own words the sheet does not have yet, for the first connection: words of every deck except the built-in one,
// without the words in the trash.
export const uploadOps = (words, skipped = {}) =>
  words.filter((w) => deckOfWord(w) !== BUILT_IN_DECK && !w.wArkuszu && !isSkipped(skipped, w.id)).map(addOp)

// New operations at the end of the queue. A word added again before the first add was sent replaces it, so the sheet
// gets the last content. A remove drops every change of its word still waiting: the row goes anyway, and a waiting
// add or photo would only bring it back for a moment.
export function enqueue(queue, ops) {
  let result = [...queue]
  for (const op of ops) {
    if (op.op === 'add') result = result.filter((o) => !(o.op === 'add' && o.id === op.id))
    if (op.op === 'remove') result = result.filter((o) => o.id !== op.id)
    result.push(op)
  }
  return result
}

// The ids that still wait to be sent: their words must not disappear before the sheet has them.
export const waitingIds = (queue) => new Set(queue.filter((o) => o.op !== 'remove').map((o) => o.id))

// The next request: at most MAX_OPS operations and MAX_PHOTO_OPS photos, in the queue order.
export function nextBatch(queue) {
  const batch = []
  let photos = 0
  for (const op of queue) {
    if (batch.length >= MAX_OPS) break
    if (op.op === 'photo') {
      if (photos >= MAX_PHOTO_OPS) break
      photos += 1
    }
    batch.push(op)
  }
  return batch
}

// After an answer: the sent operations leave the queue. 'done', 'exists', 'missing' and 'skipped' are all a final
// answer (the sheet wins), 'invalid' is reported, and a sent photo gives its link. The queue may have changed during
// the request, so the sent operations are found by identity, not by place.
export function afterAnswer(queue, sent, results) {
  const sentSet = new Set(sent)
  const rest = queue.filter((op) => !sentSet.has(op))
  const errors = []
  const links = []
  sent.forEach((op, i) => {
    const r = Array.isArray(results) ? results[i] : null
    if (r?.status === 'invalid') errors.push(`"${op.id}": the sheet did not take the change (${r.error || 'invalid'})`)
    if (op.op === 'photo' && r?.status === 'done' && typeof r.link === 'string') links.push({ id: op.id, link: r.link })
  })
  return { queue: rest, errors, links }
}

// The words to send again when the user does not want them to disappear: rows deleted by mistake come back.
export const restoreOps = (words) => words.map(addOp)

// True when the app runs from the Home Screen. On the iPhone, Safari and the Home Screen app keep separate data, so
// a link opened in Safari must not connect Safari.
export const isStandalone = (nav, matchMedia) => nav?.standalone === true || !!matchMedia?.('(display-mode: standalone)')?.matches
