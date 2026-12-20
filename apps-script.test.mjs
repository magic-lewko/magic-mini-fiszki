// The Apps Script of the sheet "Fiszki" (apps-script/): protocol, ids, ops, photos, the glue and the menu.
// Run: node --test
// Apps Script files are plain scripts with globals (no modules), so they are loaded with node:vm: the request flow runs
// with fake services (a sheet as a 2D array, a fake Drive, fetch and properties), the glue with a small fake Google.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { SOURCES, fakeServices as baseFake, lastFilled, loadScript } from './fake-sheet-script.mjs'

const script = loadScript()
// Objects made inside the vm have other prototypes, so they are compared as JSON.
const plain = (value) => JSON.parse(JSON.stringify(value))

const KEY = 'abcd1234'.repeat(8)
const SHEET_URL = 'https://docs.google.com/spreadsheets/d/sheet-under-test/edit'
const HEADER = ['english', 'polish', 'sentence', 'sentence pl', 'image', 'id']
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]).toString('base64')
const MB5 = 5 * 1024 * 1024
const FOLDER = 'folder-photos-0001'
const fakeServices = (options = {}) => baseFake({ key: KEY, sheetUrl: SHEET_URL, ...options })
const word = (w, pl, id = '', more = {}) => [w, pl, more.zdanie || '', more.zdaniePl || '', more.zdjecie || '', id]
const driveLink = (id) => `https://drive.google.com/file/d/${id}/view`

function send(fake, request) {
  return JSON.parse(script.handleRequest(JSON.stringify({ v: 1, key: KEY, ...request }), fake.services))
}
const sync = (fake, ops = []) => send(fake, { action: 'sync', ops })
const askPhoto = (fake, id) => send(fake, { action: 'photo', id })
const statuses = (answer) => answer.data.results.map((result) => result.status)
const cells = (fake) => fake.grid.map((row) => Array.from({ length: HEADER.length }, (_, index) => String(row[index] ?? '')))

// --- ids ---

test('ids: an empty id gets the english, ids already there stay, "|" and rows without words are skipped', () => {
  const fake = fakeServices({
    values: [
      HEADER,
      word('apple', 'jabłko'),
      word('pear', 'gruszka', 'pear-1'),
      word('a|b', 'x'),
      word('  plum ', 'śliwka'),
      word('', '', 'ghost'),
      word('', 'tylko polski'),
    ],
  })
  const answer = sync(fake)
  assert.equal(answer.ok, true)
  assert.deepEqual(
    answer.data.rows.map((row) => [row.nr, row.id, row.w]),
    [
      [2, 'apple', 'apple'],
      [3, 'pear-1', 'pear'],
      [4, '', 'a|b'],
      [5, 'plum', 'plum'],
      [7, '', ''],
    ],
  )
  assert.deepEqual(fake.events, ['write 2:6', 'write 5:6'], 'only the empty ids of words are written')
  assert.equal(cells(fake)[2][5], 'pear-1')
})

test('ids: of several rows with the same english only the top one gets the id, the later ones stay empty', () => {
  const fake = fakeServices({
    values: [
      HEADER,
      word('cat', 'kot'),
      word('dog', 'pies'),
      word('cat', 'kocur'),
      word('cat', 'kotek'),
      word('fish', 'ryba'),
      word('fish 2', 'ryba 2', 'fish'),
    ],
  })
  const rows = sync(fake).data.rows
  assert.deepEqual(
    rows.map((row) => row.id),
    ['cat', 'dog', '', '', '', 'fish'],
    'top cat gets the id; "fish" is taken by a row below, so the empty one stays empty',
  )
  const again = fakeServices({ values: fake.grid })
  sync(again)
  assert.deepEqual(again.events, [], 'a second sync writes nothing')
})

// --- headers ---

test('headers: aliases in any order, any case and with _ - . are found, other columns are skipped', () => {
  const fake = fakeServices({
    values: [
      ['ID', 'Level', 'Translation', 'Word', 'Polish_Sentence', 'Example', 'Zdjęcie'],
      ['x1', 'B2', ' pies ', 'dog', 'Pies szczeka.', 'The dog barks.', 'https://example.com/dog.jpg'],
    ],
  })
  assert.deepEqual(sync(fake).data.rows, [
    {
      nr: 2,
      id: 'x1',
      w: 'dog',
      pl: 'pies',
      zdanie: 'The dog barks.',
      zdaniePl: 'Pies szczeka.',
      zdjecie: 'https://example.com/dog.jpg',
    },
  ])
  const map = (header) => plain(script.headerMap(header))
  assert.deepEqual(map(['EN', 'pl', 'sentence-polish', 'picture']), { w: 0, pl: 1, zdanie: -1, zdaniePl: 2, zdjecie: 3, id: -1 })
  assert.deepEqual(map(['word', 'sentence.pl', 'photo', 'english', 'polish sentence']), {
    w: 0,
    pl: -1,
    zdanie: -1,
    zdaniePl: 1,
    zdjecie: 2,
    id: -1,
  })
  assert.deepEqual(map(['constructor', 'toString', 'zdjecie']), { w: -1, pl: -1, zdanie: -1, zdaniePl: -1, zdjecie: 2, id: -1 })
})

test('headers: an empty sheet gets english, polish, sentence, sentence pl, image, id, and words go under them', () => {
  const fake = fakeServices({ values: [] })
  const answer = sync(fake, [{ op: 'add', id: 'apple', w: 'apple', pl: 'jabłko' }])
  assert.deepEqual(statuses(answer), ['done'])
  assert.deepEqual(cells(fake), [HEADER, word('apple', 'jabłko', 'apple')])
  assert.deepEqual(answer.data.rows.map((row) => [row.nr, row.id]), [[2, 'apple']])
})

test('headers: without english or polish the answer is no-columns and the sheet is not touched', () => {
  for (const header of [['english', 'notes'], ['word', 'level'], ['notes', 'polish'], ['title']]) {
    const fake = fakeServices({ values: [header, ['cat', 'kot']] })
    const answer = sync(fake, [{ op: 'add', id: 'a', w: 'a', pl: 'b' }])
    assert.deepEqual(answer, { v: 1, ok: false, error: 'no-columns' }, header.join(','))
    assert.deepEqual(fake.events, [])
  }
})

