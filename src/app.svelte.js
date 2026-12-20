// App control: study by swipe, the home screen, menu, decks, adding words, backup, offline.
// Domain data (progress, deck) and all actions live here, and Svelte components only draw the state from ui.svelte.js
// and call actions from here. Session logic is in study.js, saving in storage.js and database.js.

import { nowaKarta as newFsrsCard, przypomnienie as recall } from '../lib/fsrs.mjs'
import * as study from './study.js'
import * as storage from './storage.js'
import * as database from './database.js'
import { buildCollisions, indexKey } from './collisions.js'
import { addDeck, merge, normalizeWord, parsePasted } from './words.js'
import {
  MAX_HIDE_WITHOUT_ASKING,
  SHEET_DECK,
  addOp,
  afterAnswer,
  changeOps,
  connectLink,
  enqueue,
  inSheet,
  isStandalone,
  mergeSheet,
  nextBatch,
  isSheetAddress,
  parseConnectLink,
  photoBody,
  readAnswer,
  removeOp,
  restoreOps,
  scriptUrl,
  syncBody,
  syncErrorText,
  uploadOps,
  waitingIds,
  wordsFromRows,
} from './sheet.js'
import { vibrate } from './haptics.js'
import { speak } from './speech.js'
import { comboPitch, playSound } from './sounds.js'
import { gradedCard, sessionWithout, sessionWithoutCurrent, sessionWithoutWord } from './grading.js'
import {
  CARDS_WITH_TIP,
  DAYS_TO_BACKUP_REMINDER,
  END_CELEBRATION_MS,
  FLY_OUT_MS,
  FLY_OUT_NO_MOTION_MS,
  GRADES,
  WINS,
  MAX_ERRORS_IN_PREVIEW,
  SECONDS_TO_UNDO,
  SKIP_TIP,
  capitalize,
  count,
  dayLabel,
  daysSince,
  errorText,
  formatTime,
  plural,
  skippedCardsText,
  wordsForDeck,
} from './text.js'
import { flash, reducedMotion, setMessage, toast, ui } from './ui.svelte.js'

// T16: the sheet is read when the app opens, when it comes back to the screen, when the internet is back and every
// two minutes. The gap only stops two of them from reading twice in a row; a change on the phone goes after a moment.
const SHEET_SYNC_GAP_MS = 5000
const SHEET_EVERY_MS = 120000
const SHEET_SOON_MS = 800
const SHEET_RETRY_MS = [5000, 15000, 60000]
// Apps Script needs a few seconds to start, and a big first upload more.
const SHEET_TIMEOUT_MS = 30000
const SHEET_MAX_PARTS = 20
// T18: the deck of words added one by one in "Add word" when no sheet is connected.
const MY_WORDS_DECK = 'My words'
// T17: photos on the phone are small JPEGs, and one sync downloads at most this many new ones.
const PHOTO_SIZE = 800
const PHOTO_QUALITY = 0.8
const MAX_PHOTO_FETCHES = 20
const PHOTO_ERRORS = {
  'no-photo': 'the image cell is empty',
  'not-allowed': 'put the photo in the Drive folder "Fiszki zdjęcia" or use a web link (https)',
  'too-big': 'the photo is bigger than 5 MB',
  'not-image': 'the link is not a picture',
  'fetch-failed': 'the site did not give the picture',
}

let state = storage.defaultState()
let words = []
let decks = []
let byId = new Map()
let index = []
let collisions = Object.create(null)
let collisionsKey = ''
let collisionsTime = 0
let libraryLoaded = false
let session = null
let skipCelebration = null
let celebrationTimer = 0
let cardsWithTip = 0
let revealTime = 0
let paceTimers = []
let undo = null
let undoUntil = 0
let undoTimer = 0
let hintLevel = null
let hintUsed = false
let hintTimer = 0
let revealAtOnce = false
let deckNameByHand = false
let busy = false
let cardStart = 0
let registration = null
let waitingForUpdate = false
let importSource = null
let importResult = null
let previewTimer = 0
let savingWords = false

// One writer of the word library at a time: the sheet sync, adding words, a backup, removing a deck and "Reload words"
// each save the whole library, so two at once would lose the words of the first one.
function lockLibrary() {
  if (savingWords) {
    toast('Words are being saved. Try again in a moment.', 'important')
    return false
  }
  savingWords = true
  return true
}
// Feedback during study (T3): study time of the sitting and the queue of wins over the screen.
let sittingSeconds = 0
let winQueue = []
let winTimer = 0
let sittingStart = null
let homeTimer = 0
let sheetSyncing = false
let lastSheetSync = 0
let sheetQueue = []
let queueLoaded = false
let sheetTimer = 0
let sheetRetry = 0
let sheetAgain = false
let photoSet = new Set()
let photosBusy = false
// Photo links that failed in this run of the app: id -> { link, text }.
const photoFailed = new Map()

// Domain data for components (menu, banners). Reading through a getter tracks ui.version, so the view
// is counted again after every save.
export const model = {
  get state() {
    void ui.version
    return state
  },
  get words() {
    void ui.version
    return words
  },
  get decks() {
    void ui.version
    return decks
  },
  get index() {
    void ui.version
    return index
  },
  get collisions() {
    void ui.version
    return collisions
  },
  get collisionsTime() {
    void ui.version
    return collisionsTime
  },
  get session() {
    void ui.version
    return session
  },
  get undo() {
    void ui.version
    return undo
  },
}

export const isBusy = () => busy

// Data changed outside a save, or the menu must be drawn again.
const touch = () => {
  ui.version += 1
}

function refreshMenu() {
  ui.reportsText = ''
  touch()
}

// Saving after every grade is synchronous. An error stays on the screen until the next save succeeds.
export function saveState() {
  const result = storage.save(state)
  const text = result.ok ? '' : `Could not save progress (${result.error}). Make a backup in the menu before you close the app.`
  setMessage('save', text, false)
  touch()
  return result.ok
}

// The search index is counted once when the deck loads, so filtering 3000 words after each key is smooth.
function setLibrary(library) {
  words = library.words
  decks = library.decks
  byId = new Map(words.map((w) => [w.id, w]))
  index = study.buildIndex(words)
  touch()
  afterFirstRender(prepareCollisions)
}

// The collision index (interference between words) is counted once per deck: about 50 ms with 3000 words in Node.
// It lives in IndexedDB under a key from the word count and a checksum, so a deck change forces a new count.
// We count it after the first render, so even on a slow phone it does not delay the start.
async function prepareCollisions() {
  if (!words.length) {
    collisions = Object.create(null)
    collisionsKey = ''
    return
  }
  const key = indexKey(words)
  if (collisionsKey === key) return
  const saved = await database.loadCollisions(key)
  if (saved) {
    collisions = saved
    collisionsKey = key
    touch()
    return
  }
  const start = performance.now()
  collisions = buildCollisions(words)
  collisionsTime = Math.round(performance.now() - start)
  collisionsKey = key
  touch()
  database.saveCollisions(key, collisions)
}

// One frame to draw the screen, then the task. No requestIdleCallback, because Safari on iOS does not have it,
// and a separate fallback path would be the only branch the Chrome smoke test never goes through.
function afterFirstRender(action) {
  requestAnimationFrame(() => setTimeout(() => Promise.resolve(action()).catch(() => {}), 0))
}

// Until the saved deck loads, it must not be overwritten (adding words or a backup would save an incomplete list).
async function ensureLibrary() {
  if (libraryLoaded) return true
  try {
    setLibrary(await database.loadLibrary())
    libraryLoaded = true
    setMessage('database', '')
    return true
  } catch (error) {
    const text =
      error?.name === 'DatabaseNotResponding' ? error.message : `Could not load words from the phone storage (IndexedDB): ${errorText(error)}. Close and open the app.`
    setMessage('database', text)
    return false
  }
}

// Top bar: the only progress indicator in the whole app (F).

export const deckProgress = () =>
  study.deckProgress({ words, cards: state.karty, disabledDecks: state.ustawienia.wylaczoneTalie, skipped: state.pominiete })

// The goal bar: the fill is known words of the current season (T9), the lighter part is solid words
// (stability >= 30 days). The numbers are on the home screen.
function refreshBar() {
  const p = deckProgress()
  ui.bar = {
    known: p.goalRatio,
    solid: p.solidGoalRatio,
    label: `Done ${p.goalDone} of ${p.goal} words of the goal, solid ${p.goalSolid}`,
  }
  return p
}

// Sounds only when they are on in the settings (T3).
const sound = (name, pitch = 1) => {
  if (state.ustawienia.dzwieki) playSound(name, pitch)
}

// The bar over the card during study (T14): cards today of the daily goal, cards in a row with the multiplier and
// the round progress. XP and the level still count and are saved (expRazem, historia), the bar only does not show them.
function refreshHud() {
  if (!session) {
    ui.hud = null
    return
  }
  const goal = study.dailyGoal(state.historia, state.ustawienia)
  ui.hud = {
    training: session.training,
    round: session.round || 1,
    cleared: session.cleared,
    total: session.total,
    combo: session.combo,
    multiplier: study.comboMultiplier(session.combo),
    goalDone: goal.done,
    goal: goal.goal,
  }
}

// Wins over the whole screen (T3, look A): the end of a round, the daily goal, a new season and a milestone of known
// words. There is no level win: the level still counts, but is not shown.
// They come one after another, each goes away by itself or with a tap, and study goes on under them.
function celebrate(wins) {
  if (!wins.length) return
  winQueue.push(...wins)
  if (!ui.win) nextWin()
}

function nextWin() {
  clearTimeout(winTimer)
  const win = winQueue.shift()
  ui.win = win ?? null
  if (!win) return
  sound(win.sound)
  vibrate(win.kind === 'round' ? 'combo' : 'end')
  winTimer = setTimeout(nextWin, win.ms)
}

export function skipWin() {
  if (ui.win) nextWin()
}

