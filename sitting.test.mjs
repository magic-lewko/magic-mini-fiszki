// A whole sitting: the app builds one batch of cards after another until nothing is left. Run: node --test
// A word in its learning steps must come back in the same sitting, also after "Don't know" on the last card.
process.env.TZ = 'Europe/Warsaw'

import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nowaKarta as newFsrsCard, przypomnienie as recall } from './lib/fsrs.mjs'
import { gradedCard } from './src/grading.js'
import * as s from './src/study.js'

const SECONDS_PER_CARD = 5
const deck = (n) => Array.from({ length: n }, (_, i) => ({ id: `w${i}`, w: `word${i}`, pl: `slowo${i}` }))
// The built-in deck (T9): only this deck is played in seasons.
const builtIn = (n) => deck(n).map((w) => ({ ...w, talia: s.BUILT_IN_DECK }))

// The same steps as the app: build a batch, grade every card in it, build the next one with the new time.
// `gradeFor` decides the grade from the key and how many times the card was already shown in this sitting.
function playSitting({ words, cards = {}, settings = {}, now, gradeFor, maxBatches = 50 }) {
  const shown = {}
  let time = now
  for (let batch = 0; batch < maxBatches; batch++) {
    const keys = s.buildSession({ words, cards, settings, today: null, now: time, recall })
    if (!keys.length) break
    let session = s.newSession(keys)
    while (!s.sessionDone(session)) {
      const key = s.currentCard(session)
      const grade = gradeFor(key, shown[key] || 0, session)
      shown[key] = (shown[key] || 0) + 1
      cards[key] = gradedCard(cards[key] || newFsrsCard(time.toISOString()), grade, time, key)
      session = s.afterGrade(session, grade)
      time = new Date(time.getTime() + SECONDS_PER_CARD * 1000)
    }
  }
  return { cards, shown, now: time }
}

test('T1: every new word comes back in the same sitting until it leaves its learning steps', () => {
  const words = deck(40)
  const now = new Date(2026, 11, 8, 18, 0)
  // The first look: the last two cards of every round are "Don't know", the rest "Know". Later looks: "Know".
  const { cards, shown } = playSitting({
    words,
    now,
    gradeFor: (key, times, session) => (times === 0 && session.queue.length <= 2 ? 1 : 3),
  })
  const introduced = Object.keys(cards)
  // Rounds have no daily limit (T2), so the whole deck comes in. Two "Know" in a row unlock the speaking card,
  // so both directions of a word can come in.
  assert.equal(introduced.filter((k) => k.endsWith('|en')).length, 40)
  for (const key of introduced) {
    assert.equal(cards[key].stan, 'powtorka', `${key} left its learning steps in this sitting`)
    assert.ok(shown[key] >= 2, `${key} was shown again`)
  }
})

test('T1: "Don\'t know" on the very last card does not lose the word', () => {
  const words = deck(1)
  const now = new Date(2026, 11, 8, 18, 0)
  const { cards, shown } = playSitting({ words, now, gradeFor: (key, times) => (times === 0 ? 1 : 3) })
  assert.ok(shown['w0|en'] >= 2, 'the word came back after the mistake')
  assert.equal(cards['w0|en'].stan, 'powtorka')
})

test('T1: learning ahead takes only cards in learning steps due within LEARN_AHEAD_MINUTES, the soonest first', () => {
  const now = new Date(2026, 11, 8, 18, 0)
  const words = deck(4)
  const at = (minutes) => new Date(now.getTime() + minutes * 60000).toISOString()
  const base = { stabilnosc: 1, trudnosc: 5, powtorki: 1, pomylki: 0, krok: 1, ostatnio: now.toISOString(), wprowadzono: now.toISOString() }
  const cards = {
    'w0|en': { ...base, stan: 'nauka', termin: at(9) },
    'w1|en': { ...base, stan: 'ponowna', termin: at(2) },
    'w2|en': { ...base, stan: 'nauka', termin: at(s.LEARN_AHEAD_MINUTES + 5) },
    'w3|en': { ...base, stan: 'powtorka', termin: at(5) },
  }
  // A catch-up mode stops new words, so the only cards left are the ones in learning steps.
  const settings = { mowienie: false }
  const catchUp = { aktywne: 1, polowaDo: '' }
  assert.deepEqual(s.buildSession({ words, cards, settings, today: null, now, recall, catchUp }), ['w1|en', 'w0|en'])
  // With a card due now, nothing is taken ahead.
  const withDue = { ...cards, 'w3|en': { ...base, stan: 'powtorka', termin: at(-5) } }
  assert.deepEqual(s.buildSession({ words, cards: withDue, settings, today: null, now, recall, catchUp }), ['w3|en'])
})