test('headers: missing image and id go to the first free columns', () => {
  const plainSheet = fakeServices({ values: [['english', 'polish'], ['cat', 'kot']] })
  sync(plainSheet)
  assert.deepEqual(plain(plainSheet.grid), [
    ['english', 'polish', 'image', 'id'],
    ['cat', 'kot', null, 'cat'],
  ])

  // An empty column in the middle is free; a column with an empty header but data below is not.
  const gaps = fakeServices({
    values: [
      ['english', '', 'polish', '', 'level'],
      ['cat', '', 'kot', 'a note', 'A1'],
    ],
  })
  const answer = sync(gaps)
  assert.deepEqual(plain(gaps.grid[0]), ['english', 'image', 'polish', '', 'level', 'id'])
  assert.equal(gaps.grid[1][5], 'cat')
  assert.deepEqual(answer.data.rows[0], { nr: 2, id: 'cat', w: 'cat', pl: 'kot', zdanie: '', zdaniePl: '', zdjecie: '' })

  const onlyId = fakeServices({ values: [['id', 'english', 'polish', 'photo'], ['', 'cat', 'kot', '']] })
  sync(onlyId)
  assert.deepEqual(plain(onlyId.grid[0]), ['id', 'english', 'polish', 'photo'], 'nothing added when both are there')
  assert.equal(onlyId.grid[1][0], 'cat')
})

// --- ops ---

test('add: a new word goes at the end, a word that is there already is not touched (the sheet wins)', () => {
  const fake = fakeServices({ values: [HEADER, word('apple', 'jabłko', 'apple'), word('kiwi', 'kiwi')] })
  const answer = sync(fake, [
    { op: 'add', id: 'pear', w: ' pear ', pl: 'gruszka', zdanie: 'A pear.', zdaniePl: 'Gruszka.' },
    { op: 'add', id: 'apple', w: 'apple', pl: 'inne jabłko' },
    { op: 'add', id: 'pear', w: 'pear', pl: 'druga gruszka' },
    { op: 'add', id: 'kiwi', w: 'kiwi', pl: 'kiwi 2' },
    { op: 'add', id: 'fig', w: 'fig', pl: 'figa' },
  ])
  assert.deepEqual(statuses(answer), ['done', 'exists', 'exists', 'exists', 'done'], 'kiwi got its id before the ops')
  assert.deepEqual(cells(fake), [
    HEADER,
    word('apple', 'jabłko', 'apple'),
    word('kiwi', 'kiwi', 'kiwi'),
    word('pear', 'gruszka', 'pear', { zdanie: 'A pear.', zdaniePl: 'Gruszka.' }),
    word('fig', 'figa', 'fig'),
  ])
  assert.deepEqual(fake.events, ['write 3:6', 'append 4+2'], 'new rows in one block')
})

test('add: a sheet without sentence columns keeps the word and skips the sentence', () => {
  const fake = fakeServices({ values: [['english', 'polish', 'image', 'id']] })
  const answer = sync(fake, [{ op: 'add', id: 'cat', w: 'cat', pl: 'kot', zdanie: 'A cat.' }])
  assert.deepEqual(statuses(answer), ['done'])
  assert.deepEqual(plain(fake.grid[1]), ['cat', 'kot', '', 'cat'])
})

test('edit: done when "from" is still in the sheet, skipped when the sheet changed, missing without the word', () => {
  const fake = fakeServices({ values: [HEADER, word('apple', 'jabłko', 'apple', { zdanie: 'An apple. ' })] })
  const answer = sync(fake, [
    { op: 'edit', id: 'apple', field: 'pl', from: 'jabłko', to: 'jabłuszko' },
    { op: 'edit', id: 'apple', field: 'pl', from: 'jabłuszko ', to: ' japko ' },
    { op: 'edit', id: 'apple', field: 'w', from: 'aple', to: 'Apple' },
    { op: 'edit', id: 'apple', field: 'zdanie', from: 'An apple.', to: '' },
    { op: 'edit', id: 'nope', field: 'pl', from: '', to: 'x' },
    { op: 'edit', id: 'apple', field: 'zdjecie', from: '', to: 'x' },
    { op: 'edit', id: 'apple', field: 'pl', to: 'x' },
  ])
  assert.deepEqual(statuses(answer), ['done', 'done', 'skipped', 'done', 'missing', 'invalid', 'invalid'])
  assert.deepEqual(cells(fake)[1], word('apple', 'japko', 'apple'))
  assert.equal(answer.data.rows[0].pl, 'japko')

  const noSentence = fakeServices({ values: [['english', 'polish', 'image', 'id'], ['cat', 'kot', '', 'cat']] })
  const result = sync(noSentence, [{ op: 'edit', id: 'cat', field: 'zdanie', from: '', to: 'A cat.' }]).data.results[0]
  assert.equal(result.status, 'invalid')
  assert.match(result.error, /no column for zdanie/)
})

test('remove: done and missing; several rows are deleted from the bottom up, new rows come after', () => {
  const fake = fakeServices({
    values: [HEADER, word('a', 'a1', 'a'), word('b', 'b1', 'b'), word('c', 'c1', 'c'), word('d', 'd1', 'd'), word('e', 'e1', 'e')],
  })
  const answer = sync(fake, [
    { op: 'remove', id: 'b' },
    { op: 'edit', id: 'e', field: 'pl', from: 'e1', to: 'e2' },
    { op: 'add', id: 'f', w: 'f', pl: 'f1' },
    { op: 'remove', id: 'd' },
    { op: 'remove', id: 'a' },
    { op: 'remove', id: 'zzz' },
    { op: 'remove', id: 'a' },
  ])
  assert.deepEqual(statuses(answer), ['done', 'done', 'done', 'done', 'done', 'missing', 'missing'])
  assert.deepEqual(fake.events, ['write 6:2', 'remove 5', 'remove 3', 'remove 2', 'append 4+1'])
  assert.deepEqual(
    answer.data.rows.map((row) => [row.nr, row.id, row.pl]),
    [
      [2, 'c', 'c1'],
      [3, 'e', 'e2'],
      [4, 'f', 'f1'],
    ],
  )
})

