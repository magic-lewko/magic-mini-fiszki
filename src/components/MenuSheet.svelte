<script>
  // T13: the Google Sheet with words. Paste the link once, then the app reads the sheet when it opens and on "Sync now".
  // Disconnecting only forgets the link: the words stay.
  import { ui } from '../ui.svelte.js'
  import { SHEET_DECK } from '../sheet.js'
  import { syncedText } from '../text.js'
  import { connectSheet, disconnectSheet, model, syncSheet } from '../app.svelte.js'

  const settings = $derived(model.state.ustawienia)
  // New words of the sheet deck and words of other decks the sheet asked for.
  const sheetWords = $derived(model.words.filter((w) => w.talia === SHEET_DECK || w.zArkusza).length)
</script>

<div class="section" id="sheet-section">
  <h3>Google Sheet</h3>
  {#if settings.arkusz}
    <div class="row"><span>Words from the sheet</span><span class="number" id="sheet-words">{sheetWords}</span></div>
    <div class="row">
      <span class="muted" id="sheet-synced">{syncedText(settings.arkuszSynchro)}</span>
      {#if settings.arkuszSynchro?.nowe}<span class="muted number">{settings.arkuszSynchro.nowe} new</span>{/if}
    </div>
    <div class="button-row">
      <button class="button small primary" id="sheet-sync" type="button" disabled={ui.sheetBusy} onclick={() => syncSheet(true)}>{ui.sheetBusy ? 'Syncing…' : 'Sync now'}</button>
      <!-- The CSV of the sheet has no title, so the section links to the sheet instead of naming it. -->
      <a class="button small" id="sheet-open" href={settings.arkusz} target="_blank" rel="noopener noreferrer">Open sheet</a>
      <button class="button small" id="sheet-disconnect" type="button" onclick={disconnectSheet}>Disconnect</button>
    </div>
  {:else}
    <input
      class="search-field"
      id="sheet-link"
      type="url"
      inputmode="url"
      spellcheck="false"
      autocomplete="off"
      autocapitalize="off"
      aria-label="Sheet link"
      placeholder="https://docs.google.com/spreadsheets/d/…"
      bind:value={ui.sheetLink}
    />
    <div class="button-row">
      <button class="button small primary" id="sheet-connect" type="button" disabled={ui.sheetBusy || !ui.sheetLink.trim()} onclick={connectSheet}>Connect</button>
    </div>
    <p class="caption" style="margin-top: 10px">Share the sheet as "Anyone with the link can view". The first row names the columns: english, polish, sentence, sentence pl.</p>
  {/if}
  {#if ui.sheetError}<p class="error-text" id="sheet-error" style="margin-top: 10px">{ui.sheetError}</p>{/if}
  {#if ui.sheetRowErrors.length}
    <ul class="errors small" id="sheet-row-errors">{#each ui.sheetRowErrors as error}<li>{error}</li>{/each}</ul>
  {/if}
</div>