test('T1: the home screen knows when the next cards come back today', () => {
  const now = new Date(2026, 11, 8, 18, 0)
  const words = deck(3)
  const at = (minutes) => new Date(now.getTime() + minutes * 60000).toISOString()
  const base = { stabilnosc: 1, trudnosc: 5, powtorki: 1, pomylki: 0, krok: 0, ostatnio: now.toISOString(), wprowadzono: now.toISOString() }
  const cards = {
    'w0|en': { ...base, stan: 'nauka', termin: at(95) },
    'w1|en': { ...base, stan: 'powtorka', termin: at(45) },
    'w2|en': { ...base, stan: 'powtorka', termin: at(3 * 1440) },
  }
  const catchUp = { aktywne: 1, polowaDo: '' }
  const day = s.daySummary({ words, cards, settings: { mowienie: false }, today: null, now, recall, catchUp })
  assert.equal(day.toDo, 0)
  assert.equal(day.laterToday, 2)
  assert.equal(day.nextAt, at(45))
  const empty = s.daySummary({ words, cards: { 'w2|en': cards['w2|en'] }, settings: { mowienie: false }, today: null, now, recall, catchUp })
  assert.equal(empty.nextAt, '')
})

test('T2: a sitting goes on in rounds of 10 with no daily limit, and the counters cover the whole sitting', () => {
  const words = deck(100)
  const now = new Date(2026, 11, 8, 18, 0)
  let cards = {}
  let session = null
  let time = now
  // Five rounds of "Know": 50 cards, far over the old limit of 10 new words a day.
  for (let round = 1; round <= 5; round++) {
    const keys = s.buildSession({ words, cards, settings: { mowienie: false }, today: null, now: time, recall })
    assert.equal(keys.length, s.ROUND_SIZE, `round ${round} is full`)
    session = session ? s.nextRound(session, keys) : s.newSession(keys)
    assert.equal(session.round, round)
    assert.equal(session.roundXp, 0)
    while (!s.sessionDone(session)) {
      const key = s.currentCard(session)
      cards[key] = gradedCard(cards[key] || newFsrsCard(time.toISOString()), 3, time, key)
      session = s.afterGrade(session, 3, true)
      time = new Date(time.getTime() + SECONDS_PER_CARD * 1000)
    }
    assert.ok(session.roundXp > 0)
  }
  assert.equal(s.clearedInSitting(session), 50)
  assert.equal(session.graded, 50)
  assert.equal(session.bestCombo, 50)
  assert.ok(s.buildSession({ words, cards, settings: { mowienie: false }, today: null, now: time, recall }).length > 0, 'and it still goes on')
})