test('ops on a word added in the same request change the new row before it is written', () => {
  const fake = fakeServices({ values: [HEADER] })
  const answer = sync(fake, [
    { op: 'add', id: 'cat', w: 'cat', pl: 'kot' },
    { op: 'edit', id: 'cat', field: 'pl', from: 'kot', to: 'kotek' },
    { op: 'photo', id: 'cat', type: 'image/png', data: JPEG },
    { op: 'add', id: 'dog', w: 'dog', pl: 'pies' },
    { op: 'remove', id: 'dog' },
  ])
  assert.deepEqual(statuses(answer), ['done', 'done', 'done', 'done', 'done'])
  const link = answer.data.results[2].link
  assert.match(link, /^https:\/\/drive\.google\.com\/file\/d\/file-saved-\d+\/view$/)
  assert.deepEqual(cells(fake), [HEADER, word('cat', 'kotek', 'cat', { zdjecie: link })])
})

test('photo op: the file goes to the folder "Fiszki zdjęcia" and its link to the image cell', () => {
  const fake = fakeServices({ values: [HEADER, word('apple', 'jabłko', 'apple'), word('a/b?', 'x', 'a/b?')] })
  const answer = sync(fake, [
    { op: 'photo', id: 'apple', type: 'image/jpeg', data: JPEG },
    { op: 'photo', id: 'a/b?', type: 'image/png', data: JPEG },
    { op: 'photo', id: 'nope', type: 'image/png', data: JPEG },
  ])
  assert.deepEqual(statuses(answer), ['done', 'done', 'missing'])
  const folder = fake.properties.PHOTO_FOLDER
  assert.ok(folder, 'the folder id is kept in PHOTO_FOLDER')
  assert.deepEqual([...fake.folders.values()], [{ name: 'Fiszki zdjęcia', trashed: false }], 'one folder for the request')
  const saved = [...fake.driveFiles.entries()]
  assert.deepEqual(
    saved.map(([, file]) => [file.name, file.type, file.parents, file.data]),
    [
      ['apple.jpg', 'image/jpeg', [folder], JPEG],
      ['a_b_.png', 'image/png', [folder], JPEG],
    ],
  )
  assert.equal(answer.data.results[0].link, driveLink(saved[0][0]))
  assert.equal(cells(fake)[1][4], driveLink(saved[0][0]))
  assert.equal(answer.data.rows[0].zdjecie, driveLink(saved[0][0]))

  // The kept folder is used again; a folder in the trash is replaced by a new one.
  sync(fake, [{ op: 'photo', id: 'apple', type: 'image/jpeg', data: JPEG }])
  assert.equal(fake.folders.size, 1)
  fake.folders.get(folder).trashed = true
  sync(fake, [{ op: 'photo', id: 'apple', type: 'image/jpeg', data: JPEG }])
  assert.equal(fake.folders.size, 2)
  assert.notEqual(fake.properties.PHOTO_FOLDER, folder)
})

test('photo op: a wrong type or data is invalid, and a Drive failure is reported on that op only', () => {
  const fake = fakeServices({ values: [HEADER, word('apple', 'jabłko', 'apple'), word('pear', 'gruszka', 'pear')] })
  fake.services.drive.save = () => {
    throw new Error('Drive quota')
  }
  const answer = sync(fake, [
    { op: 'photo', id: 'apple', type: 'image/gif', data: JPEG },
    { op: 'photo', id: 'apple', type: 'image/png', data: 'not base64!' },
    { op: 'photo', id: 'apple', type: 'image/png', data: JPEG },
    { op: 'edit', id: 'pear', field: 'pl', from: 'gruszka', to: 'grucha' },
  ])
  assert.deepEqual(statuses(answer), ['invalid', 'invalid', 'invalid', 'done'])
  assert.match(answer.data.results[2].error, /photo not saved: Drive quota/)
  assert.equal(cells(fake)[1][4], '', 'the image cell stays empty')
  assert.equal(cells(fake)[2][1], 'grucha')
})

test('image op: clears the cell only when it still holds "from", and keeps the Drive file', () => {
  const link = driveLink('file-old-000001')
  const fake = fakeServices({
    values: [HEADER, word('apple', 'jabłko', 'apple', { zdjecie: link })],
    files: { 'file-old-000001': { parents: [FOLDER], type: 'image/jpeg', data: JPEG, size: 9 } },
  })
  const answer = sync(fake, [
    { op: 'image', id: 'apple', from: 'https://other.example/x.jpg', to: '' },
    { op: 'image', id: 'apple', from: link, to: 'https://new.example/y.jpg' },
    { op: 'image', id: 'nope', from: link, to: '' },
    { op: 'image', id: 'apple', from: ` ${link} `, to: '' },
  ])
  assert.deepEqual(statuses(answer), ['skipped', 'invalid', 'missing', 'done'])
  assert.equal(cells(fake)[1][4], '')
  assert.ok(fake.driveFiles.has('file-old-000001'), 'the Drive file stays')
})

test('an invalid op gets its own error and does not stop the others', () => {
  const fake = fakeServices({ values: [HEADER] })
  const answer = sync(fake, [
    null,
    'add',
    { op: 'fly', id: 'a' },
    { op: 'add', id: 'a|b', w: 'a', pl: 'b' },
    { op: 'add', id: 'kiwi', w: 'kiwi', pl: 'kiwi', zdanie: 'x'.repeat(2001) },
    { op: 'add', id: 'kiwi', w: 'kiwi', pl: ' ' },
    { op: 'add', id: '', w: 'kiwi', pl: 'kiwi' },
    { op: 'remove', id: 7 },
    { op: 'add', id: 'kiwi', w: 'kiwi', pl: 'kiwi', zdanie: 'y'.repeat(2000) },
  ])
  assert.deepEqual(statuses(answer), [...Array(8).fill('invalid'), 'done'])
  for (const result of answer.data.results.slice(0, 8)) assert.ok(result.error, JSON.stringify(result))
  assert.match(answer.data.results[3].error, /"\|"/)
  assert.equal(answer.data.rows.length, 1)
})

// --- requests ---

