// Words from a Google Sheet (T13). Claude (or the user) adds rows to the sheet, and the app reads it as CSV through
// the link of a sheet shared as "Anyone with the link can view". No DOM, tested in Node (sheet.test.mjs).
//
// The first row names the columns: english, polish, sentence, sentence pl (order free, other columns are skipped).
// Sheet words go to their own deck, which has no seasons. A word that is already in another deck (for example the
// built-in one) keeps its content there and only gets the mark `zArkusza`, which lets it into study at once, also
// when it is a basic A1/A2 word or stands in a later season.

import { CONTENT_FIELDS, normalizeWord } from './words.js'
import { SHEET_DECK, deckOfWord } from './study.js'

export { SHEET_DECK }

// Header names (lowercase, with "_", "-" and "." read as spaces) and the word field each one fills.
const COLUMNS = {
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
  level: 'poziom',
}

const headerKey = (h) => String(h ?? '').trim().toLowerCase().replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ')

// The sheet id and the tab (gid) from a pasted link. Returns null when the text is not a link to a Google Sheet.
export function sheetAddress(link) {
  const s = String(link ?? '').trim()
  const id = s.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/)?.[1] || (/^[A-Za-z0-9_-]{30,}$/.test(s) ? s : '')
  if (!id) return null
  const gid = s.match(/[#&?]gid=(\d+)/)?.[1] || ''
  return { id, gid }
}

// The CSV of a shared sheet: Google answers it with CORS and without cache. `headers=1` stops Google from joining
// the first rows into one header when every column holds text.
export const csvUrl = ({ id, gid }) => `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&headers=1${gid ? `&gid=${gid}` : ''}`

// The link kept in the settings: always the same form, whatever the user pasted.
export const sheetLink = ({ id, gid }) => `https://docs.google.com/spreadsheets/d/${id}/edit${gid ? `#gid=${gid}` : ''}`

// CSV by RFC 4180: fields in quotes may hold commas, quotes ("") and line breaks.
export function parseCsv(input) {
  const s = String(input ?? '').replace(/^﻿/, '')
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c !== '"') field += c
      else if (s[i + 1] === '"') {
        field += '"'
        i += 1
      } else quoted = false
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i += 1
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (field || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

// Words from the CSV of the sheet: { words, errors: [{ nr, error }], generalError }. `nr` is the row number in the
// sheet, so the user finds the row at once. Empty rows are skipped quietly.
export function wordsFromSheet(csv) {
  const rows = parseCsv(csv)
  const result = { words: [], errors: [], generalError: '' }
  if (!rows.length) {
    result.generalError = 'The sheet is empty.'
    return result
  }
  const fields = rows[0].map((h) => COLUMNS[headerKey(h)] || '')
  if (!fields.includes('w') || !fields.includes('pl')) {
    result.generalError = 'The first row of the sheet must name the columns english and polish.'
    return result
  }
  const firstRow = new Map()
  rows.slice(1).forEach((row, i) => {
    const nr = i + 2
    if (row.every((cell) => !cell.trim())) return
    const raw = {}
    fields.forEach((field, j) => {
      if (field && raw[field] === undefined) raw[field] = row[j] ?? ''
    })
    const { word, error } = normalizeWord(raw, SHEET_DECK)
    if (error) {
      result.errors.push({ nr, error })
      return
    }
    if (firstRow.has(word.id)) {
      result.errors.push({ nr, error: `repeated word "${word.id}" (first time: row ${firstRow.get(word.id)})` })
      return
    }
    firstRow.set(word.id, nr)
    result.words.push(word)
  })
  return result
}

const content = (word, field) => (typeof word[field] === 'object' ? JSON.stringify(word[field]) : word[field] ?? '')

// Sheet words into the library. New words go to the end of the study order in the sheet deck. A word already in the
// sheet deck gets the new content (a field empty in the sheet keeps the old value, like pasting). A word of another
// deck keeps its content and only gets the mark `zArkusza`. Nothing is ever removed: a row deleted from the sheet
// leaves its word in the app. Progress is kept separately by id, so it is not touched.
export function mergeSheet(current, incoming) {
  const positions = new Map(current.map((w, i) => [w.id, i]))
  const words = [...current]
  const counts = { added: 0, updated: 0, unlocked: 0, unchanged: 0 }
  for (const w of incoming) {
    const i = positions.get(w.id)
    if (i === undefined) {
      positions.set(w.id, words.length)
      words.push({ ...w, talia: SHEET_DECK })
      counts.added += 1
      continue
    }
    const old = words[i]
    if (deckOfWord(old) !== SHEET_DECK) {
      if (old.zArkusza) counts.unchanged += 1
      else {
        words[i] = { ...old, zArkusza: true }
        counts.unlocked += 1
      }
      continue
    }
    const joined = { ...old }
    for (const field of CONTENT_FIELDS) {
      if (w[field] !== undefined) joined[field] = w[field]
    }
    if (CONTENT_FIELDS.some((field) => content(joined, field) !== content(old, field))) {
      words[i] = joined
      counts.updated += 1
    } else counts.unchanged += 1
  }
  return { words, ...counts }
}