test('T9: the goal is the end of the current season of 1000 words, milestones on the way', () => {
  const big = builtIn(5000)
  const knownCard = { stan: 'powtorka', termin: '2027-01-01T00:00:00.000Z', stabilnosc: 5, trudnosc: 5, powtorki: 2, pomylki: 0, krok: 0, ostatnio: '', wprowadzono: '' }
  const cardsFor = (n) => Object.fromEntries(big.slice(0, n).map((w) => [`${w.id}|en`, knownCard]))
  const start = s.deckProgress({ words: big, cards: cardsFor(412) })
  assert.equal(s.SEASON_WORDS, 1000)
  assert.deepEqual([start.season, start.seasons, start.goal, start.goalDone], [1, 5, 1000, 412])
  assert.equal(start.goalRatio, 412 / 1000)
  assert.equal(start.bonus, 0)
  assert.equal(start.nextMilestone, 500)
  // 999 started: still season 1. The 1000th opens season 2 and the goal jumps to 2000.
  assert.equal(s.deckProgress({ words: big, cards: cardsFor(999) }).season, 1)
  const second = s.deckProgress({ words: big, cards: cardsFor(1000) })
  assert.deepEqual([second.season, second.goal, second.goalRatio], [2, 2000, 0.5])
  // Someone who already started 3120 words is in season 4 at once.
  const past = s.deckProgress({ words: big, cards: cardsFor(3120) })
  assert.deepEqual([past.season, past.goal, past.goalRatio, past.bonus], [4, 4000, 3120 / 4000, 0])
  assert.equal(past.nextMilestone, 3500)
  // All started: the last season, the goal is the whole deck.
  assert.deepEqual([s.deckProgress({ words: big, cards: cardsFor(5000) }).season, s.deckProgress({ words: big, cards: cardsFor(5000) }).goal], [5, 5000])
  // A smaller deck is a goal by itself.
  assert.equal(s.deckProgress({ words: deck(40), cards: {} }).goal, 40)
  assert.equal(s.milestoneReached(49, 50), 50)
  assert.equal(s.milestoneReached(50, 51), 0)
  assert.equal(s.milestoneReached(90, 600), 500, 'a jump celebrates only the biggest one')
})

test('T3: the combo multiplies XP: x2 from 10 in a row, x3 from 20, x4 from 30 and no more', () => {
  assert.deepEqual([0, 9, 10, 19, 20, 30, 99].map(s.comboMultiplier), [1, 1, 2, 2, 3, 4, 4])
  let session = s.newSession(Array.from({ length: 40 }, (_, i) => `k${i}`))
  const gains = []
  const ups = []
  for (let i = 0; i < 31; i++) {
    session = s.afterGrade(session, 3)
    gains.push(session.gained)
    if (session.multiplierUp) ups.push(session.combo)
  }
  assert.deepEqual(ups, [10, 20, 30])
  assert.equal(gains[0], 50)
  assert.equal(gains[9], 50 * 2 + 10, 'the 10th card: x2 and the bonus for every fifth')
  assert.equal(gains[10], 100)
  assert.equal(gains[30], 200)
  session = s.afterGrade(session, 1)
  assert.equal(session.combo, 0, '"Don\'t know" resets the combo')
  assert.equal(session.gained, 10)
  assert.equal(session.bestCombo, 31)
  session = s.afterGrade(session, 2)
  assert.equal(session.gained, 30, 'after a reset the multiplier is x1 again')
})

test('T3: levels from all XP, the first ones fast, later ones slower', () => {
  assert.deepEqual(s.levelFromXp(0), { level: 1, into: 0, needed: 400, ratio: 0 })
  assert.deepEqual(s.levelFromXp(399), { level: 1, into: 399, needed: 400, ratio: 399 / 400 })
  assert.deepEqual(s.levelFromXp(400), { level: 2, into: 0, needed: 600, ratio: 0 })
  assert.equal(s.levelFromXp(1000).level, 3)
  assert.equal(s.levelFromXp(-5).level, 1, 'a broken value does not break the screen')
  assert.equal(s.levelFromXp('x').level, 1)
  // Every next level needs more XP than the one before.
  const sizes = [1, 2, 3, 10, 50].map((l) => s.LEVEL_BASE_XP + s.LEVEL_STEP_XP * (l - 1))
  assert.ok(sizes.every((n, i) => i === 0 || n > sizes[i - 1]))
})

test('T3: the level formula gives the same as counting level by level, also for huge or broken XP', () => {
  // Counting level by level, the slow way, up to level 300.
  let xp = 0
  for (let level = 1; level <= 300; level++) {
    const needed = s.LEVEL_BASE_XP + s.LEVEL_STEP_XP * (level - 1)
    for (const into of [0, 1, needed - 1]) {
      assert.deepEqual(s.levelFromXp(xp + into), { level, into, needed, ratio: into / needed }, `${xp + into} XP`)
    }
    xp += needed
  }
  // An edited backup with an absurd number does not hang the app: the answer comes at once and stays finite.
  for (const value of [1e19, 1e30, Number.MAX_VALUE, Infinity]) {
    const result = s.levelFromXp(value)
    assert.ok(Number.isFinite(result.level) && result.ratio >= 0 && result.ratio < 1, `${value}: ${JSON.stringify(result)}`)
    assert.deepEqual(result, s.levelFromXp(s.MAX_LEVEL_XP))
  }
})