test('limits: 200 ops pass; 201 ops, 4 photo ops or a body over 3,000,000 characters are a bad request', () => {
  const remove = { op: 'remove', id: 'x' }
  const photo = { op: 'photo', id: 'x', type: 'image/png', data: JPEG }
  const values = [HEADER, word('x', 'y', 'x')]
  assert.equal(sync(fakeServices({ values }), Array(200).fill({ op: 'remove', id: 'nope' })).data.results.length, 200)
  const tooMany = fakeServices({ values })
  assert.deepEqual(sync(tooMany, Array(201).fill(remove)), { v: 1, ok: false, error: 'bad-request' })
  assert.equal(tooMany.reads(), 0)
  assert.deepEqual(statuses(sync(fakeServices({ values }), Array(3).fill(photo))), ['done', 'done', 'done'])
  assert.equal(sync(fakeServices({ values }), Array(4).fill(photo)).error, 'bad-request')
  const big = JSON.stringify({ v: 1, key: KEY, action: 'sync', ops: [], pad: 'x'.repeat(3000000) })
  assert.equal(JSON.parse(script.handleRequest(big, fakeServices({ values }).services)).error, 'bad-request')
})

test('bad requests: not JSON, a wrong version, an unknown action, ops that are not a list, a photo without id', () => {
  const fake = fakeServices({ values: [HEADER] })
  const bodies = [
    '',
    'not json',
    '[1]',
    JSON.stringify({ v: 2, key: KEY, action: 'sync', ops: [] }),
    JSON.stringify({ key: KEY, action: 'sync', ops: [] }),
    JSON.stringify({ v: 1, key: KEY, action: 'load' }),
    JSON.stringify({ v: 1, key: KEY, action: 'sync', ops: {} }),
    JSON.stringify({ v: 1, key: KEY, action: 'sync' }),
    JSON.stringify({ v: 1, key: KEY, action: 'photo' }),
    JSON.stringify({ v: 1, key: KEY, action: 'photo', id: '  ' }),
  ]
  for (const body of bodies) {
    assert.equal(script.handleRequest(body, fake.services), '{"v":1,"ok":false,"error":"bad-request"}', body)
  }
  assert.equal(fake.reads(), 0)
})

test('keys: a wrong key, a short key, a key that is not text and no KEY saved are bad-key, before the sheet', () => {
  const cases = [
    [fakeServices({ values: [HEADER] }), `${KEY.slice(0, -1)}x`],
    [fakeServices({ values: [HEADER] }), KEY.slice(0, 31)],
    [fakeServices({ values: [HEADER] }), 12345],
    [fakeServices({ values: [HEADER] }), undefined],
    [fakeServices({ values: [HEADER], key: 'short' }), 'short'],
    [fakeServices({ values: [HEADER], key: null }), KEY],
    [fakeServices({ values: [HEADER] }), `${KEY}x`],
  ]
  for (const [fake, key] of cases) {
    for (const action of [{ action: 'sync', ops: [] }, { action: 'photo', id: 'x' }]) {
      const answer = JSON.parse(script.handleRequest(JSON.stringify({ v: 1, key, ...action }), fake.services))
      assert.deepEqual(answer, { v: 1, ok: false, error: 'bad-key' }, String(key))
    }
    assert.equal(fake.reads(), 0)
    assert.equal(fake.lock.taken, 0)
  }
  assert.equal(script.sameKey(KEY, KEY), true)
  assert.equal(script.sameKey(`${KEY}${KEY}`, KEY), false)
})

test('busy: when the lock is not free in 20 s the answer is busy and the sheet is not read', () => {
  const fake = fakeServices({ values: [HEADER], locked: true })
  assert.deepEqual(sync(fake, [{ op: 'add', id: 'a', w: 'a', pl: 'b' }]), { v: 1, ok: false, error: 'busy' })
  assert.equal(fake.lock.waited, 20000)
  assert.equal(fake.reads(), 0)
  assert.equal(fake.lock.released, 0)
})

test('the sync answer: rows as trimmed text, results and the sheet address; the lock is released', () => {
  const fake = fakeServices({ values: [HEADER, ['  apple ', ' jabłko', ' An apple. ', '', '', ' apple ']] })
  const answer = sync(fake, [])
  assert.deepEqual(answer, {
    v: 1,
    ok: true,
    data: {
      rows: [{ nr: 2, id: 'apple', w: 'apple', pl: 'jabłko', zdanie: 'An apple.', zdaniePl: '', zdjecie: '' }],
      results: [],
      sheet: SHEET_URL,
    },
  })
  assert.deepEqual([fake.lock.taken, fake.lock.released], [1, 1])
})

test('an unexpected error answers internal with the message and no stack, and the lock is released', () => {
  const fake = fakeServices({ values: [HEADER] })
  fake.services.sheet.read = () => {
    throw new Error('Service Spreadsheets failed')
  }
  assert.deepEqual(sync(fake), { v: 1, ok: false, error: 'internal', message: 'Service Spreadsheets failed' })
  assert.equal(fake.lock.released, 1)
})

test('formula-like text, numbers, booleans and dates go to the sheet as the same text', () => {
  const tricky = ['=1+1', '+48 600', '-ish', '@home', '1/2', 'true', '007']
  const fake = fakeServices({ values: [HEADER, word('x', 'y', 'x')] })
  const ops = tricky.map((text, index) => ({ op: 'add', id: `id${index}`, w: `w${index}`, pl: text, zdanie: text }))
  ops.push({ op: 'edit', id: 'x', field: 'pl', from: 'y', to: '=HYPERLINK("http://evil")' })
  sync(fake, ops)
  assert.deepEqual(
    cells(fake).slice(2).map((row) => row[1]),
    tricky,
  )
  assert.equal(cells(fake)[1][1], '=HYPERLINK("http://evil")')
})

// --- Claude edits the sheet at the same time ---

