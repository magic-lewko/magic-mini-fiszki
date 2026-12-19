// T14 AC6: the contrast of the look A colors by WCAG 2.1, read from the tokens in src/styles.css, so a changed color
// cannot quietly fall under the limit. Text needs 4.5:1. Run: node --test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('./src/styles.css', import.meta.url), 'utf8')
const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')))
const token = (name) => {
  const m = root.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))
  assert.ok(m, `token --${name} is a 6 digit hex color`)
  return m[1]
}

const channel = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

test('the contrast formula matches known pairs', () => {
  assert.equal(contrast('#000000', '#ffffff').toFixed(1), '21.0')
  assert.equal(contrast('#777777', '#ffffff').toFixed(2), '4.48')
})

test('T14 AC6: text and grade colors have at least 4.5:1 on the background and on the card', () => {
  const backgrounds = ['bg', 'surface', 'surface-2']
  const texts = ['text', 'text-2', 'muted', 'know', 'almost', 'dont-know']
  const report = []
  for (const back of backgrounds) {
    for (const front of texts) {
      const ratio = contrast(token(front), token(back))
      report.push(`${front} on ${back}: ${ratio.toFixed(2)}`)
      assert.ok(ratio >= 4.5, `${front} on ${back} is ${ratio.toFixed(2)}:1`)
    }
  }
  const play = contrast(token('on-accent'), token('play'))
  report.push(`on-accent on play: ${play.toFixed(2)}`)
  assert.ok(play >= 4.5, `Play text is ${play.toFixed(2)}:1`)
  console.log(report.join('\n'))
})
