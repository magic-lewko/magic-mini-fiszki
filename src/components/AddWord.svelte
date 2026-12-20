<script>
  // The "Add word" page (T18): one word from three fields, and "Add" at the bottom. A list or a file goes through
  // "Paste a list" (AddWords.svelte). With the Google Sheet connected the word goes to the sheet too.
  // Return in English goes to Polish; in the other fields it adds the word.
  import { ui } from '../ui.svelte.js'
  import { listen } from './listen.js'
  import { addOneWord, model, sheetConnected, showAddWords } from '../app.svelte.js'

  const connected = $derived((void model.state, sheetConnected()))
  let polish

  function onEnter(next) {
    return (e) => {
      if (e.key !== 'Enter' || e.isComposing) return
      e.preventDefault()
      if (next) next.focus()
      else addOneWord()
    }
  }
</script>

<div class="add-word" id="add-word-section">
  <label class="field-name" for="new-word-en">English</label>
  <input
    class="text-field"
    id="new-word-en"
    type="text"
    spellcheck="false"
    autocapitalize="off"
    autocomplete="off"
    autocorrect="off"
    enterkeyhint="next"
    bind:value={ui.newWordEn}
    {@attach listen('keydown', (e) => onEnter(polish)(e))}
  />
  <label class="field-name" for="new-word-pl">Polish</label>
  <input
    class="text-field"
    id="new-word-pl"
    type="text"
    autocapitalize="off"
    autocomplete="off"
    enterkeyhint="done"
    bind:this={polish}
    bind:value={ui.newWordPl}
    {@attach listen('keydown', onEnter(null))}
  />
  <label class="field-name" for="new-word-sentence">Sentence (optional)</label>
  <input
    class="text-field"
    id="new-word-sentence"
    type="text"
    autocomplete="off"
    enterkeyhint="done"
    placeholder="I commute to work by train."
    bind:value={ui.newWordSentence}
    {@attach listen('keydown', onEnter(null))}
  />
  {#if ui.newWordError}<p class="error-text page-error" id="new-word-error" role="alert">{ui.newWordError}</p>{/if}
  <p class="page-hint">
    {#if connected}It goes to your Google Sheet too.{/if}
    <button class="link-button" id="paste-list" type="button" onclick={() => showAddWords()}>Paste a list</button>
  </p>
  <div class="bottom-bar"><button class="button primary" id="new-word-add" type="button" onclick={addOneWord}>Add</button></div>
</div>
