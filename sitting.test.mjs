// A whole sitting: the app builds one batch of cards after another until nothing is left. Run: node --test
// A word in its learning steps must come back in the same sitting, also after "Don't know" on the last card.
process.env.TZ = 'Europe/Warsaw'

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nowaKarta as newFsrsCard, przypomnienie as recall } from './lib/fsrs.mjs'
import { gradedCard } from './src/grading.js'
import * as s from './src/study.js'

const SECONDS_PER_CARD = 5
const deck = (n) => Array.from({ length: n }, (_, i) => ({ id: `w${i}`, w: `word${i}`, pl: `slowo${i}` }))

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

test('T2: the goal is 3000 words, known words above it are a bonus, milestones on the way', () => {
  const big = deck(5000)
  const knownCard = { stan: 'powtorka', termin: '2027-01-01T00:00:00.000Z', stabilnosc: 5, trudnosc: 5, powtorki: 2, pomylki: 0, krok: 0, ostatnio: '', wprowadzono: '' }
  const cardsFor = (n) => Object.fromEntries(big.slice(0, n).map((w) => [`${w.id}|en`, knownCard]))
  const start = s.deckProgress({ words: big, cards: cardsFor(412) })
  assert.equal(s.GOAL_WORDS, 3000)
  assert.equal(start.goal, 3000)
  assert.equal(start.goalRatio, 412 / 3000)
  assert.equal(start.bonus, 0)
  assert.equal(start.nextMilestone, 500)
  const past = s.deckProgress({ words: big, cards: cardsFor(3120) })
  assert.equal(past.goalRatio, 1)
  assert.equal(past.bonus, 120)
  assert.equal(past.nextMilestone, 3500)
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