test('T3: the daily goal counts today\'s grades against the goal from the settings', () => {
  const now = new Date(2026, 11, 8, 18, 0)
  const history = { '2026-12-08': { oceny: 45, nowe: 3, exp: 1200, sekundy: 0, tempo: 0 }, '2026-12-07': { oceny: 300, nowe: 0, exp: 9000, sekundy: 0, tempo: 0 } }
  assert.deepEqual(s.dailyGoal(history, { celDzienny: 60 }, now), { goal: 60, done: 45, ratio: 0.75, reached: false })
  assert.equal(s.dailyGoal(history, { celDzienny: 30 }, now).reached, true)
  assert.equal(s.dailyGoal(history, { celDzienny: 30 }, now).ratio, 1)
  assert.equal(s.xpToday(history, now), 1200)
  assert.equal(s.xpToday({}, now), 0)
  assert.deepEqual(s.DAILY_GOAL_OPTIONS, [30, 60, 100, 150, 200, 300])
})

// --- T9: seasons of 1000 words ---

const seasonCard = (state = 'powtorka', due = '2027-01-01T00:00:00.000Z') => ({ stan: state, termin: due, stabilnosc: 5, trudnosc: 5, powtorki: 2, pomylki: 0, krok: 0, ostatnio: '', wprowadzono: '2026-01-01T00:00:00.000Z' })
const startedFirst = (list, n) => Object.fromEntries(list.slice(0, n).map((w) => [`${w.id}|en`, seasonCard()]))
const SEASON_NOW = new Date(2026, 8, 15, 10, 0)
const newIn = (keys, cards) => keys.filter((k) => !cards[k] || cards[k].stan === 'nowa')

test('T9: new words come only from the current season, never from the next one', () => {
  const big = builtIn(5000)
  const cards = startedFirst(big, 999)
  const round = s.buildSession({ words: big, cards, settings: { mowienie: false }, today: null, now: SEASON_NOW, recall })
  // One word is left in season 1: number 1000 (w999). Word 1001 (w1000) is locked.
  assert.deepEqual(newIn(round, cards), ['w999|en'])
  assert.ok(s.seasonState({ words: big, cards }).locked.has('w1000'))
  // With w999 started, season 2 opens and its words come in.
  const next = { ...cards, 'w999|en': seasonCard() }
  const round2 = s.buildSession({ words: big, cards: next, settings: { mowienie: false }, today: null, now: SEASON_NOW, recall })
  assert.equal(newIn(round2, next)[0], 'w1000|en')
})

test('T9: a skipped word counts as done for the season', () => {
  const big = builtIn(3000)
  const cards = startedFirst(big, 990)
  const skipped = Object.fromEntries(big.slice(990, 1000).map((w) => [w.id, '2026-09-15']))
  assert.equal(s.seasonState({ words: big, cards }).season, 1)
  assert.equal(s.seasonState({ words: big, cards, skipped }).season, 2)
})

test('T9: words with progress outside the season keep coming back in reviews', () => {
  const big = builtIn(5000)
  const cards = { ...startedFirst(big, 10), 'w2500|en': seasonCard('powtorka', '2026-09-14T10:00:00.000Z') }
  const round = s.buildSession({ words: big, cards, settings: { mowienie: false }, today: null, now: SEASON_NOW, recall })
  assert.equal(round[0], 'w2500|en', 'the due review comes first, although it is in season 3')
  assert.ok(round.slice(1).every((k) => Number(k.slice(1, k.indexOf('|'))) < 1000), 'and new words are from season 1')
})

test('T9: when the rest of the season is blocked by interference, the next free words in the deck order come in', () => {
  const big = builtIn(2000)
  const cards = { ...startedFirst(big, 999), 'w5|en': seasonCard('nauka', '2026-09-16T10:00:00.000Z') }
  const collisions = { w999: ['w5'], w5: ['w999'] }
  const round = s.buildSession({ words: big, cards, settings: { mowienie: false }, today: null, now: SEASON_NOW, recall, collisions })
  assert.ok(!round.includes('w999|en'), 'w999 waits because of w5')
  assert.equal(newIn(round, cards)[0], 'w1000|en', 'so a word from season 2 comes instead of nothing')
})

