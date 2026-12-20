// The Google Sheet "Fiszki" as the database of words (T13, T16, T17): the link, the script answers, rows into words,
// merging into the library (adding, changing, hiding, coming back), the queue of changes and study. Run: node --test
process.env.TZ = 'Europe/Warsaw'

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { przypomnienie as recall } from './lib/fsrs.mjs'
import {
  MAX_OPS,
  MAX_PHOTO_OPS,
  SHEET_DECK,
  addOp,
  afterAnswer,
  changeOps,
  connectLink,
  editOps,
  enqueue,
  inSheet,
  isSheetAddress,
  isStandalone,
  mergeSheet,
  nextBatch,
  parseConnectLink,
  readAnswer,
  removeOp,
  restoreOps,
  scriptUrl,
  syncBody,
  syncErrorText,
  uploadOps,
  waitingIds,
  wordsFromRows,
} from './src/sheet.js'
import { normalizeWord } from './src/words.js'
import * as s from './src/study.js'
import * as storage from './src/storage.js'
import { syncedText } from './src/text.js'

const SCRIPT = 'AKfycbFakeScriptId0123456789_-abcdefghijklmnop'
const KEY = 'a'.repeat(32) + '0123456789abcdef0123456789abcdef'
const LINK = `https://magic-lewko.github.io/magic-mini-fiszki/#/connect?s=${SCRIPT}&k=${KEY}`
const SHEET_URL = 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd/edit'
const row = (nr, id, w, pl, more = {}) => ({ nr, id, w, pl, zdanie: '', zdaniePl: '', zdjecie: '', ...more })
const BUILT = s.BUILT_IN_DECK

test('T16: the link from the sheet menu gives the script and the key, a link to the sheet itself is the old way', () => {
  assert.deepEqual(parseConnectLink(LINK), { script: SCRIPT, key: KEY })
  assert.deepEqual(parseConnectLink(`  ${LINK.replace(SCRIPT, encodeURIComponent(SCRIPT))}\n`), { script: SCRIPT, key: KEY })
  assert.deepEqual(parseConnectLink(SHEET_URL), { old: true })
  assert.equal(parseConnectLink('not a link'), null)
  assert.equal(parseConnectLink(LINK.replace(KEY, 'short')), null, 'a key shorter than 32 signs')
  assert.equal(parseConnectLink(LINK.replace(`k=${KEY}`, '')), null)
  assert.equal(connectLink(parseConnectLink(LINK)), LINK)
  assert.equal(scriptUrl(SCRIPT), `https://script.google.com/macros/s/${SCRIPT}/exec`)
  assert.deepEqual(JSON.parse(syncBody({ script: SCRIPT, key: KEY }, [])), { v: 1, key: KEY, action: 'sync', ops: [] })
  assert.ok(isSheetAddress(SHEET_URL) && !isSheetAddress('https://example.com/spreadsheets/d/x'))
})

test('T16: the script answer, an error, and the HTML page Google gives before the owner allows the script', () => {
  assert.deepEqual(readAnswer(JSON.stringify({ v: 1, ok: true, data: { rows: [] } })), { ok: true, data: { rows: [] } })
  assert.deepEqual(readAnswer(JSON.stringify({ v: 1, ok: false, error: 'bad-key' })), { ok: false, error: 'bad-key', message: '' })
  assert.equal(readAnswer('<!DOCTYPE html><title>Sign in</title>').error, 'not-ready')
  assert.equal(readAnswer(JSON.stringify({ v: 2, ok: true, data: {} })).error, 'not-ready')
  assert.match(syncErrorText('bad-key'), /Połącz z telefonem/)
  assert.match(syncErrorText('internal', 'boom'), /failed: boom/)
})

