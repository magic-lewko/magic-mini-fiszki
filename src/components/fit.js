// Makes the text of a card fit its card (for {@attach}). Words from the sheet can have a long word or a whole
// explanation as the translation, and the card does not scroll, because a finger on it is a grade swipe. So the text gets
// smaller: `--fit` on the content multiplies the font sizes in styles.css, which also keep the smallest readable sizes.
// A card with a smaller text also gets `data-tight`: the empty space at the bottom goes to the text.
// When even the smallest text does not fit, the card gets `data-scrolls` and scrolls vertically.

const MIN_FIT = 0.4
const STEPS = 6

// The largest value from MIN_FIT to 1 that fits, by halving the range.
const largestFit = (fits) => {
  if (fits(1)) return 1
  let low = MIN_FIT
  let high = 1
  for (let i = 0; i < STEPS; i++) {
    const middle = (low + high) / 2
    if (fits(middle)) low = middle
    else high = middle
  }
  return low
}

export const fitText = (content) => {
  const card = content.parentElement

  const setFit = (value) => content.style.setProperty('--fit', String(value))
  const fitsHeight = () => {
    const { paddingTop, paddingBottom } = getComputedStyle(card)
    return content.offsetHeight <= card.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)
  }
  // Words do not break in the middle, so a word that is too long sticks out.
  const fitsWidth = () => content.scrollWidth <= content.clientWidth

  const run = () => {
    content.toggleAttribute('data-breaks', false)
    card.toggleAttribute('data-tight', true)
    setFit(MIN_FIT)
    // A text without spaces (a link) can be too wide at any size: then it breaks and does not make the rest tiny.
    content.toggleAttribute('data-breaks', !fitsWidth())
    const fits = (value) => {
      setFit(value)
      return fitsHeight() && fitsWidth()
    }
    const possible = fits(MIN_FIT)
    if (possible) {
      card.toggleAttribute('data-tight', false)
      if (!fits(1)) {
        card.toggleAttribute('data-tight', true)
        setFit(largestFit(fits))
      }
    }
    card.toggleAttribute('data-scrolls', !possible)
  }

  // The observer also calls once at the start, before the first paint. It watches the border box, because `data-tight`
  // changes the padding, and a change of the watched size in its own callback is an error. A photo comes later and
  // takes its place then; `load` does not bubble, so we catch it on the way down.
  const observer = new ResizeObserver(run)
  observer.observe(card, { box: 'border-box' })
  content.addEventListener('load', run, true)
  return () => {
    observer.disconnect()
    content.removeEventListener('load', run, true)
  }
}