test('T9: only the built-in deck has seasons, own decks are always open, also big ones', () => {
  assert.equal(s.BUILT_IN_DECK, JSON.parse(readFileSync(new URL('./src/public/deck.json', import.meta.url), 'utf8')).nazwa)
  assert.deepEqual([s.deckProgress({ words: deck(40), cards: {} }).season, s.deckProgress({ words: deck(40), cards: {} }).goal], [0, 40])
  // A big own deck (a pasted list of 1500 words) has no seasons either.
  const bigOwn = deck(1500).map((w) => ({ ...w, talia: 'My list' }))
  assert.deepEqual([s.seasonState({ words: bigOwn, cards: {} }).season, s.deckProgress({ words: bigOwn, cards: {} }).goal], [0, 1500])
  const big = builtIn(1500)
  const own = [{ id: 'mine1', w: 'mine', pl: 'moje', talia: 'Mine' }]
  const state = s.seasonState({ words: [...big, ...own], cards: {} })
  assert.deepEqual([state.season, state.seasons, state.end], [1, 2, 1000])
  assert.ok(!state.locked.has('mine1'))
  // A turned off big deck has no seasons.
  assert.equal(s.seasonState({ words: [...big, ...own], cards: {}, disabledDecks: ['English 5000'] }).season, 0)
})

test('T9: resetting or restoring one early word does not take a season back', () => {
  const big = builtIn(3000)
  const cards = startedFirst(big, 2100)
  assert.equal(s.seasonState({ words: big, cards }).season, 3)
  // Word 120 reset: 2099 words done, still season 3, and word 120 comes back first among the new words.
  const reset = { ...cards }
  delete reset['w120|en']
  assert.deepEqual([s.seasonState({ words: big, cards: reset }).season, s.deckProgress({ words: big, cards: reset }).goal], [3, 3000])
  const round = s.buildSession({ words: big, cards: reset, settings: { mowienie: false }, today: null, now: SEASON_NOW, recall })
  assert.equal(newIn(round, reset)[0], 'w120|en')
  // The same with interference on word 120: the other words of season 3 still come in.
  const busy = { ...reset, 'w5|en': seasonCard('nauka', '2026-09-16T10:00:00.000Z') }
  const blocked = s.buildSession({ words: big, cards: busy, settings: { mowienie: false }, today: null, now: SEASON_NOW, recall, collisions: { w120: ['w5'], w5: ['w120'] } })
  assert.equal(newIn(blocked, busy)[0], 'w2100|en')
})

test('T9: the season counter counts started and skipped words of the built-in deck, not own words', () => {
  const big = builtIn(5000)
  // 699 started and 300 skipped: one word is left, and the counter says so.
  const cards = startedFirst(big, 699)
  const skipped = Object.fromEntries(big.slice(699, 999).map((w) => [w.id, '2026-09-15']))
  const almost = s.deckProgress({ words: big, cards, skipped })
  assert.deepEqual([almost.season, almost.goalDone, almost.goal, almost.known], [1, 999, 1000, 699])
  // The last one opens season 2: 1000 of 2000, so 1000 new words to go.
  const next = s.deckProgress({ words: big, cards: { ...cards, 'w999|en': seasonCard() }, skipped })
  assert.deepEqual([next.season, next.goalDone, next.goal, next.goal - next.goalDone], [2, 1000, 2000, 1000])
  // 200 started words of an own list do not fill the season and give no bonus.
  const own = deck(200).map((w) => ({ ...w, id: `own${w.id}`, talia: 'My list' }))
  const ownCards = Object.fromEntries(own.map((w) => [`${w.id}|en`, seasonCard()]))
  const mixed = s.deckProgress({ words: [...big, ...own], cards: ownCards })
  assert.deepEqual([mixed.season, mixed.goalDone, mixed.known, mixed.bonus], [1, 0, 200, 0])
})

// --- T8: the "Know" sound climbs with the combo ---