test('T16: rows into words, a broken row is reported with its number and keeps its word', () => {
  const r = wordsFromRows([
    row(2, 'commute', 'commute', 'dojeżdżać', { zdanie: 'I commute.', zdaniePl: 'Dojeżdżam.', zdjecie: 'https://drive.google.com/file/d/x/view' }),
    row(3, 'apple', 'apple', ''),
    row(4, '', 'commute', 'drugi raz'),
    row(5, 'commute', 'commute', 'kopia'),
    row(6, '', 'a|b', 'x'),
  ])
  assert.deepEqual(r.words, [{ id: 'commute', w: 'commute', pl: 'dojeżdżać', zdanie: 'I commute.', zdaniePl: 'Dojeżdżam.', talia: SHEET_DECK, zdjecie: 'https://drive.google.com/file/d/x/view' }])
  assert.deepEqual(r.errors.map((e) => e.nr), [3, 4, 5, 6])
  assert.match(r.errors[1].error, /repeated word "commute" \(first time: row 2\)/)
  assert.match(r.errors[3].error, /"\|"/)
  assert.deepEqual([...r.keep], ['apple'], 'a row with its id and an error does not count as deleted')
})

test('T16 AC2, AC7: new rows come at the end in the sheet deck, the sheet changes its own words and wins', () => {
  const current = [
    { id: 'apple', w: 'apple', pl: 'jabłko', poziom: 'A1', zdanie: 'An apple a day.', talia: BUILT },
    { id: 'commute', w: 'commute', pl: 'dojeżdżać', zdanie: 'Old sentence.', talia: SHEET_DECK, wArkuszu: true },
    { id: 'mine', w: 'mine', pl: 'moje', zdanie: 'It is mine.', ipa: 'maɪn', talia: 'Pasted 2026-11-01', wArkuszu: true },
  ]
  const rows = wordsFromRows([row(2, 'apple', 'apple', 'coś innego'), row(3, 'commute', 'commute', 'dojeżdżać (do pracy)'), row(4, 'mine', 'mine', 'mój'), row(5, 'reluctant', 'reluctant', 'niechętny')]).words
  const m = mergeSheet(current, rows)
  assert.deepEqual([m.added, m.updated, m.unlocked, m.unchanged, m.hidden], [1, 2, 1, 0, 0])
  assert.deepEqual(m.words.map((w) => w.id), ['apple', 'commute', 'mine', 'reluctant'])
  assert.deepEqual(m.words[0], { ...current[0], zArkusza: true, wArkuszu: true }, 'a built-in word keeps its content')
  assert.deepEqual(m.words[1], { id: 'commute', w: 'commute', pl: 'dojeżdżać (do pracy)', talia: SHEET_DECK, wArkuszu: true }, 'an empty sentence in the sheet clears it')
  assert.deepEqual(m.words[2], { id: 'mine', w: 'mine', pl: 'mój', ipa: 'maɪn', talia: 'Pasted 2026-11-01', wArkuszu: true }, 'an own word of another deck takes the sheet content')
  assert.deepEqual(m.words[3], { id: 'reluctant', w: 'reluctant', pl: 'niechętny', talia: SHEET_DECK, wArkuszu: true })
  const again = mergeSheet(m.words, rows)
  assert.deepEqual([again.added, again.updated, again.unchanged, again.changed], [0, 0, 4, false], 'the same sheet again changes nothing')
  assert.equal(current[1].pl, 'dojeżdżać', 'the current list is not changed in place')
  // A fixed typo in the english column keeps the id, so the word keeps its progress.
  const fixed = mergeSheet(m.words, [...rows.slice(0, 3), { ...rows[3], w: 'reluctantt' }])
  assert.deepEqual([fixed.words[3].id, fixed.words[3].w], ['reluctant', 'reluctantt'])
})

const NOW = new Date(2026, 8, 15, 10, 0)
const newIn = (keys, cards) => keys.filter((k) => !cards[k] || cards[k].stan === 'nowa')
const card = () => ({ stan: 'powtorka', termin: '2027-01-01T00:00:00.000Z', stabilnosc: 5, trudnosc: 5, powtorki: 2, pomylki: 0, krok: 0, ostatnio: '', wprowadzono: '2026-01-01T00:00:00.000Z' })