test('re-check: an edit follows its row when rows above moved, and is skipped when its row is gone', () => {
  const values = [HEADER, word('a', 'a1', 'a'), word('b', 'b1', 'b'), word('c', 'c1', 'c')]
  const moved = fakeServices({ values, onRow: (grid) => grid.splice(1, 1) })
  const answer = sync(moved, [{ op: 'edit', id: 'b', field: 'pl', from: 'b1', to: 'b2' }])
  assert.deepEqual(statuses(answer), ['done'])
  assert.deepEqual(cells(moved).slice(1), [word('b', 'b2', 'b'), word('c', 'c1', 'c')])

  const gone = fakeServices({ values, onRow: (grid) => grid.splice(2, 1) })
  const lost = sync(gone, [{ op: 'edit', id: 'b', field: 'pl', from: 'b1', to: 'b2' }])
  assert.deepEqual(statuses(lost), ['missing'])
  assert.deepEqual(cells(gone).slice(1), [word('a', 'a1', 'a'), word('c', 'c1', 'c')], 'nothing written')
  assert.deepEqual(gone.events, [])
})

test('re-check: a delete follows its row when Claude inserts a row above, and a gone row is missing', () => {
  const values = [HEADER, word('a', 'a1', 'a'), word('b', 'b1', 'b')]
  const inserted = fakeServices({ values, onRow: (grid) => grid.splice(1, 0, word('new', 'nowy', 'new')) })
  assert.deepEqual(statuses(sync(inserted, [{ op: 'remove', id: 'b' }])), ['done'])
  assert.deepEqual(inserted.events, ['remove 4'])
  assert.deepEqual(cells(inserted).slice(1).map((row) => row[5]), ['new', 'a'])

  const gone = fakeServices({ values, onRow: (grid) => grid.splice(2, 1) })
  assert.deepEqual(statuses(sync(gone, [{ op: 'remove', id: 'b' }])), ['missing'])
  assert.deepEqual(gone.events, [])
  assert.deepEqual(cells(gone).slice(1), [word('a', 'a1', 'a')])
})

test('re-check: a new id follows its row, and the ops on a row that is gone are missing', () => {
  const values = [HEADER, word('x', 'x1', 'x'), word('cat', 'kot')]
  const moved = fakeServices({ values, onRow: (grid) => grid.splice(1, 1) })
  sync(moved)
  assert.deepEqual(cells(moved).slice(1), [word('cat', 'kot', 'cat')])

  const changed = fakeServices({
    values,
    onRow: (grid) => {
      grid[2][0] = 'kitten'
    },
  })
  const answer = sync(changed, [{ op: 'edit', id: 'cat', field: 'pl', from: 'kot', to: 'kotek' }])
  assert.deepEqual(statuses(answer), ['missing'], 'the english changed, so the row is not the one the id was for')
  assert.deepEqual(cells(changed)[2], word('kitten', 'kot'))
})

// --- photo action ---

test('photo action: a Drive photo from the folder and a web image come back; everything else is refused', () => {
  const inFolder = 'file-in-folder-01'
  const outside = 'file-outside-0001'
  const huge = 'file-huge-000001'
  const text = 'file-text-000001'
  const trashed = 'file-trashed-001'
  const fake = fakeServices({
    folder: FOLDER,
    values: [
      HEADER,
      word('a', 'a', 'a', { zdjecie: `https://drive.google.com/open?id=${inFolder}` }),
      word('b', 'b', 'b', { zdjecie: driveLink(outside) }),
      word('c', 'c', 'c', { zdjecie: 'https://img.example/c.png' }),
      word('d', 'd', 'd', { zdjecie: 'https://img.example/page.html' }),
      word('e', 'e', 'e', { zdjecie: 'https://img.example/404.png' }),
      word('f', 'f', 'f', { zdjecie: 'https://no-such-host.example/f.png' }),
      word('g', 'g', 'g', { zdjecie: driveLink(huge) }),
      word('h', 'h', 'h'),
      word('i', 'i', 'i', { zdjecie: 'cat.jpg' }),
      word('j', 'j', 'j', { zdjecie: 'https://drive.google.com/drive/folders/folder-photos-0001' }),
      word('k', 'k', 'k', { zdjecie: driveLink('file-deleted-0001') }),
      word('l', 'l', 'l', { zdjecie: 'https://img.example/big.jpg' }),
      word('m', 'm', 'm', { zdjecie: driveLink(text) }),
      word('n', 'n', 'n', { zdjecie: driveLink(trashed) }),
      word('o', 'o', 'o', { zdjecie: 'ftp://img.example/o.png' }),
    ],
    files: {
      [inFolder]: { parents: ['other-folder-0001', FOLDER], type: 'image/jpeg', data: JPEG, size: 9 },
      [outside]: { parents: ['other-folder-0001'], type: 'image/jpeg', data: JPEG, size: 9 },
      [huge]: { parents: [FOLDER], type: 'image/png', data: JPEG, size: MB5 + 1 },
      [text]: { parents: [FOLDER], type: 'application/pdf', data: JPEG, size: 9 },
      [trashed]: { parents: [FOLDER], type: 'image/png', data: JPEG, size: 9, trashed: true },
    },
    web: {
      'https://img.example/c.png': { type: 'image/PNG; charset=binary', data: 'iVBORw0K' },
      'https://img.example/page.html': { type: 'text/html; charset=utf-8', data: 'PGh0bWw+' },
      'https://img.example/404.png': { code: 404, type: 'image/png', data: '' },
      'https://img.example/big.jpg': { type: 'image/jpeg', data: 'AAAA', size: MB5 + 1 },
    },
  })
  const expected = {
    a: { ok: true, data: { link: `https://drive.google.com/open?id=${inFolder}`, type: 'image/jpeg', data: JPEG } },
    b: 'not-allowed',
    c: { ok: true, data: { link: 'https://img.example/c.png', type: 'image/png', data: 'iVBORw0K' } },
    d: 'not-image',
    e: 'fetch-failed',
    f: 'fetch-failed',
    g: 'too-big',
    h: 'no-photo',
    i: 'not-allowed',
    j: 'not-allowed',
    k: 'no-photo',
    l: 'too-big',
    m: 'not-image',
    n: 'no-photo',
    o: 'not-allowed',
    nope: 'no-photo',
  }
  for (const [id, want] of Object.entries(expected)) {
    const answer = askPhoto(fake, id)
    assert.deepEqual(answer, typeof want === 'string' ? { v: 1, ok: false, error: want } : { v: 1, ...want }, id)
  }
  assert.equal(fake.lock.taken, 0, 'reading a photo does not wait for the lock')
  assert.deepEqual(fake.events, [], 'and writes nothing')

  const noFolder = fakeServices({
    values: [HEADER, word('a', 'a', 'a', { zdjecie: driveLink(inFolder) })],
    files: { [inFolder]: { parents: [FOLDER], type: 'image/jpeg', data: JPEG, size: 9 } },
  })
  assert.equal(askPhoto(noFolder, 'a').error, 'not-allowed', 'no PHOTO_FOLDER saved: no Drive file is allowed')
  assert.equal(askPhoto(fakeServices({ values: [] }), 'a').error, 'no-photo')
  assert.equal(askPhoto(fakeServices({ values: [['notes'], ['x']] }), 'a').error, 'no-columns')
})

