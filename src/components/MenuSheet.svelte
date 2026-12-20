<script>
  // T16, T18: the Google Sheet page. The sheet "Fiszki" is the database of your own words, joined to the app by its
  // script: paste the link from the sheet menu once, then changes go both ways by themselves and on "Sync now".
  // Disconnecting only forgets the link: the words stay.
  import { count, syncedText } from '../text.js'
  import { ui } from '../ui.svelte.js'
  import { connectSheet, disconnectSheet, model, sheetConnected, syncSheet } from '../app.svelte.js'

  const settings = $derived(model.state.ustawienia)
  const connected = $derived((void model.state, sheetConnected()))
  const sheetWords = $derived(model.words.filter((w) => w.wArkuszu === true).length)
</script>

{#snippet linkField(label)}
  <input
    class="text-field"
    id="sheet-link"
    type="url"
    inputmode="url"
    spellcheck="false"
    autocomplete="off"
    autocapitalize="off"
    aria-label="Link from the sheet"
    placeholder="Paste the link"
    bind:value={ui.sheetLink}
  />
  <div class="page-buttons wide">
    <button class="button primary" id="sheet-connect" type="button" disabled={ui.sheetBusy || !ui.sheetLink.trim()} onclick={connectSheet}>{ui.sheetBusy ? 'Connecting…' : label}</button>
  </div>
{/snippet}

<div class="sheet-page" id="sheet-section">
  {#if connected}
    <div class="page-line"><span>Words in the sheet</span><span class="number" id="sheet-words">{sheetWords}</span></div>
    <div class="page-line">
      <span class="muted" id="sheet-synced">{syncedText(settings.arkuszSynchro)}</span>
      {#if settings.arkuszSynchro?.nowe}<span class="muted number">{settings.arkuszSynchro.nowe} new</span>{/if}
    </div>
    {#if ui.sheetWaiting}<p class="page-hint" id="sheet-waiting">{`${count(ui.sheetWaiting, 'change waits', 'changes wait')} to be sent.`}</p>{/if}
    <div class="page-buttons">
      <button class="button small" id="sheet-sync" type="button" disabled={ui.sheetBusy} onclick={() => syncSheet({ byHand: true })}>{ui.sheetBusy ? 'Syncing…' : 'Sync now'}</button>
      {#if settings.arkuszAdres}<a class="button small" id="sheet-open" href={settings.arkuszAdres} target="_blank" rel="noopener noreferrer">Open sheet</a>{/if}
      <button class="button small" id="sheet-disconnect" type="button" onclick={disconnectSheet}>Disconnect</button>
    </div>
    {#if ui.sheetNewLink}
      <p class="page-hint">Paste the new link from Fiszki &gt; Połącz z telefonem. The words and the waiting changes stay.</p>
      {@render linkField('Use the new link')}
    {/if}
  {:else}
    <div class="cap">Not connected yet</div>
    {#if settings.arkusz}
      <p class="page-hint first" id="sheet-old">The old link to the sheet no longer works. The sheet needs the new link from its menu.</p>
    {/if}
    <p class="page-hint" class:first={!settings.arkusz}>On a computer open the sheet Fiszki, menu Fiszki &gt; Połącz z telefonem. Copy the link and paste it here.</p>
    {@render linkField('Connect')}
  {/if}
  {#if ui.sheetError}<p class="error-text" id="sheet-error">{ui.sheetError}</p>{/if}
  {#if ui.sheetRowErrors.length}
    <ul class="errors small" id="sheet-row-errors">{#each ui.sheetRowErrors as error}<li>{error}</li>{/each}</ul>
  {/if}
</div>