test('T16 AC3: a deleted row takes its word out of the app, and the word comes back with its progress with the row', () => {
  const words = [
    { id: 'apple', w: 'apple', pl: 'jabłko', poziom: 'B1', talia: BUILT, zArkusza: true, wArkuszu: true, zdjecie: 'https://x/a.jpg' },
    { id: 'commute', w: 'commute', pl: 'dojeżdżać', talia: SHEET_DECK, wArkuszu: true },
    { id: 'unsent', w: 'unsent', pl: 'niewysłane', talia: SHEET_DECK },
    { id: 'waiting', w: 'waiting', pl: 'czeka', talia: SHEET_DECK, wArkuszu: true },
    { id: 'broken', w: 'broken', pl: 'zepsuty', talia: SHEET_DECK, wArkuszu: true },
    { id: 'trashed', w: 'trashed', pl: 'w koszu', talia: SHEET_DECK, wArkuszu: true },
  ]
  const cards = { 'commute|en': card() }
  const m = mergeSheet(words, [], { protect: new Set(['waiting', 'broken']), skipped: { trashed: '2026-09-01' } })
  assert.deepEqual([m.hidden, m.missing.map((w) => w.id)], [2, ['apple', 'commute']])
  assert.deepEqual(m.words.map((w) => w.id), ['apple', 'unsent', 'waiting', 'broken', 'trashed'], 'a word never seen in the sheet, a waiting change and a broken row stay')
  assert.deepEqual(m.words[0], { id: 'apple', w: 'apple', pl: 'jabłko', poziom: 'B1', talia: BUILT }, 'a built-in word goes back to its normal place')
  assert.deepEqual(m.words[4], { id: 'trashed', w: 'trashed', pl: 'w koszu', talia: SHEET_DECK }, 'a word in the trash stays for "Restore", without the mark')
  assert.deepEqual(cards, { 'commute|en': card() }, 'progress is not touched')
  assert.ok(!s.buildSession({ words: m.words, cards, settings: { mowienie: false }, today: null, now: NOW, recall }).includes('commute|en'))
  // The row comes back (also typed again: the script gives it the same id) and finds its cards.
  const back = mergeSheet(m.words, wordsFromRows([row(2, 'commute', 'commute', 'dojeżdżać')]).words)
  assert.equal(back.added, 1)
  assert.equal(newIn(['commute|en'], cards).length, 0, 'the card is not new: the progress is back')
  // Without hiding, the words that would leave are only reported.
  const asked = mergeSheet(words, [], { hide: false, skipped: { trashed: '2026-09-01' } })
  assert.deepEqual([asked.hidden, asked.missing.length, asked.words.length], [0, 4, 6])
})

test('T16: the first answer of a new connection hides nothing, because no word is marked yet', () => {
  const words = [{ id: 'mine', w: 'mine', pl: 'moje', talia: 'Mine' }, { id: 'apple', w: 'apple', pl: 'jabłko', talia: BUILT, zArkusza: true }]
  const m = mergeSheet(words, [])
  assert.deepEqual([m.hidden, m.missing.length, m.words], [0, 0, words])
})