test('Drive links: the file id from every link form, nothing from other links', () => {
  const ID = '1AbCdEfGhIjKlMnOp_q-rStUv'
  const forms = [
    `https://drive.google.com/file/d/${ID}/view?usp=sharing`,
    `https://drive.google.com/file/d/${ID}`,
    `http://drive.google.com/file/u/0/d/${ID}/view`,
    `https://docs.google.com/file/d/${ID}/edit`,
    `https://drive.google.com/open?id=${ID}`,
    `https://drive.google.com/uc?id=${ID}&export=download`,
    `https://drive.google.com/uc?export=view&id=${ID}`,
    `  https://drive.google.com/file/d/${ID}/view  `,
  ]
  for (const link of forms) assert.equal(script.driveFileId(link), ID, link)
  const others = [
    '',
    null,
    'cat.jpg',
    `https://example.com/file/d/${ID}/view`,
    `https://drive.google.com.evil.example/file/d/${ID}/view`,
    `https://evil.example/?u=https://drive.google.com/file/d/${ID}`,
    `https://drive.google.com/drive/folders/${ID}`,
    `https://drive.google.com/x?next=/file/d/${ID}`,
    `https://drive.google.com/open?ids=${ID}`,
  ]
  for (const link of others) assert.equal(script.driveFileId(link), '', String(link))
})

// --- the glue (main.js) and the menu (menu.js) with a fake Google ---

function fakeGoogle({ values = [], properties = {}, maxRows = 1000, frozen = 0, answer = 'YES', lockFree = true } = {}) {
  const sheetCells = values.map((row) => row.map((value) => ({ text: String(value), format: '' })))
  let rowCount = Math.max(maxRows, values.length)
  let columnCount = 26
  let frozenRows = frozen
  const widths = {}
  const ui = { alerts: [], dialogs: [], menus: [] }
  const folders = new Map()
  const files = new Map()
  const fetches = []
  const lock = { released: 0 }
  let ids = 0
  const newId = (kind) => `${kind}-${String(++ids).padStart(10, '0')}`
  const cell = (r, c) => {
    while (sheetCells.length <= r) sheetCells.push([])
    while (sheetCells[r].length <= c) sheetCells[r].push({ text: '', format: '' })
    return sheetCells[r][c]
  }
  const lastRow = () => {
    for (let r = sheetCells.length - 1; r >= 0; r--) if (sheetCells[r].some((x) => x.text !== '')) return r + 1
    return 0
  }
  const lastColumn = () => Math.max(0, ...sheetCells.map((row) => lastFilled(row.map((x) => x.text))))
  // Without the plain text format Sheets reads text as typed: a formula, a number, a boolean or a date.
  const typed = (value, format) => {
    const text = String(value)
    if (format === '@') return text
    if (/^[=+\-@]/.test(text)) return '#FORMULA!'
    if (/^\d+$/.test(text)) return String(Number(text))
    if (/^(true|false)$/i.test(text)) return text.toUpperCase()
    if (/^\d+\/\d+$/.test(text)) return `2026-${text.replace('/', '-')}`
    return text
  }
  function getRange(row, column, rows = 1, columns = 1) {
    if (row < 1 || column < 1 || row + rows - 1 > rowCount || column + columns - 1 > columnCount) {
      throw new Error('The coordinates of the range are outside the dimensions of the sheet.')
    }
    const each = (visit) => {
      for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) visit(cell(row - 1 + r, column - 1 + c), r, c)
    }
    const texts = () =>
      Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (_, c) => cell(row - 1 + r, column - 1 + c).text))
    const range = {
      getDisplayValues: texts,
      getValues: texts,
      setNumberFormat(format) {
        each((x) => {
          x.format = format
        })
        return range
      },
      setValues(matrix) {
        if (matrix.length !== rows || matrix.some((line) => line.length !== columns)) throw new Error('Wrong data size')
        each((x, r, c) => {
          x.text = typed(matrix[r][c], x.format)
        })
        return range
      },
      setFontWeight(weight) {
        each((x) => {
          x.bold = weight === 'bold'
        })
        return range
      },
    }
    return range
  }
  const tab = {
    getLastRow: lastRow,
    getLastColumn: lastColumn,
    getMaxRows: () => rowCount,
    getMaxColumns: () => columnCount,
    getFrozenRows: () => frozenRows,
    setFrozenRows(count) {
      if (count >= rowCount) throw new Error('You cannot freeze all rows.')
      frozenRows = count
    },
    getRange,
    deleteRow(nr) {
      if (rowCount - frozenRows <= 1) throw new Error("Sorry, it is not possible to delete all non-frozen rows.")
      sheetCells.splice(nr - 1, 1)
      rowCount -= 1
    },
    insertRowAfter: (after) => tab.insertRowsAfter(after, 1),
    insertRowsAfter(after, count) {
      if (after < sheetCells.length) sheetCells.splice(after, 0, ...Array.from({ length: count }, () => []))
      rowCount += count
    },
    insertColumnsAfter(after, count) {
      columnCount += count
    },
    setColumnWidth(column, width) {
      widths[column] = width
    },
  }
  const book = { getSheets: () => [tab], getUrl: () => SHEET_URL }
  const folderObject = (id) => ({
    getId: () => id,
    isTrashed: () => folders.get(id).trashed,
    createFile(blob) {
      const fileId = newId('file')
      files.set(fileId, { name: blob.name, type: blob.type, bytes: blob.bytes, parents: [id], trashed: false })
      return fileObject(fileId)
    },
  })
  const iterator = (list) => {
    let index = 0
    return { hasNext: () => index < list.length, next: () => list[index++] }
  }
  const fileObject = (id) => {
    const file = files.get(id)
    return {
      getId: () => id,
      getParents: () => iterator(file.parents.map(folderObject)),
      isTrashed: () => file.trashed,
      getMimeType: () => file.type,
      getSize: () => file.bytes.length,
      getBlob: () => ({ getBytes: () => file.bytes }),
    }
  }
  const globals = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => book,
      flush() {},
      getUi: () => ({
        alert(...args) {
          ui.alerts.push(args)
          return answer
        },
        showModalDialog(output, title) {
          ui.dialogs.push({ html: output.html, title })
        },
        createMenu(name) {
          const menu = { name, items: [] }
          ui.menus.push(menu)
          const builder = {
            addItem(label, functionName) {
              menu.items.push([label, functionName])
              return builder
            },
            addSeparator: () => builder,
            addToUi() {},
          }
          return builder
        },
        ButtonSet: { OK: 'OK', YES_NO: 'YES_NO' },
        Button: { YES: 'YES', NO: 'NO' },
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (name) => (name in properties ? properties[name] : null),
        setProperty(name, value) {
          properties[name] = value
        },
      }),
    },
    LockService: {
      getScriptLock: () => ({ tryLock: () => lockFree, releaseLock: () => lock.released++ }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput(content) {
        const output = {
          content,
          mime: 'text/plain',
          setMimeType(mime) {
            output.mime = mime
            return output
          },
        }
        return output
      },
    },
    HtmlService: {
      createHtmlOutput(html) {
        const output = { html, setWidth: () => output, setHeight: () => output }
        return output
      },
    },
    Utilities: {
      getUuid: () => randomUUID(),
      base64Decode: (text) => Array.from(Buffer.from(text, 'base64')),
      base64Encode: (bytes) => Buffer.from(bytes.map((byte) => byte & 255)).toString('base64'),
      newBlob: (bytes, type, name) => ({ bytes, type, name }),
    },
    DriveApp: {
      getFolderById(id) {
        if (!folders.has(id)) throw new Error('No item with the given ID could be found.')
        return folderObject(id)
      },
      createFolder(name) {
        const id = newId('folder')
        folders.set(id, { name, trashed: false })
        return folderObject(id)
      },
      getFileById(id) {
        if (!files.has(id)) throw new Error('No item with the given ID could be found.')
        return fileObject(id)
      },
    },
    UrlFetchApp: {
      fetch(url, options) {
        fetches.push([url, options])
        return {
          getResponseCode: () => 200,
          getHeaders: () => ({ 'content-type': 'image/png' }),
          getContent: () => [137, 80, 78, 71],
        }
      },
    },
  }
  const texts = () => sheetCells.slice(0, lastRow()).map((row) => Array.from({ length: lastColumn() }, (_, c) => (row[c] ? row[c].text : '')))
  return { globals, texts, cell, ui, properties, folders, files, fetches, lock, widths, frozen: () => frozenRows }
}