// Look A: the round win says where the day stands, not how much XP the round gave.
function roundWin(done) {
  const goal = study.dailyGoal(state.historia, state.ustawienia)
  return { ...WINS.round, kind: 'round', title: `Round ${done.round} done`, line: `${goal.done}/${goal.goal} today` }
}

// T9: the last word of a season opens the next one, with the biggest win of all. A grade, a skip or a word marked
// as known in the list can all close a season.
function seasonWin(seasonBefore, p) {
  if (!(p.season > seasonBefore && seasonBefore > 0)) return null
  return { ...WINS.season, kind: 'season', title: `Season ${p.season} unlocked!`, line: `${p.goal - p.goalDone} new words to go` }
}

// Wins earned by one grade: compared with the state from before it.
function winsAfterGrade(before) {
  const wins = []
  const p = deckProgress()
  const season = seasonWin(before.season, p)
  if (season) wins.push(season)
  const milestone = study.milestoneReached(before.known, p.known)
  if (milestone) {
    const left = p.goal - p.goalDone
    const line = left <= 0 ? 'Bonus words' : p.season ? `${left} to finish season ${p.season}` : `${left} to the goal`
    wins.push({ ...WINS.milestone, kind: 'milestone', title: `${milestone} words`, line })
  }
  const goal = study.dailyGoal(state.historia, state.ustawienia)
  if (goal.reached && !before.goalReached) wins.push({ ...WINS.goal, kind: 'goal', title: 'Daily goal!', line: `${goal.goal} cards today` })
  return wins
}

export const offlineReady = () => !!navigator.serviceWorker?.controller && !!ui.offline && !ui.offline.error && ui.offline.saved === ui.offline.files

// The offline badge is a warning, so it goes away when everything is saved, and never hangs over the card:
// during study the top of the screen has nothing to click (C1). The offline state is in the menu.
function refreshBadge() {
  const ok = offlineReady()
  ui.badgeOk = ok
  ui.badgeHidden = ok || ui.screen === 'card'
}

// Screens

export function showScreen(name, screenData = null) {
  ui.screen = name
  endCelebrations()
  ui.data = screenData
  ui.screenNr += 1
  if (name !== 'card') {
    ui.actions = null
    ui.hud = null
    stopPace()
  }
  // During study the top has nothing to click (B): the menu comes back only on the home screen.
  ui.menuButtonHidden = name === 'card'
  refreshBar()
  refreshBadge()
  // A screen change changes the session and the undo, which the menu shows.
  touch()
}

// Celebrations can be skipped with a tap: one click ends the animation and shows the final state at once.
export function endCelebration() {
  if (!skipCelebration) return
  const skip = skipCelebration
  skipCelebration = null
  skip()
}

// Called at every screen change, so no celebration is left stopped halfway.
const endCelebrations = endCelebration

// Catch-up mode comes from the backlog before cutting by the cap, so we count it before every card pick.
function refreshCatchUp(now = new Date()) {
  const due = study.dueCount({
    words,
    cards: state.karty,
    settings: state.ustawienia,
    now,
    skipped: state.pominiete,
    disabledDecks: state.ustawienia.wylaczoneTalie,
  })
  const previous = study.withDefaultCatchUp(state.nadrabianie)
  const next = study.nextCatchUp(previous, due, state.ustawienia, now)
  if (next.aktywne !== previous.aktywne || next.polowaDo !== previous.polowaDo) {
    state.nadrabianie = next
    saveState()
  }
  return next
}

export const pickOptions = (now = new Date()) => ({
  words,
  cards: state.karty,
  settings: state.ustawienia,
  today: state.dzis,
  now,
  skipped: state.pominiete,
  // A turned off deck leaves study with one filter in the engine (H).
  disabledDecks: state.ustawienia.wylaczoneTalie,
  catchUp: state.nadrabianie,
  collisions,
  recall,
})

export const wordById = (id) => byId.get(id)

export function startSession() {
  forgetUndo()
  if (!words.length) {
    showNoWords()
    return
  }
  const now = new Date()
  refreshCatchUp(now)
  const keys = study.buildSession(pickOptions(now))
  if (!keys.length) {
    session = null
    showHome()
    return
  }
  session = study.newSession(keys)
  sittingSeconds = 0
  sittingStart = startOfSitting()
  showCard()
}

// T8: where a sitting started, so the home screen can count XP and the goal words up from there after it.
const startOfSitting = () => ({ xp: state.expRazem, goalDone: deckProgress().goalDone })

// Training on cards where the user already made a mistake. Grades do not change card state or due dates.
export function hardSession() {
  closeMenu()
  forgetUndo()
  if (!words.length) {
    showNoWords()
    return
  }
  const keys = study.hardCards({
    words,
    cards: state.karty,
    settings: state.ustawienia,
    skipped: state.pominiete,
    disabledDecks: state.ustawienia.wylaczoneTalie,
  })
  if (!keys.length) {
    toast('No hard words.')
    return
  }
  session = study.newSession(keys, true)
  sittingSeconds = 0
  sittingStart = startOfSitting()
  showCard()
}

export const hardCount = () => study.hardCount({ words, cards: state.karty, skipped: state.pominiete, disabledDecks: state.ustawienia.wylaczoneTalie })

export function pronounce(text) {
  if (!speak(text)) toast('No speech synthesis on this device.', 'error')
}

// The card leaves the session without a grade and without a save.
function dropCurrent() {
  session = sessionWithoutCurrent(session)
  if (study.sessionDone(session)) finishRound()
  else showCard()
}

// A sitting goes on in rounds while there is something to study (T1, T2): due cards first, then new words with no
// daily limit. Cards in their learning steps come back when their time comes, or ahead when nothing else is left,
// so a word graded a moment ago is not left for tomorrow. Each finished round gets a short win and the next one starts
// under it. Training is a fixed list, so it ends after its cards.
function finishRound(wins = []) {
  if (session && !session.training) {
    const now = new Date()
    refreshCatchUp(now)
    const keys = study.buildSession(pickOptions(now))
    if (keys.length) {
      const done = session
      session = study.nextRound(session, keys)
      celebrate([...wins, roundWin(done)])
      showCard()
      return
    }
  }
  showSessionEnd()
  celebrate(wins)
}

function showCard() {
  const key = study.currentCard(session)
  const { id, direction } = study.splitKey(key)
  const word = byId.get(id)
  if (!word) {
    // The deck only grows, but if a word is missing, there is nothing to show.
    dropCurrent()
    return
  }
  hintLevel = null
  hintUsed = false
  clearTimeout(hintTimer)
  stopPace()
  ui.newCard()
  ui.swipeDirection = ''
  if (direction === 'pl') drawHint(word)
  const cardData = {
    word,
    direction,
    front: direction === 'en' ? study.frontMeaning(word, state.karty[key]?.powtorki || 0) : null,
    isNew: study.isNew(state.karty[key]),
    training: session.training,
    tip: cardsWithTip < CARDS_WITH_TIP,
  }
  cardsWithTip += 1
  showScreen('card', cardData)
  showPhoto(key, id)
  refreshHud()
  // After an undone grade the card comes back revealed at once, without vibration and without speaking again.
  if (revealAtOnce) {
    revealAtOnce = false
    ui.card.revealed = true
    startPace()
  }
  refreshActions()
  cardStart = performance.now()
  if (direction === 'pl') {
    hintTimer = setTimeout(() => {
      if (ui.screen === 'card') ui.card.hintButton = true
    }, study.HINT_DELAY_SECONDS * 1000)
  }
}

function drawHint(word) {
  const level = hintLevel ?? state.ustawienia.podpowiedzMowienie
  ui.card.hint = study.hint(word.w, level) || ''
}

// Desirable difficulty: the button is invisible for the first 7 seconds, and using it lowers "Know".
export function useHint() {
  const word = ui.data?.word
  if (ui.screen !== 'card' || !word) return
  hintLevel = study.nextHint(hintLevel ?? state.ustawienia.podpowiedzMowienie)
  hintUsed = true
  drawHint(word)
  refreshActions()
}

// The study screen has no visible button (B). These buttons are real, have labels and work from the keyboard,
// but only the screen reader sees them: without them an app driven only by swipes would be unusable
// with VoiceOver.
function refreshActions() {
  if (ui.screen !== 'card' || !session) {
    ui.actions = null
    return
  }
  const isNew = study.isNew(state.karty[study.currentCard(session)])
  ui.actions = [
    !ui.card.revealed && ['Reveal card', reveal],
    // Grades are available at once, the same as swipes: the screen reader does not have to reveal the card first.
    [GRADES[1].label, () => gradeCard(1)],
    [GRADES[2].label, () => gradeCard(2)],
    [GRADES[3].label, () => gradeCard(3)],
    isNew && [GRADES[4].label, () => gradeCard(4)],
    ['Skip this word', skipCurrent],
    // A double tap undoes with no time limit, so the screen reader does too: 6 seconds apply only to the hint on screen.
    !!undo && ['Undo last grade', undoGrade],
    ['End study', exitToHome],
    !!ui.win && ['Close the win', skipWin],
  ]
    .filter(Boolean)
    .map(([text, action]) => ({ text, action }))
}

// Answer time as a signal (C): the card border changes color 0-3 s / 3-8 s / over 8 s. It counts from
// revealing, because only then the user really looks for the answer. No digits and no ticking.
function startPace() {
  stopPace()
  revealTime = performance.now()
  paceTimers = [
    setTimeout(() => {
      ui.card.paceMedium = true
    }, study.MEDIUM_PACE_SECONDS * 1000),
    setTimeout(() => {
      ui.card.paceSlow = true
    }, study.SLOW_PACE_SECONDS * 1000),
  ]
}

function stopPace() {
  for (const t of paceTimers) clearTimeout(t)
  paceTimers = []
  revealTime = 0
}

