// Words from the Google Sheet (T13): the CSV, the link, the columns, merging into the library and study. Run: node --test
process.env.TZ = 'Europe/Warsaw'

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { przypomnienie as recall } from './lib/fsrs.mjs'
import { SHEET_DECK, csvUrl, mergeSheet, parseCsv, sheetAddress, sheetLink, wordsFromSheet } from './src/sheet.js'
import { normalizeWord } from './src/words.js'
import * as s from './src/study.js'
import * as storage from './src/storage.js'
import { syncedText } from './src/text.js'

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd'

test('T13: CSV fields in quotes keep commas, quotes and line breaks', () => {
  const csv = '﻿"english","polish"\r\n"a, b","say ""hi"""\n"two\nlines",x\nplain,"last"'
  assert.deepEqual(parseCsv(csv), [
    ['english', 'polish'],
    ['a, b', 'say "hi"'],
    ['two\nlines', 'x'],
    ['plain', 'last'],
  ])
  assert.deepEqual(parseCsv(''), [])
  assert.deepEqual(parseCsv('a,b\n'), [['a', 'b']])
})

test('T13: the sheet link gives the id and the tab, and anything else is not a sheet', () => {
  assert.deepEqual(sheetAddress(`https://docs.google.com/spreadsheets/d/${ID}/edit?usp=sharing`), { id: ID, gid: '' })
  assert.deepEqual(sheetAddress(`  https://docs.google.com/spreadsheets/d/${ID}/edit#gid=12345 `), { id: ID, gid: '12345' })
  assert.deepEqual(sheetAddress(ID), { id: ID, gid: '' })
  for (const wrong of ['', 'hello', 'https://docs.google.com/document/d/abc/edit', 'https://docs.google.com/spreadsheets/d/e/2PACX/pubhtml', null]) {
    assert.equal(sheetAddress(wrong), null, String(wrong))
  }
  assert.equal(csvUrl({ id: ID, gid: '' }), `https://docs.google.com/spreadsheets/d/${ID}/gviz/tq?tqx=out:csv&headers=1`)
  assert.equal(csvUrl({ id: ID, gid: '7' }), `https://docs.google.com/spreadsheets/d/${ID}/gviz/tq?tqx=out:csv&headers=1&gid=7`)
  assert.equal(sheetLink({ id: ID, gid: '7' }), `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=7`)
})

test('T13: columns are found by name in any order, other and empty columns are skipped', () => {
  // Google adds empty columns at the end of the CSV, like in a real answer.
  const csv = [
    '"Sentence_PL","notes","English","Polish","sentence","",""',
    '"Dojeżdżam pociągiem.","x","commute","dojeżdżać (do pracy)","I commute by train.","",""',
    '"","","","","","",""',
    '"","","reluctant","niechętny","","",""',
  ].join('\n')
  const r = wordsFromSheet(csv)
  assert.equal(r.generalError, '')
  assert.deepEqual(r.errors, [])
  assert.deepEqual(r.words, [
    { id: 'commute', w: 'commute', pl: 'dojeżdżać (do pracy)', zdanie: 'I commute by train.', zdaniePl: 'Dojeżdżam pociągiem.', talia: SHEET_DECK },
    { id: 'reluctant', w: 'reluctant', pl: 'niechętny', talia: SHEET_DECK },
  ])
})

test('T13: a row without a translation or repeated is reported with its row number in the sheet', () => {
  const r = wordsFromSheet('english,polish\ncommute,dojeżdżać\nvague,\ncommute,inne\n,bez słowa')
  assert.deepEqual(r.words.map((w) => w.id), ['commute'])
  assert.deepEqual(r.errors, [
    { nr: 3, error: 'no translation (field "pl")' },
    { nr: 4, error: 'repeated word "commute" (first time: row 2)' },
    { nr: 5, error: 'no English word (field "w")' },
  ])
})

test('T13: a sheet without the english and polish columns, or empty, gives one clear error', () => {
  assert.match(wordsFromSheet('"Student Name","Gender"\n"Anna","Female"').generalError, /english and polish/)
  assert.equal(wordsFromSheet('').generalError, 'The sheet is empty.')
})

test('T13: new sheet words go to the end in the sheet deck, a sheet word gets new content, nothing is removed', () => {
  const current = [
    { id: 'apple', w: 'apple', pl: 'jabłko', talia: 'English 5000' },
    { id: 'commute', w: 'commute', pl: 'dojeżdżać', zdanie: 'Old sentence.', talia: SHEET_DECK },
    { id: 'gone', w: 'gone', pl: 'usunięty z arkusza', talia: SHEET_DECK },
  ]
  const incoming = wordsFromSheet('english,polish,sentence\ncommute,dojeżdżać (do pracy),\nreluctant,niechętny,She was reluctant.').words
  const m = mergeSheet(current, incoming)
  assert.deepEqual([m.added, m.updated, m.unlocked, m.unchanged], [1, 1, 0, 0])
  assert.deepEqual(m.words.map((w) => w.id), ['apple', 'commute', 'gone', 'reluctant'])
  // An empty cell keeps the old sentence, like pasting does.
  assert.deepEqual(m.words[1], { id: 'commute', w: 'commute', pl: 'dojeżdżać (do pracy)', zdanie: 'Old sentence.', talia: SHEET_DECK })
  assert.equal(m.words[2], current[2], 'a word deleted from the sheet stays as it was')
  assert.equal(m.words[3].talia, SHEET_DECK)
  // The same sheet again changes nothing.
  const again = mergeSheet(m.words, incoming)
  assert.deepEqual([again.added, again.updated, again.unlocked, again.unchanged], [0, 0, 0, 2])
  assert.deepEqual(current.map((w) => w.id), ['apple', 'commute', 'gone'], 'the current list is not changed in place')
})