const post = (context, request) => {
  const output = context.doPost({ postData: { contents: JSON.stringify({ v: 1, key: KEY, ...request }) } })
  return { mime: output.mime, answer: JSON.parse(output.content) }
}

test('glue: doPost writes plain text cells, so formulas, numbers and dates stay the text that was sent', () => {
  const google = fakeGoogle({ values: [['english', 'polish'], ['=old', 'kot']], properties: { KEY } })
  const context = loadScript(google.globals)
  const tricky = ['=1+1', '+48 600', '@home', '1/2', 'true', '007']
  const ops = tricky.map((text, index) => ({ op: 'add', id: `w${index}`, w: `w${index}`, pl: text }))
  ops.push({ op: 'photo', id: 'w0', type: 'image/jpeg', data: JPEG })
  const { mime, answer } = post(context, { action: 'sync', ops })
  assert.equal(mime, 'application/json')
  assert.equal(answer.ok, true, JSON.stringify(answer))
  assert.deepEqual(google.texts()[0], ['english', 'polish', 'image', 'id'])
  assert.deepEqual(
    google.texts().slice(2).map((row) => row[1]),
    tricky,
  )
  assert.equal(google.texts()[1][3], '=old', 'a filled id that looks like a formula stays text too')
  assert.equal(answer.data.sheet, SHEET_URL)
  const [fileId, file] = [...google.files.entries()][0]
  assert.equal(answer.data.results.at(-1).link, driveLink(fileId))
  assert.equal(file.name, 'w0.jpg')
  assert.deepEqual(file.bytes, Array.from(Buffer.from(JPEG, 'base64')))
  assert.deepEqual([...google.folders.values()].map((folder) => folder.name), ['Fiszki zdjęcia'])
  assert.equal(google.lock.released, 1)
})

test('glue: doPost deletes rows, also the last one that is not frozen, and reads photos', () => {
  const google = fakeGoogle({
    values: [['english', 'polish', 'image', 'id'], ['cat', 'kot', 'https://img.example/cat.png', 'cat']],
    properties: { KEY },
    maxRows: 2,
    frozen: 1,
  })
  const context = loadScript(google.globals)
  const photo = post(context, { action: 'photo', id: 'cat' }).answer
  assert.deepEqual(photo, {
    v: 1,
    ok: true,
    data: { link: 'https://img.example/cat.png', type: 'image/png', data: Buffer.from([137, 80, 78, 71]).toString('base64') },
  })
  assert.deepEqual(plain(google.fetches[0][1]), { muteHttpExceptions: true, followRedirects: true })
  const { answer } = post(context, { action: 'sync', ops: [{ op: 'remove', id: 'cat' }] })
  assert.deepEqual(answer.data.results, [{ status: 'done' }])
  assert.deepEqual(answer.data.rows, [])
  assert.deepEqual(google.texts(), [['english', 'polish', 'image', 'id']])
})