// Seconds from revealing to grading. A card graded without revealing ("Already know") has no answer time.
const answerSeconds = () => (revealTime ? (performance.now() - revealTime) / 1000 : 0)

export function reveal() {
  if (ui.screen !== 'card' || ui.card.revealed || busy) return
  ui.card.revealed = true
  vibrate('reveal')
  if (state.ustawienia.autowymowa) speak(byId.get(study.splitKey(study.currentCard(session)).id)?.w)
  refreshActions()
  startPace()
}

// The cross on the card and Escape end study and go back to the home screen. It always works, also before revealing.
export function exitToHome() {
  if (ui.screen !== 'card' || busy) return
  flyOut(null, 'down', () => {
    // After at least one grade the cross shows what the sitting gave (T2), otherwise it just goes home.
    if (session?.graded) {
      showSessionEnd(session.graded >= study.ROUND_SIZE)
      return
    }
    session = null
    showHome()
  })
}

export function gradeCard(grade) {
  if (ui.screen !== 'card' || busy || !session) return
  const key = study.currentCard(session)
  const before = state.karty[key]
  const firstExposure = study.isNew(before)
  // "Already know" makes sense only at the first exposure of a word. Other grades also work on a hidden card:
  // a swipe should finish the word at once, without a tap to reveal.
  if (grade === 4 && !firstExposure) return
  const now = new Date()
  // Answer time from revealing: over 8 s "Know" is saved as a weaker hit. A hint works the same way -
  // instead of blocking the grade, it lowers it quietly. The first exposure and training are left out:
  // there time says nothing about knowledge.
  const time = study.cardTime(answerSeconds())
  const afterTime = study.gradeAfterTime({ grade, seconds: time, isNew: firstExposure, training: session.training })
  const afterHint = hintUsed && !session.training && afterTime.grade === 3
  const finalGrade = afterHint ? 2 : afterTime.grade
  stopPace()
  // In training a grade counts to points, combo, the daily goal and the streak, but does not touch the card or due date.
  let card = null
  if (!session.training) {
    try {
      card = gradedCard(before || newFsrsCard(now.toISOString()), finalGrade, now, key)
    } catch (error) {
      // A card that cannot be graded stays unchanged, so no NaN goes into the save.
      toast(`Could not grade the card: ${errorText(error)}`, 'error')
      dropCurrent()
      return
    }
  }
  // A snapshot to undo with a double tap: everything this grade changes. State objects are immutable,
  // so keeping references is enough.
  const snapshot = takeSnapshot(key, before)
  // The state before the grade, to see which wins it gives (T3).
  const progressBefore = deckProgress()
  const was = {
    known: progressBefore.known,
    season: progressBefore.season,
    goalReached: study.dailyGoal(state.historia, state.ustawienia, now).reached,
  }

  if (card) state.karty[key] = card
  const seconds = study.cardTime((performance.now() - cardStart) / 1000)
  sittingSeconds += seconds
  state.dzis = study.addTime(state.dzis, seconds, now)
  // The daily cap applies only to due cards, so new words and training do not use it up.
  if (!session.training && before?.stan === 'powtorka') {
    state.dzis = { ...state.dzis, powtorki: (state.dzis.powtorki || 0) + 1 }
  }
  // The streak needs one graded card; a missed day is covered by a freeze from the bank.
  const day = study.countDay(state.streak, now)
  state.streak = day.streak
  const previousSession = session
  // A card without an introduction date comes into study right now: this is "what was added" on the session end screen.
  const newWord = !session.training && !before?.wprowadzono ? 1 : 0
  session = study.afterGrade(session, finalGrade, newWord === 1)
  const earned = session.xp - previousSession.xp
  state.expRazem += earned
  state.historia = study.addToHistory(state.historia, { ratings: 1, newCards: newWord, xp: earned, seconds, answerTime: time }, now)
  saveState()
  undo = snapshot

  const done = study.sessionDone(session)
  // Feedback after every grade (T14): the card flies out, a sound, a vibration and a thin flash on the screen edge.
  // No bursts, flying XP or screen shake. A multiplier rise (x2, x3, x4) and every fifth card in a row get their own
  // sound and a stronger edge flash; the multiplier itself is the text in the bar over the card.
  if (session.multiplierUp) {
    sound('multiplier')
    vibrate('combo')
    flash('yes')
  } else if (session.bonus) {
    sound('combo')
    vibrate('combo')
    flash('yes')
  } else {
    const name = { 1: 'dontKnow', 2: 'almost' }[finalGrade] || 'know'
    sound(name, name === 'know' ? comboPitch(session.combo) : 1)
    vibrate({ 1: 'dontKnow', 2: 'almost' }[finalGrade] || 'know')
    flash(finalGrade === 1 ? 'no' : 'yes', false)
  }
  refreshBar()
  refreshHud()
  const wins = winsAfterGrade(was)
  const leech = card && study.needsLeechPanel(card) ? key : null
  flyOut(GRADES[finalGrade], GRADES[finalGrade].direction, () => {
    if (leech) {
      showLeechPanel(leech)
      celebrate(wins)
    } else if (done) finishRound(wins)
    else {
      showCard()
      celebrate(wins)
    }
    offerUndo()
  })
}

// Leeches (A7): after every 6 mistakes the card gets a panel with three choices. The card history stays,
// because FSRS learns from it; only the due date or the presence of the word in study changes.
function showLeechPanel(key) {
  const { id } = study.splitKey(key)
  const word = byId.get(id)
  showScreen('leech', { key, id, text: `${word?.w ?? id} - ${word?.pl ?? ''}` })
}

function afterLeechChoice() {
  saveState()
  refreshBar()
  if (study.sessionDone(session)) finishRound()
  else showCard()
}

export function postponeLeech(key) {
  state.karty[key] = study.postponedCard(state.karty[key], key, new Date())
  session = sessionWithout(session, (k) => k === key)
  afterLeechChoice()
}

export function skipLeech(key) {
  const { id } = study.splitKey(key)
  state.karty[key] = study.afterLeech(state.karty[key])
  state.pominiete = { ...state.pominiete, [id]: study.localDate() }
  session = sessionWithoutWord(session, id)
  afterLeechChoice()
}

export function keepLeech(key) {
  state.karty[key] = study.afterLeech(state.karty[key])
  afterLeechChoice()
}

// "Skip": the word leaves study for good. Its cards stay untouched in memory, so "Restore" in the word list
// puts them back at the same place in the schedule. No grade, XP or daily goal entry - this is not study.
export function skipCurrent() {
  if (ui.screen !== 'card' || busy || !session) return
  const key = study.currentCard(session)
  const { id } = study.splitKey(key)
  const snapshot = { ...takeSnapshot(key, state.karty[key]), skippedId: id }
  const seasonBefore = deckProgress().season
  state.pominiete = { ...state.pominiete, [id]: study.localDate() }
  session = sessionWithoutWord(session, id)
  saveState()
  undo = snapshot
  vibrate('discard')
  sound('discard')
  const done = study.sessionDone(session)
  const wins = [seasonWin(seasonBefore, refreshBar())].filter(Boolean)
  refreshHud()
  // Skipping is not a grade, so the card leaves without a color and without a direction: only a fade.
  flyOut(null, '', () => {
    if (done) finishRound(wins)
    else {
      showCard()
      celebrate(wins)
    }
    offerUndo()
  })
}

// A snapshot to undo: everything a grade changes. State objects are immutable, so keeping references
// is enough. `revealed` comes back with the state, so undo does not reveal a card that was hidden.
// Skipped words are not in the snapshot: a skip from the word list or the leech panel after the grade
// must survive the undo, so a skip keeps only its own word in `skippedId`.
const takeSnapshot = (key, card) => ({
  key,
  card,
  session,
  revealed: ui.card.revealed,
  hintUsed,
  expRazem: state.expRazem,
  streak: state.streak,
  dzis: state.dzis,
  historia: state.historia,
})

function forgetUndo() {
  undo = null
  undoUntil = 0
  clearTimeout(undoTimer)
  touch()
  if (ui.screen === 'card') refreshActions()
}

// Undoing the last grade (a misclick). The snapshot is valid until the next grade, leaving the session or restarting
// the app (the menu keeps the item "Undo last grade").
function offerUndo() {
  clearTimeout(undoTimer)
  undoUntil = undo ? Date.now() + SECONDS_TO_UNDO * 1000 : 0
  if (undo) {
    undoTimer = setTimeout(() => {
      undoUntil = 0
      if (ui.screen === 'card') refreshActions()
    }, SECONDS_TO_UNDO * 1000)
  }
  if (ui.screen === 'card') refreshActions()
}

export function undoGrade() {
  // The same guard as for revealing and grading: during the card fly-out the next step is already planned,
  // so an undo in this window would cut the session and save the state from before the grade as the end.
  if (busy) return
  if (!undo) return
  const s = undo
  const wasSkip = !!s.skippedId
  forgetUndo()
  if (s.card === undefined) delete state.karty[s.key]
  else state.karty[s.key] = s.card
  state.expRazem = s.expRazem
  state.streak = s.streak
  state.dzis = s.dzis
  state.historia = s.historia
  if (wasSkip) {
    const rest = { ...state.pominiete }
    delete rest[s.skippedId]
    state.pominiete = rest
  }
  session = s.session
  saveState()
  closeMenu()
  revealAtOnce = s.revealed
  showCard()
  // showCard resets the hint use, so we bring it back after it: otherwise undo would remove
  // the lowering of "Know" after a hint.
  hintUsed = s.hintUsed
  refreshActions()
  toast(wasSkip ? 'Skip undone.' : 'Last grade undone.')
}

