<script>
  // The Words page (T18): search in English and Polish (case and Polish letters do not matter), the views "In study"
  // and "Removed", and one line per word in pages of LIST_PAGE rows. A tap on a word opens its actions in a panel at
  // the bottom, instead of four buttons on every row. "Remove" is the same as the trash in study: the word leaves
  // study for good, also after loading a new version of the deck (T16: and its row leaves the Google Sheet).
  // Reported errors stand at the bottom of the page, next to the words they are about.
  import * as study from '../study.js'
  import { SHEET_DECK } from '../sheet.js'
  import { ui } from '../ui.svelte.js'
  import {
    clearReports,
    closeWordActions,
    copyReports,
    inSheet,
    knownFromList,
    model,
    removeWordPhoto,
    reportError,
    resetWord,
    restoreWord,
    sheetConnected,
    showWordActions,
    skipFromList,
  } from '../app.svelte.js'

  let removedView = $state(false)
  let limit = $state(study.LIST_PAGE)
  const found = $derived(study.searchWords(model.index, ui.search, limit, { skipped: model.state.pominiete, removed: removedView }))
  const counts = $derived.by(() => {
    const removed = model.index.filter((item) => study.isSkipped(model.state.pominiete, item.word.id)).length
    return { inStudy: model.index.length - removed, removed }
  })
  // The "sheet" mark: with the sheet connected, every word the sheet has or gets; without it, words that came from it.
  const sheetMark = $derived.by(() => {
    void model.state
    const connected = sheetConnected()
    return (word) => (connected ? inSheet(word) : word.wArkuszu === true || study.deckOfWord(word) === SHEET_DECK)
  })
  const word = $derived(ui.wordActions)
  const actions = $derived.by(() => {
    if (!word) return null
    const en = model.state.karty[study.cardKey(word.id, 'en')]
    const status = removedView ? 'removed' : study.cardStatus(en, new Date())
    return {
      isNew: study.isNew(en),
      status: word.poziom ? `${word.poziom} · ${status}` : status,
      removeText: sheetConnected() && inSheet(word) ? 'Remove (also from the sheet)' : 'Remove',
    }
  })
  const reports = $derived(model.state.zgloszenia)

  // A new search or view starts from the first page.
  $effect(() => {
    ui.search
    removedView
    limit = study.LIST_PAGE
  })

  function showMore() {
    limit += study.LIST_PAGE
  }

  // Scrolling near the end of the list loads the next page by itself, the button stays as the visible way.
  function loadNearEnd(element) {
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) showMore()
    }, { rootMargin: '400px' })
    observer.observe(element)
    return () => observer.disconnect()
  }

  // An action that is done with the word closes its panel. Reset and photos ask first or change the panel, so it stays.
  function andClose(action) {
    const w = word
    closeWordActions()
    action(w)
  }

  // Reports text to copy by hand: selected at once when the clipboard is not available.
  function select(field) {
    field.focus()
    field.select()
  }
</script>

<input
  class="search-field"
  id="search"
  type="search"
  bind:value={ui.search}
  spellcheck="false"
  autocapitalize="off"
  autocomplete="off"
  autocorrect="off"
  aria-label="Search word"
  placeholder="Search in English or Polish"
/>
<div class="seg" role="group" aria-label="Word list view">
  <button id="words-in-study" type="button" aria-pressed={String(!removedView)} onclick={() => (removedView = false)}>In study {counts.inStudy}</button>
  <button id="words-removed" type="button" aria-pressed={String(removedView)} onclick={() => (removedView = true)}>Removed {counts.removed}</button>
</div>
<div class="word-list" id="word-list">
  {#each found.words as w (w.id)}
    <button class="word-row" type="button" data-word={w.id} onclick={() => showWordActions(w)}>
      <b>{w.w}</b><span class="word-pl">{w.pl}</span>{#if sheetMark(w)}<span class="word-src">sheet</span>{/if}
    </button>
  {/each}
</div>
<p class="muted small list-count" id="word-count">{found.total ? `showing ${found.words.length} of ${found.total}` : 'nothing found'}</p>
{#if found.words.length < found.total}
  <button class="button list-more" id="words-more" type="button" {@attach loadNearEnd} onclick={showMore}>Show more ({found.total - found.words.length} left)</button>
{/if}

{#if reports.length}
  <div class="reports" id="reports-section">
    <div class="cap">Reported errors</div>
    {#each reports as r}<p class="small">{`${r.w} - ${r.pl}`}</p>{/each}
    <div class="button-row">
      <button class="button small" type="button" onclick={copyReports}>Copy list</button>
      <button class="button small" type="button" onclick={clearReports}>Clear</button>
    </div>
    <div id="reports-text">{#if ui.reportsText}<textarea class="field" rows="6" readonly aria-label="Reported errors" value={ui.reportsText} use:select></textarea>{/if}</div>
  </div>
{/if}

{#if word && actions}
  <button class="actions-backdrop" type="button" aria-label="Close word actions" onclick={closeWordActions}></button>
  <div class="actions-panel" id="word-actions" role="dialog" aria-label="Actions for {word.w}">
    <div class="actions-word"><b>{word.w}</b><span>{word.pl}</span></div>
    <p class="actions-status">{actions.status}</p>
    {#if removedView}
      <button class="button" id="restore-word" type="button" onclick={() => andClose(restoreWord)}>Restore</button>
      <button class="button" type="button" onclick={() => andClose(reportError)}>Report error</button>
    {:else}
      {#if actions.isNew}<button class="button" type="button" onclick={() => andClose(knownFromList)}>Already know</button>{/if}
      <button class="button" type="button" onclick={() => resetWord(word)}>Reset progress</button>
      {#if ui.wordHasPhoto}
        <button class="button" type="button" onclick={() => removeWordPhoto(word)}>Remove photo</button>
      {:else}
        <label class="button" for="photo-file">Add photo</label>
      {/if}
      <button class="button" type="button" onclick={() => andClose(reportError)}>Report error</button>
      <button class="button danger" id="remove-word" type="button" onclick={() => andClose(skipFromList)}>{actions.removeText}</button>
    {/if}
  </div>
{/if}