test('glue: doPost without a body is a bad request, a broken sheet is internal, doGet shows no data', () => {
  const google = fakeGoogle({ values: [['english', 'polish']], properties: { KEY } })
  const context = loadScript(google.globals)
  assert.deepEqual(JSON.parse(context.doPost(undefined).content), { v: 1, ok: false, error: 'bad-request' })
  assert.deepEqual(JSON.parse(context.doPost({}).content), { v: 1, ok: false, error: 'bad-request' })
  google.globals.SpreadsheetApp.getActiveSpreadsheet = () => {
    throw new Error('Exception: Service unavailable')
  }
  assert.deepEqual(post(context, { action: 'sync', ops: [] }).answer, {
    v: 1,
    ok: false,
    error: 'internal',
    message: 'Exception: Service unavailable',
  })
  assert.equal(context.doGet().content, 'Fiszki: skrypt działa.')
})

test('menu: the items of the menu "Fiszki" and the link for the phone, escaped in the dialog', () => {
  const google = fakeGoogle()
  const context = loadScript(google.globals)
  context.onOpen()
  assert.deepEqual(plain(google.ui.menus), [
    {
      name: 'Fiszki',
      items: [
        ['Połącz z telefonem', 'connectPhone'],
        ['Nowy link', 'replaceLink'],
        ['Przygotuj arkusz', 'prepareSheet'],
      ],
    },
  ])
  for (const name of ['connectPhone', 'replaceLink', 'prepareSheet']) assert.equal(typeof context[name], 'function')
  assert.equal(
    script.connectLink('AKfy+x/y=', KEY),
    `https://magic-lewko.github.io/magic-mini-fiszki/#/connect?s=AKfy%2Bx%2Fy%3D&k=${KEY}`,
  )
  const html = script.linkDialogHtml('https://x.example/?a=1&b="<b>"')
  assert.ok(html.includes('value="https://x.example/?a=1&#38;b=&#34;&#60;b&#62;&#34;"'), html)
  assert.ok(html.includes('>Kopiuj</button>'))
  assert.ok(html.includes('Menu &#62; Google Sheet') && html.includes('Fiszki &#62; Nowy link'))
  assert.ok(html.includes('nie w Safari') && html.includes('Nikomu nie wysyłaj'))
  assert.ok(!/[\u2013\u2014]/.test(SOURCES.map(([, source]) => source).join('')), 'no long dashes')
})

test('menu: "Połącz z telefonem" before the first deployment makes the photo folder and says so', () => {
  const google = fakeGoogle()
  const context = loadScript(google.globals)
  assert.equal(context.deploymentId(), '')
  context.connectPhone()
  assert.deepEqual(plain(google.ui.alerts), [['Skrypt nie jest jeszcze wdrożony.']])
  assert.equal(google.ui.dialogs.length, 0)
  assert.equal(google.folders.size, 1)
  assert.ok(google.properties.PHOTO_FOLDER)
  assert.equal(google.properties.KEY, undefined)

  const empty = fakeGoogle()
  const deployedEmpty = loadScript(empty.globals, '')
  deployedEmpty.replaceLink()
  assert.deepEqual(plain(empty.ui.alerts), [['Skrypt nie jest jeszcze wdrożony.']])
})

test('menu: "Połącz z telefonem" makes the key once and shows the link; "Nowy link" asks and makes a new key', () => {
  const google = fakeGoogle()
  const context = loadScript(google.globals, 'AKfy-test-deployment')
  context.connectPhone()
  const key = google.properties.KEY
  assert.match(key, /^[0-9a-f]{64}$/)
  context.connectPhone()
  assert.equal(google.properties.KEY, key, 'the same key the second time')
  assert.equal(google.ui.dialogs.length, 2)
  assert.equal(google.ui.dialogs[0].title, 'Połącz z telefonem')
  assert.ok(google.ui.dialogs[0].html.includes(`#/connect?s=AKfy-test-deployment&#38;k=${key}`))
  assert.equal(google.folders.size, 1, 'the folder is made once')

  const refused = fakeGoogle({ answer: 'NO', properties: { KEY: key } })
  loadScript(refused.globals, 'AKfy-test-deployment').replaceLink()
  assert.equal(refused.properties.KEY, key, 'no new key without YES')
  assert.equal(refused.ui.dialogs.length, 0)

  const agreed = fakeGoogle({ answer: 'YES', properties: { KEY: key } })
  loadScript(agreed.globals, 'AKfy-test-deployment').replaceLink()
  assert.equal(agreed.ui.alerts[0][2], 'YES_NO')
  assert.match(agreed.ui.alerts[0][1], /Stary link przestanie działać/)
  assert.match(agreed.properties.KEY, /^[0-9a-f]{64}$/)
  assert.notEqual(agreed.properties.KEY, key)
  assert.ok(agreed.ui.dialogs[0].html.includes(agreed.properties.KEY))
})

test('menu: "Przygotuj arkusz" adds the missing headers, freezes and formats row 1, and says what it did', () => {
  const google = fakeGoogle({ values: [['english', 'notes', 'polish'], ['cat', 'x', '007']] })
  const context = loadScript(google.globals)
  context.prepareSheet()
  assert.deepEqual(google.texts()[0], ['english', 'notes', 'polish', 'sentence', 'sentence pl', 'image', 'id'])
  assert.equal(google.frozen(), 1)
  assert.equal(google.cell(0, 6).bold, true)
  assert.equal(google.cell(500, 0).format, '@')
  assert.equal(google.cell(500, 1).format, '', 'other columns keep their format')
  assert.deepEqual(google.widths, { 1: 180, 3: 180, 4: 320, 5: 320, 6: 260, 7: 160 })
  const [title, text] = google.ui.alerts[0]
  assert.equal(title, 'Przygotuj arkusz')
  assert.match(text, /Dodane nagłówki: sentence, sentence pl, image, id\./)
  assert.match(text, /Fiszki zdjęcia/)
  assert.equal(google.folders.size, 1)

  context.prepareSheet()
  assert.match(google.ui.alerts[1][1], /Nagłówki były już na miejscu\./)
  assert.equal(google.folders.size, 1)

  const empty = fakeGoogle()
  loadScript(empty.globals).prepareSheet()
  assert.deepEqual(empty.texts(), [HEADER])

  const busy = fakeGoogle({ lockFree: false })
  loadScript(busy.globals).prepareSheet()
  assert.match(busy.ui.alerts[0][0], /zajęty/)
})