// The card fly-out carries the result: it flies in the swipe direction, with a rotation. It adds the border color
// and a sign in the middle of the card, so with reduced motion the information stays whole (I: color and opacity
// instead of motion, times up to 80 ms).
function flyOut(grade, direction, then) {
  busy = true
  if (ui.actions) ui.actions = []
  stopPace()
  if (ui.screen === 'card') {
    // We do not reset the transform: the fly-out animation must start from where the card is under the finger.
    ui.swipeDirection = ''
    const c = ui.card
    c.entering = false
    c.dragging = false
    c.threshold = false
    c.swipe = ''
    c.flyOut = direction || 'quiet'
    if (grade) c.result = { tone: grade.tone, icon: grade.icon }
  }
  setTimeout(() => {
    busy = false
    then()
  }, reducedMotion() ? FLY_OUT_NO_MOTION_MS : FLY_OUT_MS)
}

export const daySummary = (now = new Date()) => study.daySummary(pickOptions(now))

// The badge on the icon (D2): the only passive hint that works without a server (iOS 16.4+ in a home screen app).
// No support must not throw an error, so an optional call in try/catch.
function refreshAppBadge(n) {
  try {
    if (n > 0) navigator.setAppBadge?.(n)
    else navigator.clearAppBadge?.()
  } catch {
    // a browser without the badge just does not show it
  }
}

// The gesture tutorial (A): once after an update, again from the menu ("Gestures"). A tap anywhere on the overlay
// closes it, so the first swipe of the user reaches the card only after it closes.
export function showTutorial() {
  if (ui.tutorial) return
  closeMenu()
  ui.tutorial = true
}

// The overlay goes away already on touch, so the first swipe closes it too. The click from the same tap
// would then reach the card below and reveal it, so we swallow it for 400 ms.
export function closeTutorialByTap(e) {
  if (!ui.tutorial) return
  e.preventDefault()
  closeTutorial()
  const swallow = (click) => {
    click.stopPropagation()
    click.preventDefault()
  }
  document.addEventListener('click', swallow, { capture: true, once: true })
  setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 400)
}

function closeTutorial() {
  if (!ui.tutorial) return
  ui.tutorial = false
  // After the tutorial the caption "Tap to reveal" comes back for three cards.
  cardsWithTip = 0
  if (!state.ustawienia.samouczekGestow) {
    state.ustawienia = { ...state.ustawienia, samouczekGestow: true }
    saveState()
  }
}

// How many cards wait tomorrow (T4), on the home screen always (look A), as a warning when the number is heavy.
const tomorrowForecast = (now) =>
  study.tomorrowForecast({
    words,
    cards: state.karty,
    settings: state.ustawienia,
    now,
    skipped: state.pominiete,
    disabledDecks: state.ustawienia.wylaczoneTalie,
  })

// The sitting summary (T2, look A "Last sitting"): cards, new words, the time and the best run. XP still counts in the
// save, it is only not shown.
function sessionSummary() {
  return {
    title: session.training ? 'Last training' : 'Last sitting',
    numbers: [
      { value: session.graded || 0, label: plural(session.graded || 0, 'card', 'cards'), key: 'cards' },
      { value: session.newWords || 0, label: 'new', key: 'new' },
      { value: formatTime(sittingSeconds), label: 'time', key: 'time' },
      { value: session.bestCombo || 0, label: 'best run', key: 'combo' },
    ],
    from: sittingStart,
  }
}

// `counts` says if the sitting counts to recovering the streak. A sitting that ended by itself counts, one ended
// with the cross only after a whole round, so a card and the cross twice do not give the old days back.
function showSessionEnd(counts = true) {
  const now = new Date()
  // A session counts to recovering the streak: two sessions within 48 h after a break give back the days before it.
  if (counts) state.streak = study.countSession(state.streak, now).streak
  saveState()
  const summary = sessionSummary()
  vibrate('end')
  showHome(summary)
  if (ui.screen !== 'home') return
  // Session end celebration: 1.0-1.5 s, can be skipped with a tap at any moment.
  ui.celebrating = true
  skipCelebration = () => {
    clearTimeout(celebrationTimer)
    ui.celebrating = false
  }
  celebrationTimer = setTimeout(endCelebration, END_CELEBRATION_MS)
}

// The home screen (look A): cards today of the daily goal, the streak, the season, tomorrow and the Play button, with
// the last sitting after study. It shows after a sitting, after leaving study and when there is nothing to play now.
export function showHome(summary = null) {
  forgetUndo()
  session = null
  if (!words.length) {
    showNoWords()
    return
  }
  const now = new Date()
  refreshCatchUp(now)
  const day = daySummary(now)
  // The badge on the icon is only what waits now, not the new words, which never run out.
  refreshAppBadge(day.due)
  const p = deckProgress()
  showScreen('home', {
    summary,
    progress: p,
    hasCards: day.toDo > 0,
    laterToday: day.laterToday,
    nextAt: day.nextAt,
    catchUp: day.catchUp,
    goal: study.dailyGoal(state.historia, state.ustawienia, now),
    streak: study.currentStreak(state.streak, now),
    tomorrow: tomorrowForecast(now),
    today: dayLabel(now),
  })
  // With nothing to play now the screen says when cards come back. Learning cards can be played
  // LEARN_AHEAD_MINUTES before their time, so the home screen refreshes itself then and "Play" does not stay grey
  // after the time it promised (T1). Coming back to the app refreshes it too (onVisibilityChange).
  clearTimeout(homeTimer)
  if (day.toDo === 0 && day.nextAt) {
    const playableAt = new Date(day.nextAt).getTime() - study.LEARN_AHEAD_MINUTES * 60000
    homeTimer = setTimeout(refreshHome, Math.max(playableAt - now.getTime(), 0) + 1000)
  }
}

function refreshHome() {
  // The numbers count up only once, right after the sitting, not again on every return to the app.
  const summary = ui.data?.summary
  if (ui.screen === 'home' && !ui.celebrating) showHome(summary ? { ...summary, from: null } : null)
}

function showNoWords() {
  session = null
  showScreen('no-words')
}

// Habit anchor (D1): a sentence saved in settings, changed only in the menu.
export function setAnchor(text) {
  state.ustawienia = { ...state.ustawienia, kotwica: text }
  saveState()
  refreshMenu()
  toast(text ? study.anchorSentence(text) : 'No anchor. You can set it in Menu > Settings.')
}

// Own anchor through a prompt: the same tool as for resetting a word's progress, so we do not add
// a separate text field.
export function ownAnchor() {
  const text = prompt('When do you study? Finish the sentence "You study ..."', state.ustawienia.kotwica || '')
  if (text === null) return
  setAnchor(text.trim().slice(0, study.MAX_ANCHOR_CHARS))
}

// Banners: only on the home screen and in the menu, never during a card.

export function backupNeeded() {
  if (!Object.keys(state.karty).length) return false
  if (!state.ostatniaKopia) return true
  return daysSince(state.ostatniaKopia) >= DAYS_TO_BACKUP_REMINDER
}

// Menu

export function changeSetting(field, value) {
  state.ustawienia = { ...state.ustawienia, [field]: value }
  saveState()
  refreshMenu()
}

// Decks (H): the switch "study this deck" and removing a whole deck with its progress. A turned off deck
// leaves study, but its cards stay untouched in the save, so coming back costs nothing.

const disabledDecks = () => state.ustawienia.wylaczoneTalie || []

export function toggleDeck(name, enabled) {
  const others = disabledDecks().filter((n) => n !== name)
  changeSetting('wylaczoneTalie', enabled ? others : [...others, name])
  refreshBar()
  if (ui.screen === 'home') showHome()
  if (!enabled && !study.deckList({ words, cards: state.karty, disabledDecks: disabledDecks() }).some((d) => d.enabled)) {
    toast('You are not studying any deck now.', 'important')
  }
}

export async function removeDeck(name) {
  const preview = study.withoutDeck({ words, cards: state.karty, skipped: state.pominiete }, name)
  const wordCount = count(preview.removedWords, 'word', 'words')
  const cardCount = count(preview.removedCards, 'progress card', 'progress cards')
  // T16: with the sheet connected its rows would bring the words back at the next sync, so they leave the sheet too,
  // also the rows still waiting to be added.
  const rows = sheetConnected() ? words.filter((w) => study.deckOfWord(w) === name && inSheet(w)).map((w) => removeOp(w.id)) : []
  const sheetToo = rows.length ? ` Its words will be removed from the Google Sheet too.` : ''
  const question = `Remove the deck "${name}"? You will lose ${wordCount} and ${cardCount}.${sheetToo}`
  if (!confirm(question)) return
  if (!lockLibrary()) return
  try {
    if (!(await ensureLibrary())) {
      toast('The saved deck did not load, so removing could overwrite it. Close and open the app.', 'error')
      return
    }
    const result = study.withoutDeck({ words, cards: state.karty, skipped: state.pominiete }, name)
    const library = { words: result.words, decks: decks.filter((d) => d.nazwa !== name) }
    try {
      await database.saveLibrary(library)
    } catch (error) {
      toast(`Could not remove the deck: ${errorText(error)}`, 'error')
      return
    }
    setLibrary(library)
    state.karty = result.cards
    state.pominiete = result.skipped
  } finally {
    savingWords = false
  }
  state.ustawienia = { ...state.ustawienia, wylaczoneTalie: disabledDecks().filter((n) => n !== name) }
  saveState()
  queueChanges(rows)
  refreshBar()
  refreshMenu()
  toast(`Deck "${name}" removed.`)
  if (!words.length) {
    closeMenu()
    showNoWords()
  } else if (ui.screen === 'home') {
    showHome()
  }
}

// The built-in deck: 5000 words from A1 to C1, made for this app (deck/ in the repo). It is not in the service worker
// cache, so an app update does not download it again: it comes from the network only on "Reload words" and then
// lives in IndexedDB like any deck.
const BUILT_IN_DECK_URL = `${import.meta.env.BASE_URL}deck.json`