test('T16 AC4, AC6: changes for the sheet - adding, edits with the old value, removing, the first upload', () => {
  const before = new Map([
    ['apple', { id: 'apple', w: 'apple', pl: 'jabłko', talia: BUILT }],
    ['commute', { id: 'commute', w: 'commute', pl: 'dojeżdżać', talia: SHEET_DECK, wArkuszu: true }],
    ['fresh', { id: 'fresh', w: 'fresh', pl: 'świeży', talia: 'Mine' }],
  ])
  const after = [
    { id: 'apple', w: 'apple', pl: 'inne', talia: BUILT },
    { id: 'commute', w: 'commute', pl: 'dojeżdżać (do pracy)', zdanie: 'I commute.', talia: SHEET_DECK, wArkuszu: true },
    { id: 'fresh', w: 'fresh', pl: 'świeży, nowy', talia: 'Mine' },
    { id: 'eager', w: 'eager', pl: 'chętny', zdanie: 'She is eager.', talia: 'Mine' },
  ]
  assert.deepEqual(changeOps(before, after), [
    { op: 'edit', id: 'commute', field: 'pl', from: 'dojeżdżać', to: 'dojeżdżać (do pracy)' },
    { op: 'edit', id: 'commute', field: 'zdanie', from: '', to: 'I commute.' },
    { op: 'add', id: 'fresh', w: 'fresh', pl: 'świeży, nowy' },
    { op: 'add', id: 'eager', w: 'eager', pl: 'chętny', zdanie: 'She is eager.' },
  ])
  assert.deepEqual(editOps(after[2], { ...after[2], pl: 'x' }), [], 'a word the sheet does not confirm gets no edits')
  const library = [...after, { id: 'gone', w: 'gone', pl: 'kosz', talia: 'Mine' }]
  assert.deepEqual(uploadOps(library, { gone: '2026-09-01' }).map((o) => o.id), ['fresh', 'eager'], 'own words without the mark, without the trash and the built-in deck')
  assert.deepEqual(removeOp('fresh'), { op: 'remove', id: 'fresh' })
  assert.deepEqual(restoreOps([after[3]]), [addOp(after[3])])
  assert.ok(inSheet(after[1]) && inSheet(after[2]) && !inSheet(after[0]) && inSheet({ ...after[0], wArkuszu: true }))
  assert.ok(inSheet({ ...after[0], zArkusza: true }), 'a built-in word added in the app goes to the sheet before the sheet confirms it')
})

test('T16 AC4: a built-in word of the sheet in the trash keeps its place in study, so "Restore" brings it back to both', () => {
  const apple = { id: 'apple', w: 'apple', pl: 'jabłko', poziom: 'A1', talia: BUILT, zArkusza: true, wArkuszu: true, zdjecie: 'https://x/a.jpg' }
  const m = mergeSheet([apple], [], { skipped: { apple: '2026-09-01' } })
  assert.deepEqual(m.words, [{ id: 'apple', w: 'apple', pl: 'jabłko', poziom: 'A1', talia: BUILT, zArkusza: true }])
  assert.ok(inSheet(m.words[0]), 'Restore sends its row again')
  assert.ok(s.isAskedFor(m.words[0]), 'after Restore it is studied again, though it is an A1 word')
})

test('T16: removing a word drops its waiting add, edit and photo, so the row does not come back for a moment', () => {
  const q = enqueue([], [addOp({ id: 'a', w: 'a', pl: '1' }), { op: 'photo', id: 'a', type: 'image/jpeg', data: 'x' }, addOp({ id: 'b', w: 'b', pl: '1' })])
  assert.deepEqual(enqueue(q, [removeOp('a')]).map((o) => `${o.op}:${o.id}`), ['add:b', 'remove:a'])
  assert.deepEqual(enqueue(enqueue(q, [removeOp('a')]), [addOp({ id: 'a', w: 'a', pl: '2' })]).map((o) => `${o.op}:${o.id}`), ['add:b', 'remove:a', 'add:a'], 'Restore after Remove: both go, in order')
})

