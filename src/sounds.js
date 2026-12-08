// Short sounds made with Web Audio, without files: grades, combo, wins (T3). The app stays one small bundle and works
// offline. iOS lets audio start only from a user gesture, so the context is made and resumed inside the first tap or
// swipe that plays a sound. Any error is quiet: a missing sound must never stop study.

let context = null

function audio() {
  const AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext
  if (!AudioContext) return null
  if (!context) context = new AudioContext()
  if (context.state === 'suspended') context.resume().catch(() => {})
  return context
}

// One tone: frequency in Hz, start and length in seconds, a quick attack and an exponential fade, so nothing clicks.
function tone(ctx, { freq, start = 0, length = 0.12, type = 'sine', volume = 0.16, slideTo = 0 }) {
  const t = ctx.currentTime + start
  const oscillator = ctx.createOscillator()
  const gain = ctx.createGain()
  oscillator.type = type
  oscillator.frequency.setValueAtTime(freq, t)
  if (slideTo) oscillator.frequency.exponentialRampToValueAtTime(slideTo, t + length)
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length)
  oscillator.connect(gain).connect(ctx.destination)
  oscillator.start(t)
  oscillator.stop(t + length + 0.03)
}

// Notes in Hz: C5 523, E5 659, G5 784, A5 880, B5 988, C6 1047, E6 1319, G6 1568.
const notes = (list, step = 0.08, extra = {}) => list.map((freq, i) => ({ freq, start: i * step, length: 0.16, ...extra }))

const SOUNDS = {
  know: [
    { freq: 784, length: 0.08 },
    { freq: 1175, start: 0.05, length: 0.13 },
  ],
  almost: [{ freq: 587, length: 0.14, type: 'triangle' }],
  dontKnow: [{ freq: 262, length: 0.2, type: 'triangle', slideTo: 175, volume: 0.13 }],
  discard: [{ freq: 330, length: 0.12, slideTo: 196, volume: 0.09 }],
  combo: notes([880, 1109, 1319], 0.06, { length: 0.1 }),
  multiplier: notes([523, 659, 784, 1047, 1319], 0.055, { type: 'square', volume: 0.06, length: 0.12 }),
  round: notes([523, 659, 784, 1047], 0.09),
  goal: notes([659, 784, 988, 1319], 0.1, { type: 'triangle', volume: 0.2 }),
  level: [...notes([523, 659, 784, 1047], 0.09, { type: 'square', volume: 0.07 }), { freq: 1568, start: 0.38, length: 0.42, volume: 0.12 }],
  milestone: [...notes([392, 523, 659, 784, 1047, 1319], 0.09, { type: 'triangle', volume: 0.2 }), { freq: 1568, start: 0.56, length: 0.6, volume: 0.14 }],
}

export const SOUND_NAMES = Object.keys(SOUNDS)

// T8: "Know" goes one semitone up with every card of the combo, up to one octave, and drops back after a mistake
// (the combo is 0 again). A pure function, so a test can check the steps.
export const COMBO_PITCH_STEPS = 12
export const comboPitch = (combo) => 2 ** (Math.min(Math.max(0, Math.floor(Number(combo) || 0)), COMBO_PITCH_STEPS) / 12)

export function playSound(name, pitch = 1) {
  const list = SOUNDS[name]
  if (!list) return
  try {
    const ctx = audio()
    if (!ctx) return
    for (const t of list) tone(ctx, pitch === 1 ? t : { ...t, freq: t.freq * pitch, slideTo: t.slideTo ? t.slideTo * pitch : 0 })
  } catch {
    // no audio on this device: study goes on in silence
  }
}