// "Reload words": the built-in deck replaces all decks and progress starts again. Settings and removed words stay,
// and the current state is kept as the emergency copy, like before loading a backup.
export async function reloadWords() {
  const hasProgress = words.length > 0 || Object.keys(state.karty).length > 0
  if (
    hasProgress &&
    !confirm(
      'Load the built-in words again? All decks and all progress (cards, history, streak) will be reset. ' +
        'Settings and removed words stay. The current state is kept as an emergency copy on the phone.',
    )
  )
    return
  let parsed
  try {
    const response = await fetch(BUILT_IN_DECK_URL, { cache: 'no-cache' })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    parsed = parsePasted(await response.text())
  } catch (error) {
    toast(`Could not download the words: ${errorText(error)}. Check the internet connection.`, 'error')
    return
  }
  if (parsed.generalError || !parsed.words.length) {
    toast(`The words file is broken: ${parsed.generalError || 'no words'}.`, 'error')
    return
  }
  try {
    storage.keepBeforeLoad()
  } catch (error) {
    if (!confirm(`Could not make an emergency copy of the current state (${errorText(error)}). Reload anyway?`)) return
  }
  const library = { words: parsed.words, decks: addDeck([], { name: parsed.name, source: parsed.source }) }
  if (!lockLibrary()) return
  try {
    await database.saveLibrary(library)
    libraryLoaded = true
    setLibrary(library)
  } catch (error) {
    toast(`Could not save the words: ${errorText(error)}. Nothing changed.`, 'error')
    return
  } finally {
    savingWords = false
  }
  state = storage.resetProgress(state)
  saveState()
  forgetUndo()
  closeMenu()
  closeAddWords()
  showHome()
  toast(`Loaded ${count(parsed.words.length, 'word', 'words')}. Remove the ones you know in Menu > Words.`, 'important')
}

// T16: the Google Sheet "Fiszki" is the database of the user's own words (sheet.js). The app sends its changes (a
// queue in IndexedDB, so they wait offline) and takes all rows in the same answer. Nothing here touches progress:
// a word that leaves keeps its cards, and they are back when its row is back.

const currentLink = () => {
  const link = parseConnectLink(state.ustawienia.arkuszLink)
  return link && !link.old ? link : null
}
export const sheetConnected = () => !!currentLink()
// The sheet word list mark: a word the sheet has (or will have after the queue goes).
export { inSheet }

async function ensureQueue() {
  if (queueLoaded) return
  sheetQueue = await database.loadQueue()
  queueLoaded = true
  ui.sheetWaiting = sheetQueue.length
}

async function saveQueue() {
  ui.sheetWaiting = sheetQueue.length
  try {
    await database.saveQueue(sheetQueue)
  } catch (error) {
    toast(`Could not keep the changes for the sheet: ${errorText(error)}`, 'error')
  }
}

// A change made on the phone goes to the queue and to the sheet a moment later, so a few quick changes go together.
async function queueChanges(ops) {
  if (!ops.length || !sheetConnected()) return
  await ensureQueue()
  sheetQueue = enqueue(sheetQueue, ops)
  await saveQueue()
  syncSoon()
}

function syncSoon(delay = SHEET_SOON_MS) {
  clearTimeout(sheetTimer)
  sheetTimer = setTimeout(() => syncSheet({ soon: true }), delay)
}

// After a failed send the queue tries again by itself, a bit later each time.
function retryLater() {
  const delay = SHEET_RETRY_MS[Math.min(sheetRetry, SHEET_RETRY_MS.length - 1)]
  sheetRetry += 1
  syncSoon(delay)
}

async function callScript(link, body) {
  let response
  try {
    response = await fetch(scriptUrl(link.script), {
      method: 'POST',
      // text/plain is a "simple" request: no preflight, which the script cannot answer.
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body,
      cache: 'no-store',
      signal: AbortSignal.timeout?.(SHEET_TIMEOUT_MS),
    })
  } catch {
    return { ok: false, error: navigator.onLine ? 'network' : 'offline' }
  }
  if (!response.ok) return { ok: false, error: [401, 403, 404].includes(response.status) ? 'not-ready' : 'network' }
  try {
    return readAnswer(await response.text())
  } catch {
    return { ok: false, error: 'network' }
  }
}

// The link from the sheet menu. A link to the sheet itself is the T13 way, which no longer works.
export async function connectSheet() {
  const link = parseConnectLink(ui.sheetLink)
  if (!link || link.old) {
    ui.sheetError = link?.old
      ? 'This is a link to the sheet itself. In the sheet open the menu Fiszki > Połącz z telefonem and copy the link from there.'
      : 'This is not the link from the sheet. In the sheet open the menu Fiszki > Połącz z telefonem and copy the link from there.'
    return
  }
  // A new link of the same sheet ("Nowy link" in the sheet menu): only the key changes. The marks and the changes
  // waiting for the sheet stay, and nothing is sent again, so rows deleted in the sheet do not come back.
  if (currentLink()?.script === link.script) {
    ui.sheetError = ''
    ui.sheetNewLink = false
    ui.sheetLink = ''
    state.ustawienia = { ...state.ustawienia, arkuszLink: connectLink(link) }
    saveState()
    refreshMenu()
    await syncSheet({ byHand: true })
    return
  }
  if (!lockLibrary()) return
  try {
    if (!(await ensureLibrary())) {
      ui.sheetError = 'The saved deck did not load. Close and open the app.'
      return
    }
    // Another sheet may have other rows, so no word counts as "in the sheet" until this sheet answers. Until then no
    // word can disappear, and the first answer never hides anything.
    if (words.some((w) => w.wArkuszu)) {
      const library = { words: words.map(({ wArkuszu, ...w }) => w), decks }
      try {
        await database.saveLibrary(library)
      } catch (error) {
        ui.sheetError = `Could not save the words on the phone: ${errorText(error)}`
        return
      }
      setLibrary(library)
    }
  } finally {
    savingWords = false
  }
  ui.sheetError = ''
  ui.sheetNewLink = false
  ui.sheetRowErrors = []
  ui.sheetLink = ''
  state.ustawienia = { ...state.ustawienia, arkuszLink: connectLink(link), arkuszAdres: '', arkusz: '', arkuszSynchro: null }
  saveState()
  refreshMenu()
  // Your own words (every deck except the built-in one) go to the sheet once. A word the sheet has stays as it is there.
  await ensureQueue()
  sheetQueue = enqueue(sheetQueue, uploadOps(words, state.pominiete))
  await saveQueue()
  await syncSheet({ byHand: true, first: true })
}

export function disconnectSheet() {
  if (!confirm('Disconnect the Google Sheet? The words stay in the app, and changes stop going to the sheet.')) return
  clearTimeout(sheetTimer)
  state.ustawienia = { ...state.ustawienia, arkuszLink: '', arkuszAdres: '', arkuszSynchro: null }
  sheetQueue = []
  saveQueue()
  ui.sheetError = ''
  ui.sheetNewLink = false
  ui.sheetRowErrors = []
  saveState()
  refreshMenu()
}

// `byHand`: "Sync now" and connecting; they show every error. Other syncs (start, back to the screen, every two
// minutes) stay quiet when the network is gone for a moment, and read at most once per SHEET_SYNC_GAP_MS. `soon`: a
// change on the phone, which goes at once. `first`: the first answer after connecting, which hides nothing.
export async function syncSheet({ byHand = false, first = false, soon = false } = {}) {
  const link = currentLink()
  if (!link) return
  if (sheetSyncing) {
    sheetAgain = true
    return
  }
  await ensureQueue()
  if (!byHand && !first && !soon && Date.now() - lastSheetSync < SHEET_SYNC_GAP_MS) return
  if (!byHand && !navigator.onLine) return
  sheetSyncing = true
  ui.sheetBusy = true
  lastSheetSync = Date.now()
  let locked = false
  let putBack = []
  try {
    // The queue goes in parts. The answer to the last part has the sheet after all of them.
    const opErrors = []
    let answer
    for (let part = 0; part < SHEET_MAX_PARTS; part++) {
      const batch = nextBatch(sheetQueue)
      answer = await callScript(link, syncBody(link, batch))
      if (!answer.ok) break
      const after = afterAnswer(sheetQueue, batch, answer.data.results)
      sheetQueue = after.queue
      opErrors.push(...after.errors)
      for (const { id, link: photoLink } of after.links) await photoSent(id, photoLink)
      if (batch.length) await saveQueue()
      if (!sheetQueue.length) break
    }
    if (!answer.ok || sheetQueue.length) {
      const quiet = !byHand && ['network', 'offline', 'busy'].includes(answer.error)
      if (!answer.ok && !quiet) ui.sheetError = syncErrorText(answer.error, answer.message)
      // "Nowy link" in the sheet: the page shows the field for the new link, without disconnecting.
      if (answer.error === 'bad-key') ui.sheetNewLink = true
      if (sheetQueue.length) retryLater()
      if (!answer.ok) return
    }
    sheetRetry = 0
    ui.sheetNewLink = false
    const r = wordsFromRows(answer.data.rows)
    ui.sheetRowErrors = [...opErrors, ...r.errors.map((e) => `Row ${e.nr}: ${e.error}`)].slice(0, MAX_ERRORS_IN_PREVIEW)
    // The merge is counted on the library of this moment, under the lock, so a save that runs at the same time
    // (adding words, a backup) is never overwritten. A sync that meets the lock runs again a moment later.
    if (savingWords) {
      sheetAgain = true
      return
    }
    savingWords = true
    locked = true
    if (!(await ensureLibrary())) {
      ui.sheetError = 'The saved deck did not load, so the sheet could overwrite it. Close and open the app.'
      return
    }
    const options = { protect: new Set([...waitingIds(sheetQueue), ...r.keep]), hide: !first, skipped: state.pominiete }
    let m = mergeSheet(words, r.words, options)
    if (m.missing.length > MAX_HIDE_WITHOUT_ASKING && !first) {
      const names = m.missing.slice(0, 5).map((w) => w.w).join(', ')
      const sure = confirm(
        `The Google Sheet no longer has ${m.missing.length} of your words (${names}…). Remove them from the app too? ` +
          'Their progress stays and comes back if the rows come back. Cancel puts them back into the sheet.',
      )
      if (!sure) {
        m = mergeSheet(words, r.words, { ...options, hide: false })
        putBack = restoreOps(m.missing)
      }
    }
    if (m.changed) {
      const needsDeck = m.added && !decks.some((d) => d.nazwa === SHEET_DECK)
      const library = { words: m.words, decks: needsDeck ? addDeck(decks, { name: SHEET_DECK, source: 'Google Sheet' }) : decks }
      try {
        await database.saveLibrary(library)
      } catch (error) {
        ui.sheetError = `Could not save the words on the phone: ${errorText(error)}`
        return
      }
      setLibrary(library)
    }
    ui.sheetError = ''
    const address = isSheetAddress(answer.data.sheet) ? answer.data.sheet.trim() : state.ustawienia.arkuszAdres
    state.ustawienia = { ...state.ustawienia, arkuszAdres: address, arkuszSynchro: { czas: new Date().toISOString(), nowe: m.added } }
    saveState()
    refreshBar()
    refreshMenu()
    const news = [m.added && `${count(m.added, 'new word', 'new words')} from Google Sheet`, m.hidden && `${count(m.hidden, 'word', 'words')} removed with the sheet rows`].filter(Boolean)
    if (news.length) toast(news.join('. '))
    else if (byHand) toast(m.updated || m.unlocked ? `Updated ${count(m.updated + m.unlocked, 'word', 'words')} from Google Sheet` : 'The app has every word of the sheet.')
    if (ui.screen === 'no-words' && words.length) showHome()
    else refreshHome()
    afterFirstRender(fetchPhotos)
  } finally {
    if (locked) savingWords = false
    sheetSyncing = false
    ui.sheetBusy = false
    if (putBack.length) queueChanges(putBack)
    else if (sheetAgain) {
      sheetAgain = false
      syncSoon()
    }
  }
}