test('T16 AC5: the queue keeps the order, a word added again replaces its waiting add, parts keep the limits', () => {
  const q1 = enqueue([], [addOp({ id: 'a', w: 'a', pl: '1' }), removeOp('b'), addOp({ id: 'c', w: 'c', pl: '1' })])
  const q2 = enqueue(q1, [addOp({ id: 'a', w: 'a', pl: '2' })])
  assert.deepEqual(q2.map((o) => `${o.op}:${o.id}:${o.pl ?? ''}`), ['remove:b:', 'add:c:1', 'add:a:2'])
  assert.deepEqual([...waitingIds(q2)].sort(), ['a', 'c'], 'a word waiting to be removed may disappear')
  const many = Array.from({ length: MAX_OPS + 5 }, (_, i) => removeOp(`w${i}`))
  assert.equal(nextBatch(many).length, MAX_OPS)
  const photos = Array.from({ length: 5 }, (_, i) => ({ op: 'photo', id: `p${i}`, type: 'image/jpeg', data: 'x' }))
  assert.equal(nextBatch([removeOp('x'), ...photos]).length, 1 + MAX_PHOTO_OPS)
  // The answer takes the sent changes out by identity: a change added during the request stays.
  const sent = nextBatch(q2)
  const during = enqueue(q2, [removeOp('late')])
  const after = afterAnswer(during, sent, [{ status: 'done' }, { status: 'exists' }, { status: 'invalid', error: 'no translation' }])
  assert.deepEqual(after.queue, [removeOp('late')])
  assert.deepEqual(after.errors, ['"a": the sheet did not take the change (no translation)'])
  const photo = afterAnswer(photos, photos.slice(0, 1), [{ status: 'done', link: 'https://drive.google.com/file/d/1/view' }])
  assert.deepEqual(photo.links, [{ id: 'p0', link: 'https://drive.google.com/file/d/1/view' }])
})

test('T16: the link opened in Safari does not connect Safari, only the app from the Home Screen does', () => {
  assert.equal(isStandalone({ standalone: true }), true)
  assert.equal(isStandalone({ standalone: false }, () => ({ matches: false })), false)
  assert.equal(isStandalone({}, (q) => ({ matches: q === '(display-mode: standalone)' })), true)
})

test('T16, T17: the marks of the sheet and the photo link stay in a backup', () => {
  const { word } = normalizeWord({ id: 'apple', w: 'apple', pl: 'jabłko', zArkusza: true, wArkuszu: true, zdjecie: ' https://x/a.jpg ' }, BUILT)
  assert.deepEqual(word, { id: 'apple', w: 'apple', pl: 'jabłko', talia: BUILT, zArkusza: true, wArkuszu: true, zdjecie: 'https://x/a.jpg' })
  assert.deepEqual(normalizeWord({ w: 'a', pl: 'b', wArkuszu: 'yes', zdjecie: '' }).word, { id: 'a', w: 'a', pl: 'b' })
})

test('T13: a word from the sheet comes into study at once, also a basic A1 word and a word of a later season', () => {
  const big = Array.from({ length: 3000 }, (_, i) => ({ id: `w${i}`, w: `word${i}`, pl: `slowo${i}`, poziom: 'B1', talia: BUILT }))
  big[1] = { ...big[1], poziom: 'A1' }
  const cards = Object.fromEntries(big.slice(2, 12).map((w) => [`${w.id}|en`, card()]))
  const before = s.seasonState({ words: big, cards })
  assert.ok(before.locked.has('w2500') && s.isBasic(big[1]))

  const rows = wordsFromRows([row(2, 'w2500', 'word2500', 'x'), row(3, 'w1', 'word1', 'x'), row(4, 'commute', 'commute', 'dojeżdżać')]).words
  const asked = mergeSheet(big, rows).words
  assert.equal(asked.at(-1).id, 'commute', 'a new sheet word stands at the end of the library')
  const after = s.seasonState({ words: asked, cards })
  assert.equal(after.locked.has('w2500'), false)
  assert.equal(s.isBasic(asked[1]), false)
  assert.deepEqual([after.season, after.end, after.done, after.locked.size], [before.season, before.end, before.done, before.locked.size - 1], 'season borders stay')

  const round = s.buildSession({ words: asked, cards, settings: { mowienie: false }, today: null, now: NOW, recall })
  // The asked words come first among new words, in the library order, then the season goes on as before.
  assert.deepEqual(newIn(round, cards).slice(0, 4), ['w1|en', 'w2500|en', 'commute|en', 'w0|en'])
})