test('T13: a sheet word already in another deck keeps its content there and only gets the sheet mark', () => {
  const builtIn = { id: 'apple', w: 'apple', pl: 'jabłko', poziom: 'A1', zdanie: 'An apple a day.', talia: s.BUILT_IN_DECK }
  const m = mergeSheet([builtIn], wordsFromSheet('english,polish\napple,coś innego').words)
  assert.deepEqual([m.added, m.updated, m.unlocked], [0, 0, 1])
  assert.deepEqual(m.words[0], { ...builtIn, zArkusza: true })
  assert.equal(mergeSheet(m.words, wordsFromSheet('english,polish\napple,x').words).unchanged, 1)
  // The mark stays in a backup.
  assert.equal(normalizeWord(m.words[0], m.words[0].talia).word.zArkusza, true)
})

const NOW = new Date(2026, 8, 15, 10, 0)
const newIn = (keys, cards) => keys.filter((k) => !cards[k] || cards[k].stan === 'nowa')
const card = () => ({ stan: 'powtorka', termin: '2027-01-01T00:00:00.000Z', stabilnosc: 5, trudnosc: 5, powtorki: 2, pomylki: 0, krok: 0, ostatnio: '', wprowadzono: '2026-01-01T00:00:00.000Z' })

test('T13: a word from the sheet comes into study at once, also a basic A1 word and a word of a later season', () => {
  const big = Array.from({ length: 3000 }, (_, i) => ({ id: `w${i}`, w: `word${i}`, pl: `slowo${i}`, poziom: 'B1', talia: s.BUILT_IN_DECK }))
  big[1] = { ...big[1], poziom: 'A1' }
  const cards = Object.fromEntries(big.slice(2, 12).map((w) => [`${w.id}|en`, card()]))
  const before = s.seasonState({ words: big, cards })
  assert.ok(before.locked.has('w2500') && s.isBasic(big[1]))

  const asked = mergeSheet(big, [{ id: 'w2500', w: 'word2500', pl: 'x' }, { id: 'w1', w: 'word1', pl: 'x' }, { id: 'commute', w: 'commute', pl: 'dojeżdżać' }]).words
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
    { id: 'apple', w: 'apple', pl: 'jabłko', poziom: 'B1', talia: s.BUILT_IN_DECK },
    { id: 'pear', w: 'pear', pl: 'gruszka', poziom: 'B1', talia: s.BUILT_IN_DECK },
    { id: 'mine', w: 'mine', pl: 'moje', talia: 'Mine' },
  ]
  const asked = mergeSheet(lib, wordsFromSheet('english,polish\npear,gruszka').words).words
  const settings = { mowienie: false, wylaczoneTalie: [s.BUILT_IN_DECK] }
  const round = s.buildSession({ words: asked, cards: {}, settings, disabledDecks: [s.BUILT_IN_DECK], today: null, now: NOW, recall })
  assert.deepEqual(newIn(round, {}).sort(), ['mine|en', 'pear|en'])
})

test('T13: a backup brings the sheet link only to a phone without one', () => {
  const link = `https://docs.google.com/spreadsheets/d/${ID}/edit`
  const phone = storage.defaultState(NOW)
  const backup = { ...storage.defaultState(NOW), ustawienia: { ...phone.ustawienia, arkusz: link, arkuszSynchro: { czas: '2026-09-15T08:00:00.000Z', nowe: 2 } } }
  const fresh = storage.mergeStates(phone, backup).ustawienia
  assert.deepEqual([fresh.arkusz, fresh.arkuszSynchro], [link, null])
  const other = `https://docs.google.com/spreadsheets/d/${ID.replace('1', '2')}/edit`
  const own = { ...phone, ustawienia: { ...phone.ustawienia, arkusz: other } }
  assert.equal(storage.mergeStates(own, backup).ustawienia.arkusz, other)
})

test('T13: the sheet link is saved in one clean form, a broken link or sync is dropped, an old save gets no sheet', () => {
  const state = storage.defaultState(NOW)
  assert.equal(state.ustawienia.arkusz, '')
  const read = (ustawienia) => storage.validateState({ ...storage.packState(state, NOW), ustawienia }, NOW).state.ustawienia
  const good = read({ arkusz: `https://docs.google.com/spreadsheets/d/${ID}/edit?usp=sharing#gid=3`, arkuszSynchro: { czas: '2026-09-15T08:00:00.000Z', nowe: 3 } })
  assert.equal(good.arkusz, `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=3`)
  assert.deepEqual(good.arkuszSynchro, { czas: '2026-09-15T08:00:00.000Z', nowe: 3 })
  const bad = read({ arkusz: 'not a link', arkuszSynchro: { czas: 'x', nowe: -1 } })
  assert.deepEqual([bad.arkusz, bad.arkuszSynchro], ['', null])
  const old = read({ celDzienny: 30 })
  assert.deepEqual([old.arkusz, old.arkuszSynchro, old.celDzienny], ['', null, 30])
})

test('T13: the last sync as a short sentence', () => {
  const now = new Date(2026, 11, 19, 13, 30)
  assert.equal(syncedText(null, now), 'Not synced yet')
  assert.equal(syncedText({ czas: new Date(2026, 11, 19, 12, 5).toISOString(), nowe: 3 }, now), 'Synced today at 12:05')
  assert.equal(syncedText({ czas: new Date(2026, 11, 18, 23, 59).toISOString(), nowe: 0 }, now), 'Synced yesterday at 23:59')
  assert.equal(syncedText({ czas: new Date(2026, 11, 2, 9, 0).toISOString(), nowe: 0 }, now), 'Synced 2 Dec at 09:00')
})