// The link from the sheet opened as an address (#/connect?...). On the iPhone a tapped link opens Safari, which keeps
// its own data, so only the app from the Home Screen connects; Safari says where to paste the link.
function takeConnectLink() {
  if (!location.hash.startsWith('#/connect')) return
  const pasted = location.href
  history.replaceState(null, '', location.pathname + location.search)
  const link = parseConnectLink(pasted)
  if (!link || link.old) return
  ui.sheetLink = pasted
  if (isStandalone(navigator, window.matchMedia?.bind(window))) {
    connectSheet()
    return
  }
  ui.connectHere = true
}

export async function copyConnectLink() {
  try {
    await navigator.clipboard.writeText(ui.sheetLink)
    toast('Link copied. Open the app from the Home Screen and paste it in Menu > Google Sheet.', 'important')
  } catch (error) {
    toast(`Clipboard not available (${errorText(error)}). Copy the link from the address bar.`, 'error')
  }
}

export function connectHereAnyway() {
  ui.connectHere = false
  connectSheet()
}

export function closeConnectHere() {
  ui.connectHere = false
  ui.sheetLink = ''
}

// T17: photos of cards. A photo lives in IndexedDB (database.js) as a small JPEG, one record per word, so it works
// offline and an app update keeps it. It comes from the image column of the sheet (through the script, which also
// fetches photos from other sites) or from the phone ("Add photo", which sends it to the sheet).

// The ids of words that have a photo on the phone, so a card without a photo does not read the database.
async function loadPhotoSet() {
  photoSet = new Set(await database.photoIds())
}