test('T13: a word asked for in the sheet is studied also when its deck is turned off', () => {
  const lib = [
    { id: 'apple', w: 'apple', pl: 'jabłko', poziom: 'B1', talia: BUILT },
    { id: 'pear', w: 'pear', pl: 'gruszka', poziom: 'B1', talia: BUILT },
    { id: 'mine', w: 'mine', pl: 'moje', talia: 'Mine' },
  ]
  const asked = mergeSheet(lib, wordsFromRows([row(2, 'pear', 'pear', 'gruszka')]).words).words
  const settings = { mowienie: false, wylaczoneTalie: [BUILT] }
  const round = s.buildSession({ words: asked, cards: {}, settings, disabledDecks: [BUILT], today: null, now: NOW, recall })
  assert.deepEqual(newIn(round, {}).sort(), ['mine|en', 'pear|en'])
})

test('T16: a backup brings the sheet link only to a phone without one', () => {
  const phone = storage.defaultState(NOW)
  const backup = { ...storage.defaultState(NOW), ustawienia: { ...phone.ustawienia, arkuszLink: LINK, arkuszSynchro: { czas: '2026-09-15T08:00:00.000Z', nowe: 2 } } }
  const fresh = storage.mergeStates(phone, backup).ustawienia
  assert.deepEqual([fresh.arkuszLink, fresh.arkuszSynchro], [LINK, null])
  const other = LINK.replace(KEY, 'b'.repeat(40))
  const own = { ...phone, ustawienia: { ...phone.ustawienia, arkuszLink: other } }
  assert.equal(storage.mergeStates(own, backup).ustawienia.arkuszLink, other)
})

test('T16: the sheet link is saved in one clean form, a broken link or sync is dropped, an old save loads with no change', () => {
  const state = storage.defaultState(NOW)
  assert.deepEqual([state.ustawienia.arkuszLink, state.ustawienia.arkuszAdres], ['', ''])
  const read = (ustawienia) => storage.validateState({ ...storage.packState(state, NOW), ustawienia }, NOW).state.ustawienia
  const good = read({ arkuszLink: ` ${LINK.replace('#/connect?', '#/connect?x=1&')} `, arkuszAdres: SHEET_URL, arkuszSynchro: { czas: '2026-09-15T08:00:00.000Z', nowe: 3 } })
  assert.deepEqual([good.arkuszLink, good.arkuszAdres, good.arkuszSynchro], [LINK, SHEET_URL, { czas: '2026-09-15T08:00:00.000Z', nowe: 3 }])
  const bad = read({ arkuszLink: 'not a link', arkuszAdres: 'https://evil.example/', arkuszSynchro: { czas: 'x', nowe: -1 } })
  assert.deepEqual([bad.arkuszLink, bad.arkuszAdres, bad.arkuszSynchro], ['', '', null])
  // A phone from T13 keeps its old sheet link (the sheet page says it no longer works) and all the rest.
  const t13 = read({ arkusz: `${SHEET_URL}#gid=0`, arkuszSynchro: { czas: '2026-09-15T08:00:00.000Z', nowe: 1 }, celDzienny: 30 })
  assert.deepEqual([t13.arkusz, t13.arkuszLink, t13.arkuszSynchro, t13.celDzienny], [`${SHEET_URL}#gid=0`, '', null, 30])
})

test('T13: the last sync as a short sentence', () => {
  const now = new Date(2026, 11, 19, 13, 30)
  assert.equal(syncedText(null, now), 'Not synced yet')
  assert.equal(syncedText({ czas: new Date(2026, 11, 19, 12, 5).toISOString(), nowe: 3 }, now), 'Synced today at 12:05')
  assert.equal(syncedText({ czas: new Date(2026, 11, 18, 23, 59).toISOString(), nowe: 0 }, now), 'Synced yesterday at 23:59')
  assert.equal(syncedText({ czas: new Date(2026, 11, 2, 9, 0).toISOString(), nowe: 0 }, now), 'Synced 2 Dec at 09:00')
})