test('T8: the "Know" sound goes one semitone up per combo card, up to an octave, and back down after a mistake', async () => {
  const { comboPitch, COMBO_PITCH_STEPS } = await import('./src/sounds.js')
  const steps = Array.from({ length: 16 }, (_, combo) => comboPitch(combo))
  assert.equal(steps[0], 1)
  for (let i = 1; i <= COMBO_PITCH_STEPS; i++) assert.ok(steps[i] > steps[i - 1], `combo ${i} is higher than ${i - 1}`)
  assert.ok(Math.abs(steps[12] - 2) < 1e-9, 'combo 12 is one octave up')
  assert.equal(steps[15], steps[12], 'and it stays there')
  // A mistake sets the combo to 0, so the sound is back at the bottom. Broken values give the plain sound.
  assert.deepEqual([comboPitch(0), comboPitch(-3), comboPitch(NaN), comboPitch(undefined)], [1, 1, 1, 1])
})

// T12: the basic levels (A1, A2) of the built-in deck are out of study, except the tricky A2 words.
const leveled = (list) => list.map(([id, poziom, talia = s.BUILT_IN_DECK]) => ({ id, w: id, pl: `pl ${id}`, poziom, talia }))

test('T12: basic words of the built-in deck do not come in, tricky A2, higher levels and own words do', () => {
  const words = leveled([['the', 'A1'], ['become', 'A2'], ['actually', 'A2'], ['abroad', 'B1'], ['mine', 'A1', 'My list']])
  const round = s.buildSession({ words, cards: {}, settings: { mowienie: false }, today: null, now: SEASON_NOW, recall })
  assert.deepEqual(newIn(round, {}).sort(), ['abroad|en', 'actually|en', 'mine|en'])
  assert.deepEqual(words.map((w) => s.isBasic(w)), [true, true, false, false, false])
})

test('T12: a started basic word stops coming back, but its card stays in the save untouched', () => {
  const words = leveled([['the', 'A1'], ['abroad', 'B1']])
  const due = seasonCard('powtorka', '2026-09-14T10:00:00.000Z')
  const cards = { 'the|en': due, 'abroad|en': due }
  const round = s.buildSession({ words, cards, settings: { mowienie: false }, today: null, now: SEASON_NOW, recall })
  assert.deepEqual(round, ['abroad|en'])
  assert.equal(cards['the|en'], due, 'the card of the basic word is still there, as it was')
  const progress = s.deckProgress({ words, cards })
  assert.deepEqual([progress.total, progress.known], [1, 1], 'the goal and the bar leave the basic word out')
  assert.deepEqual([s.statistics({ words, cards }).total, s.deckList({ words, cards })[0].total], [1, 1])
})

test('T12: seasons count only the words that are left, so started basic words do not open a season', () => {
  const basic = leveled(Array.from({ length: 1200 }, (_, i) => [`a${i}`, 'A1']))
  const rest = leveled(Array.from({ length: 1500 }, (_, i) => [`b${i}`, 'B1']))
  const cards = startedFirst(basic, 1200)
  const state = s.seasonState({ words: [...basic, ...rest], cards })
  assert.deepEqual([state.season, state.seasons, state.done, state.end], [1, 2, 0, 1000])
})

test('T12: the real deck keeps the tricky A2 words, B1 and above, and starts with a tricky word', () => {
  const real = JSON.parse(readFileSync(new URL('./src/public/deck.json', import.meta.url), 'utf8'))
  const words = real.slowa.map((w) => ({ ...w, talia: real.nazwa }))
  const byId = new Map(words.map((w) => [w.id, w]))
  const kept = words.filter((w) => !s.isBasic(w))
  assert.ok(kept.every((w) => !['A1'].includes(w.poziom)), 'no A1 word is left')
  assert.ok(kept.filter((w) => w.poziom === 'A2').length >= 90, 'about a hundred tricky A2 words are left')
  for (const id of ['actually', 'chef', 'billion', 'whether', 'advice', 'coach']) assert.equal(byId.get(id)?.poziom, 'A2', id)
  assert.ok(kept.length > 3000 && kept.length < 3500, `${kept.length} words are left`)
  const round = s.buildSession({ words, cards: {}, settings: { mowienie: false }, today: null, now: SEASON_NOW, recall })
  assert.equal(byId.get(round[0].split('|')[0]).poziom, 'A2', 'the first new word is a tricky A2 word')
})