// A picture as a JPEG data URL, the longer side at most PHOTO_SIZE px: a photo from the camera has a few MB.
async function smallPhoto(blob) {
  const bitmap = await createImageBitmap(blob)
  const scale = Math.min(1, PHOTO_SIZE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close?.()
  return canvas.toDataURL('image/jpeg', PHOTO_QUALITY)
}

async function keepPhoto(id, record) {
  await database.savePhoto(id, record)
  photoSet.add(id)
}

async function dropPhoto(id) {
  await database.removePhoto(id)
  photoSet.delete(id)
}

export async function addPhoto(word, file) {
  let dane
  try {
    dane = await smallPhoto(file)
  } catch (error) {
    toast(`Could not read the photo: ${errorText(error)}`, 'error')
    return
  }
  try {
    await keepPhoto(word.id, { link: '', dane })
  } catch (error) {
    toast(`Could not save the photo on the phone: ${errorText(error)}`, 'error')
    return
  }
  ui.wordHasPhoto = true
  // The photo goes to the sheet with its row. A built-in word the sheet does not have keeps the photo on the phone.
  if (inSheet(word)) {
    const ops = word.wArkuszu ? [] : [addOp(word)]
    queueChanges([...ops, { op: 'photo', id: word.id, type: 'image/jpeg', data: dane.slice(dane.indexOf(',') + 1) }])
  }
  touch()
  toast(`Photo added to "${word.w}".`)
}

export async function removeWordPhoto(word) {
  if (!confirm(`Remove the photo of "${word.w}"? In Google Drive the file stays.`)) return
  // The panel keeps the word from the moment it opened. A photo sent since then has its link only in the library and
  // in the photo record, so the cell is cleared with that link.
  const current = byId.get(word.id) || word
  let record = null
  try {
    record = await database.loadPhoto(word.id)
    await dropPhoto(word.id)
  } catch (error) {
    toast(`Could not remove the photo: ${errorText(error)}`, 'error')
    return
  }
  ui.wordHasPhoto = false
  // A photo still waiting to be sent does not go either.
  await ensureQueue()
  sheetQueue = sheetQueue.filter((o) => !(o.op === 'photo' && o.id === word.id))
  const link = current.zdjecie || record?.link || ''
  if (link && inSheet(current)) queueChanges([{ op: 'image', id: word.id, from: link, to: '' }])
  else saveQueue()
  touch()
  toast(`Photo of "${word.w}" removed.`)
}

// The script saved a photo from the phone: its link is in the sheet now, so the photo is not downloaded again. A photo
// removed while it was being sent leaves the sheet too.
async function photoSent(id, link) {
  const record = await database.loadPhoto(id).catch(() => null)
  if (!record) queueChanges([{ op: 'image', id, from: link, to: '' }])
  else if (!record.link) await keepPhoto(id, { ...record, link }).catch(() => {})
}

function photoError(word, text) {
  const line = `Photo of "${word.w}": ${text}`
  if (!ui.sheetRowErrors.includes(line)) ui.sheetRowErrors = [...ui.sheetRowErrors, line].slice(0, MAX_ERRORS_IN_PREVIEW)
}

function base64Blob(data, type) {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
  return new Blob([bytes], { type })
}

// After a sync: photos named in the sheet and not on the phone come through the script, and photos cleared in the
// sheet leave the phone. A photo still waiting to be sent is never replaced.
async function fetchPhotos() {
  const link = currentLink()
  if (!link || photosBusy) return
  photosBusy = true
  try {
    const waiting = new Set(sheetQueue.filter((o) => o.op === 'photo' || o.op === 'image').map((o) => o.id))
    let fetched = 0
    for (const w of words) {
      if (waiting.has(w.id)) continue
      if (!w.zdjecie) {
        if (!photoSet.has(w.id)) continue
        const record = await database.loadPhoto(w.id)
        if (record?.link) await dropPhoto(w.id).catch(() => {})
        continue
      }
      const record = photoSet.has(w.id) ? await database.loadPhoto(w.id) : null
      if (record?.link === w.zdjecie) continue
      // A link that failed is not asked for again until the app opens again or the link changes, so broken links
      // never take the place of the next photos.
      const failed = photoFailed.get(w.id)
      if (failed?.link === w.zdjecie) {
        photoError(w, failed.text)
        continue
      }
      if (fetched >= MAX_PHOTO_FETCHES) continue
      fetched += 1
      const answer = await callScript(link, photoBody(link, w.id))
      if (!answer.ok) {
        if (['network', 'offline', 'bad-key', 'not-ready'].includes(answer.error)) break
        photoFailed.set(w.id, { link: w.zdjecie, text: PHOTO_ERRORS[answer.error] || answer.error })
        photoError(w, photoFailed.get(w.id).text)
        continue
      }
      try {
        const dane = await smallPhoto(base64Blob(answer.data.data, answer.data.type))
        await keepPhoto(w.id, { link: w.zdjecie, dane })
        photoFailed.delete(w.id)
      } catch (error) {
        photoFailed.set(w.id, { link: w.zdjecie, text: errorText(error) })
        photoError(w, photoFailed.get(w.id).text)
      }
    }
  } finally {
    photosBusy = false
  }
}

// The photo of the card on the screen, a moment after the card: the card never waits for the database.
function showPhoto(key, id) {
  if (!photoSet.has(id)) return
  database.loadPhoto(id).then((p) => {
    if (p && ui.screen === 'card' && session && study.currentCard(session) === key) ui.card.photo = p.dane
  })
}

// The word list: actions on a single word.

export function knownFromList(word) {
  const key = study.cardKey(word.id, 'en')
  if (!study.isNew(state.karty[key])) return
  const now = new Date()
  const seasonBefore = deckProgress().season
  try {
    state.karty[key] = gradedCard(newFsrsCard(now.toISOString()), 4, now, key)
  } catch (error) {
    toast(`Could not grade the card: ${errorText(error)}`, 'error')
    return
  }
  // A grade outside a session: the undo snapshot applies only to a session, so it is no longer valid.
  forgetUndo()
  const earned = study.XP_PER_GRADE[4]
  state.expRazem += earned
  state.streak = study.countDay(state.streak, now).streak
  state.historia = study.addToHistory(state.historia, { ratings: 1, newCards: 1, xp: earned }, now)
  saveState()
  const wins = [seasonWin(seasonBefore, refreshBar())].filter(Boolean)
  refreshMenu()
  toast(`"${word.w}" marked as known.`)
  celebrate(wins)
}

export function resetWord(word) {
  if (!confirm(`Reset the progress of "${word.w}" in both directions?`)) return
  forgetUndo()
  const keys = [study.cardKey(word.id, 'en'), study.cardKey(word.id, 'pl')]
  state.historia = study.removeNew(
    state.historia,
    keys.map((k) => state.karty[k]?.wprowadzono),
  )
  for (const k of keys) delete state.karty[k]
  saveState()
  refreshBar()
  refreshMenu()
  toast(`Progress of "${word.w}" reset.`)
}

export function reportError(word) {
  if (state.zgloszenia.some((r) => r.id === word.id)) {
    toast(`"${word.w}" is already reported.`)
    return
  }
  state.zgloszenia = [...state.zgloszenia, { id: word.id, w: word.w, pl: word.pl, kiedy: new Date().toISOString() }]
  saveState()
  refreshMenu()
  toast(`Reported "${word.w}".`)
}

// "Remove" from the word list: the word leaves study, its cards stay untouched. T16: its row leaves the Google Sheet
// too. The word stays in "Removed" without its row, so "Restore" can bring both back.
export function skipFromList(word) {
  if (study.isSkipped(state.pominiete, word.id)) return
  const first = !Object.keys(state.pominiete).length
  const seasonBefore = deckProgress().season
  state.pominiete = { ...state.pominiete, [word.id]: study.localDate() }
  saveState()
  if (inSheet(word)) queueChanges([removeOp(word.id)])
  const wins = [seasonWin(seasonBefore, refreshBar())].filter(Boolean)
  refreshMenu()
  toast(first ? SKIP_TIP : `"${word.w}" removed.`, first ? 'important' : '')
  celebrate(wins)
}

// A skipped word comes back to study exactly where it was: the cards were not touched, so it is enough to take it off the list.
export function restoreWord(word) {
  if (!study.isSkipped(state.pominiete, word.id)) return
  const rest = { ...state.pominiete }
  delete rest[word.id]
  state.pominiete = rest
  saveState()
  // T16: a word of the sheet goes back to it (an own word, or a built-in word asked for in the sheet). A row that is
  // still there stays as it is.
  const current = byId.get(word.id) || word
  if (inSheet(current)) queueChanges([addOp(current)])
  refreshBar()
  refreshMenu()
  toast(`"${word.w}" is back in study.`)
}

export async function copyReports() {
  const text = JSON.stringify(state.zgloszenia, null, 2)
  try {
    await navigator.clipboard.writeText(text)
    toast('List copied to the clipboard.')
  } catch (error) {
    // The clipboard is sometimes not available without HTTPS or without permission: then a text to copy by hand.
    ui.reportsText = text
    toast(`Clipboard not available (${errorText(error)}). Copy the selected text.`, 'important')
  }
}

export function clearReports() {
  if (!confirm(`Remove ${count(state.zgloszenia.length, 'report', 'reports')}?`)) return
  state.zgloszenia = []
  saveState()
  refreshMenu()
}

export function showGuide() {
  closeMenu()
  ui.guide = true
}

export function closeGuide() {
  ui.guide = false
}

export function openMenu() {
  ui.reportsText = ''
  ui.menuPage = ''
  ui.wordActions = null
  ui.menu = true
  touch()
  checkOffline()
}

export function closeMenu() {
  ui.menu = false
  ui.menuPage = ''
  ui.wordActions = null
}

// T18: the menu is one short page, and every part has its own page under it ("‹ Menu" goes back).
export function openMenuPage(page) {
  ui.reportsText = ''
  ui.wordActions = null
  ui.newWordError = ''
  ui.menuPage = page
  touch()
  if (page === 'offline') checkOffline()
}

export function backToMenu() {
  ui.wordActions = null
  ui.menuPage = ''
  touch()
}

// The actions of one word in the word list, in a panel at the bottom instead of four buttons on every row.
export function showWordActions(word) {
  ui.wordActions = word
  ui.wordHasPhoto = photoSet.has(word.id)
}

export function closeWordActions() {
  ui.wordActions = null
}

// "Add word": one word from three fields. A word you have already gets no copy. A built-in word gets the mark of
// a word you asked for, so it comes into study at once (like a sheet row, T13). The word goes to the Google Sheet too.
export async function addOneWord() {
  const deck = sheetConnected() ? SHEET_DECK : MY_WORDS_DECK
  const { word, error } = normalizeWord({ w: ui.newWordEn, pl: ui.newWordPl, zdanie: ui.newWordSentence }, deck)
  if (error) {
    ui.newWordError = !ui.newWordEn.trim() ? 'Write the English word.' : !ui.newWordPl.trim() ? 'Write the Polish translation.' : `This word cannot be saved: ${error}.`
    return
  }
  if (!lockLibrary()) return
  let added = false
  try {
    if (!(await ensureLibrary())) {
      ui.newWordError = 'The saved deck did not load, so adding could overwrite it. Close and open the app.'
      return
    }
    const old = byId.get(word.id)
    if (old && (study.deckOfWord(old) !== study.BUILT_IN_DECK || old.zArkusza)) {
      ui.newWordError = `"${old.w}" is already in your words (${study.deckOfWord(old)}).`
      return
    }
    const next = old ? words.map((w) => (w.id === old.id ? { ...w, zArkusza: true } : w)) : [...words, word]
    const library = { words: next, decks: old || decks.some((d) => d.nazwa === deck) ? decks : addDeck(decks, { name: deck, source: '' }) }
    try {
      await database.saveLibrary(library)
    } catch (error) {
      ui.newWordError = `Could not save the word on the phone: ${errorText(error)}`
      return
    }
    setLibrary(library)
    added = true
  } finally {
    savingWords = false
  }
  if (!added) return
  queueChanges([addOp(word)])
  ui.newWordEn = ''
  ui.newWordPl = ''
  ui.newWordSentence = ''
  ui.newWordError = ''
  saveState()
  refreshBar()
  refreshMenu()
  toast(`Added "${word.w}".`)
  if (ui.screen === 'no-words') showHome()
}

// Offline and updates

function askWorker(worker, message) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel()
    const timeout = setTimeout(() => reject(new Error('the service worker does not answer')), 4000)
    channel.port1.onmessage = (e) => {
      clearTimeout(timeout)
      resolve(e.data)
    }
    worker.postMessage(message, [channel.port2])
  })
}

async function checkOffline() {
  const controller = navigator.serviceWorker?.controller
  if (controller) {
    try {
      ui.offline = await askWorker(controller, 'status')
    } catch (error) {
      ui.offline = { error: errorText(error) }
    }
  } else {
    ui.offline = null
  }
  refreshBadge()
  touch()
}

function markNewVersion() {
  ui.newVersion = true
  refreshMenu()
}

export function applyUpdate() {
  const waiting = registration?.waiting
  if (!waiting) {
    location.reload()
    return
  }
  waitingForUpdate = true
  waiting.postMessage('update')
  // If controllerchange does not come, a reload loads the new version anyway or shows the banner again.
  setTimeout(() => location.reload(), 4000)
}

export async function checkForUpdate() {
  if (!registration) {
    toast('The service worker is not registered.', 'error')
    return
  }
  try {
    await registration.update()
    toast(registration.installing || registration.waiting ? 'Downloading the new version…' : 'You have the latest version.')
  } catch (error) {
    toast(`Could not check (no internet?): ${errorText(error)}`, 'error')
  }
}

// The service worker always lives at the app base address (/magic-mini-fiszki/sw.js), as in the version without
// a framework, so a phone with the installed app updates the same registration instead of making a new one.
export function registerWorker() {
  if (!('serviceWorker' in navigator)) {
    refreshBadge()
    return
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (waitingForUpdate) location.reload()
    else checkOffline()
  })
  navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}sw.js`)
    .then((reg) => {
      registration = reg
      if (reg.waiting && navigator.serviceWorker.controller) markNewVersion()
      reg.addEventListener('updatefound', () => {
        const incoming = reg.installing
        incoming?.addEventListener('statechange', () => {
          if (incoming.state === 'installed' && navigator.serviceWorker.controller) markNewVersion()
          else if (incoming.state === 'activated') checkOffline()
        })
      })
      return checkOffline()
    })
    .catch((error) => {
      ui.offline = { error: errorText(error) }
      refreshBadge()
      touch()
      setMessage('worker', `Offline mode not available: ${errorText(error)}`)
    })
}

// Backup

// No await before saveBackup: iOS shows the share sheet only right after a tap.
export async function makeBackup() {
  if (!libraryLoaded) {
    toast('The word deck did not load, so the backup would be incomplete. Close and open the app.', 'error')
    return
  }
  try {
    const result = await storage.saveBackup(state, { words, decks })
    if (result === 'cancelled') return
    state.ostatniaKopia = new Date().toISOString()
    saveState()
    // The share sheet does not say if the file was really saved, so we ask to check.
    toast(result === 'shared' ? 'Check in Files that the backup was saved.' : 'Backup file downloaded. Check that it is in your downloads.', 'important')
  } catch (error) {
    toast(`Could not save the backup: ${errorText(error)}`, 'error')
  }
  refreshMenu()
}

export async function loadBackup(file) {
  let data
  try {
    data = JSON.parse(await file.text())
  } catch {
    toast('This file is not a valid JSON file.', 'error')
    return
  }
  const result = storage.validateBackup(data)
  if (!result.ok) {
    toast(`Backup not loaded: ${result.error}`, 'error')
    return
  }
  if (!(await ensureLibrary())) return
  const describeState = (s, wordCount) => `${count(wordCount, 'word', 'words')}, ${Object.keys(s.karty).length} cards, ${s.expRazem} points`
  const broken = result.skipped ? `\n\n${skippedCardsText(result.skipped)} from the backup.` : ''
  const question =
    `Load the backup (${describeState(result.state, result.library.words.length)}) into the current state (${describeState(state, words.length)})?\n\n` +
    'Progress from the backup will be joined with the current one; newer reviews stay. Words not in the backup stay in the deck, ' +
    `and the current state is also kept as an emergency copy on the phone.${broken}`
  if (!confirm(question)) return
  try {
    storage.keepBeforeLoad()
  } catch (error) {
    if (!confirm(`Could not make an emergency copy of the current state (${errorText(error)}). Load the backup anyway?`)) return
  }
  // The deck from the backup in its order, words not in the backup stay at the end. First the deck, then progress:
  // if saving the deck fails, nothing changes.
  if (!lockLibrary()) return
  try {
    const ids = new Set(result.library.words.map((w) => w.id))
    const names = new Set(result.library.decks.map((d) => d.nazwa))
    const library = {
      words: [...result.library.words, ...words.filter((w) => !ids.has(w.id))],
      decks: [...result.library.decks, ...decks.filter((d) => !names.has(d.nazwa))],
    }
    try {
      await database.saveLibrary(library)
    } catch (error) {
      toast(`Could not save the deck: ${errorText(error)}. The backup was not loaded.`, 'error')
      return
    }
    setLibrary(library)
  } finally {
    savingWords = false
  }
  state = storage.mergeStates(state, result.state)
  saveState()
  closeMenu()
  closeAddWords()
  session = null
  showHome()
  if (result.skipped) toast(`Backup joined with the current progress. ${skippedCardsText(result.skipped)}.`, 'error')
  else toast('Backup joined with the current progress.')
}

// Adding words

export function showAddWords() {
  closeMenu()
  importSource = null
  importResult = null
  deckNameByHand = false
  clearTimeout(previewTimer)
  ui.pasted = ''
  ui.deckName = ''
  ui.fileInfo = ''
  ui.preview = null
  ui.addDisabled = true
  ui.addLabel = 'Add'
  ui.addError = ''
  ui.addWordsNr += 1
  ui.addWords = true
}

export function closeAddWords() {
  clearTimeout(previewTimer)
  ui.addWords = false
  importSource = null
  importResult = null
  deckNameByHand = false
}

// Pasted text: the preview comes 350 ms after typing stops.
export function pastedChanged() {
  importSource = null
  ui.fileInfo = ''
  clearTimeout(previewTimer)
  previewTimer = setTimeout(previewImport, 350)
}

export function deckNameChanged() {
  deckNameByHand = true
}

// The name from the field, and when it is empty, the one found in the file or the paste.
export const importDeckName = () => ui.deckName.trim().slice(0, study.MAX_DECK_NAME_CHARS) || ui.preview?.name || ''

// A preview before saving: how many new, how many updated, which lines have errors.
function previewImport() {
  if (!ui.addWords) return
  const text = importSource ? importSource.text : ui.pasted
  importResult = null
  ui.addDisabled = true
  ui.addError = ''
  if (!text.trim()) {
    ui.preview = null
    return
  }
  const r = parsePasted(text)
  if (r.generalError) {
    ui.preview = { error: r.generalError }
    return
  }
  importResult = r
  if (!deckNameByHand) ui.deckName = r.name
  const name = ui.deckName.trim().slice(0, study.MAX_DECK_NAME_CHARS) || r.name || ''
  const m = merge(words, wordsForDeck(r, name))
  const numbers = [`${m.added} new`, `${m.updated} updated`, count(r.errors.length, 'error', 'errors')]
  ui.preview = {
    name: r.name,
    summary: numbers.join(', '),
    rest: m.unchanged ? ` · unchanged: ${m.unchanged}` : '',
    errors: r.errors.slice(0, MAX_ERRORS_IN_PREVIEW).map((e) => `${capitalize(r.unit)} ${e.nr}: ${e.error}`),
    more: Math.max(0, r.errors.length - MAX_ERRORS_IN_PREVIEW),
    nothingToAdd: !m.added && !m.updated,
  }
  ui.addDisabled = !(m.added || m.updated)
}

export async function loadWordsFile(file) {
  if (!ui.addWords) showAddWords()
  ui.fileInfo = `${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)`
  ui.preview = { loading: true }
  ui.addError = ''
  ui.addDisabled = true
  try {
    const text = await file.text()
    // One frame to draw the message, before a big file takes the thread for parsing.
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))
    if (!ui.addWords) return
    importSource = { text, name: file.name }
    ui.pasted = ''
    previewImport()
  } catch (error) {
    ui.preview = { error: `Could not read the file: ${errorText(error)}` }
  }
}

export async function addWords() {
  if (!importResult || !lockLibrary()) return
  const r = importResult
  const showError = (text) => {
    ui.addDisabled = false
    ui.addLabel = 'Add'
    ui.addError = text
  }
  ui.addDisabled = true
  ui.addLabel = 'Saving…'
  try {
    if (!(await ensureLibrary())) {
      showError('The saved deck did not load, so adding could overwrite it. Close and open the app.')
      return
    }
    // Merging is counted again on the current deck, in case it changed since the preview.
    const name = importDeckName()
    const m = merge(words, wordsForDeck(r, name))
    const library = { words: m.words, decks: addDeck(decks, { name, source: r.source }) }
    try {
      await database.saveLibrary(library)
    } catch (error) {
      showError(`Could not save the words on the phone: ${errorText(error)}`)
      return
    }
    const before = byId
    setLibrary(library)
    // T16: new and changed words go to the Google Sheet too.
    queueChanges(changeOps(before, m.words))
    closeAddWords()
    toast(`Added: ${m.added} new, ${m.updated} updated.`)
    if (ui.screen === 'no-words' || ui.screen === 'home') showHome()
  } finally {
    savingWords = false
  }
}

// Global events

// The round win does not stop touches (T3): the first swipe of the next round reaches the card, and the first touch
// anywhere closes the win. Bigger wins (daily goal, season, milestone) stop touches and close with a tap (Win.svelte).
export function onPointerDown() {
  if (ui.win?.kind === 'round') skipWin()
}

// Keyboard shortcuts copy the four swipes: arrows in four directions, space reveals, `z` is "Already know".
export function onKey(e) {
  if (e.target.closest?.('textarea, input')) return
  // A bigger win over the screen takes the first key, so a key meant for it does not grade the card under it.
  // The round win only closes, and the key works like the touch that goes through it.
  if (ui.win) {
    const round = ui.win.kind === 'round'
    skipWin()
    if (!round) {
      e.preventDefault()
      return
    }
  }
  if (e.key === 'Escape') {
    const somethingOpen = ui.tutorial || ui.menu || ui.guide || ui.addWords
    endCelebrations()
    closeTutorial()
    closeMenu()
    closeGuide()
    if (ui.addWords) closeAddWords()
    // When nothing was open, Escape on the study screen ends study - the same as the cross on the card.
    if (!somethingOpen && ui.screen === 'card') exitToHome()
    return
  }
  if (ui.tutorial) {
    closeTutorial()
    return
  }
  if (ui.menu || ui.guide || ui.addWords || ui.screen !== 'card') return
  if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault()
    reveal()
  } else if (e.key === 'ArrowRight') gradeCard(3)
  else if (e.key === 'ArrowLeft') gradeCard(1)
  else if (e.key === 'ArrowUp') gradeCard(2)
  // The down arrow does the same as a swipe down (trash), and Escape ends study - like the cross on the card.
  else if (e.key === 'ArrowDown') skipCurrent()
  else if (e.key === 'z' || e.key === 'Z') gradeCard(4)
}

export function onVisibilityChange() {
  if (document.visibilityState !== 'visible') {
    // The badge on the icon is set when leaving the app: the number of cards waiting for today.
    if (words.length) refreshAppBadge(daySummary().due)
    return
  }
  // A home screen app can hang in the background for days: a new day means a new day copy and a new session.
  storage.dailyCopy()
  refreshBar()
  refreshHome()
  registration?.update().catch(() => {})
  checkOffline()
  syncSheet()
}

export function onOnline() {
  syncSheet()
}

// A one-time migration: cards graded in bulk ("Already know" after 8 days) would come back on one day in a big wave,
// so at the first start after the update their due dates get a stronger spread.
function spreadOldDueDates() {
  if (state.rozproszono === 1) return
  const { cards, moved } = study.spreadDueDates(state.karty)
  state.karty = cards
  state.rozproszono = 1
  saveState()
  if (moved) toast('Due dates spread over a few days, so they do not come back at once.', 'important')
}

async function run() {
  const { state: loaded, warning, skipped } = storage.load()
  state = loaded
  setMessage('load', warning)
  if (skipped) toast(`${skippedCardsText(skipped)}.`, 'error')
  storage.dailyCopy()
  spreadOldDueDates()
  storage.askForPersistence().then((result) => {
    ui.persistent = result
  })
  refreshBar()
  refreshBadge()
  // The deck loads before the first card is drawn.
  await ensureLibrary()
  // The collision index too, because the first session is built right after the start and without it would let in
  // new words that collide with freshly introduced ones. After the first count it lives in IndexedDB.
  await prepareCollisions().catch(() => {})
  document.documentElement.dataset.ready = '1'
  // T16: the sheet syncs in the background, so the first card does not wait for the network.
  await loadPhotoSet().catch(() => {})
  takeConnectLink()
  afterFirstRender(() => syncSheet())
  setInterval(() => {
    if (document.visibilityState === 'visible') syncSheet()
  }, SHEET_EVERY_MS)
  // The app opens at once on a card (E). The home screen shows only when there is nothing to review.
  if (words.length) {
    startSession()
    return
  }
  showNoWords()
  if (libraryLoaded) showAddWords()
}

export function start() {
  run().catch((error) => {
    document.documentElement.dataset.ready = '1'
    showScreen('start-error', { text: errorText(error) })
  })
}
