<script>
  // T18: the menu is one short page: "Add word", four rows to the main pages (Words, Google Sheet, Progress,
  // Settings) and quieter rows under them (Backup, How to learn, Gestures, Offline). Each row says the one thing worth
  // knowing before you open it. Every page is a full screen sheet with "‹ Menu" back and the close. The banners and
  // "Undo last grade" stand at the top only when they have something to say.
  // Values are counted again after every save (ui.version), so model.* is read in the expressions themselves.
  import * as study from '../study.js'
  import { clockTime, count } from '../text.js'
  import { ui } from '../ui.svelte.js'
  import {
    backToMenu,
    backupNeeded,
    closeMenu,
    model,
    offlineReady,
    openMenuPage,
    sheetConnected,
    showGuide,
    showTutorial,
    undoGrade,
  } from '../app.svelte.js'
  import Banners from './Banners.svelte'
  import MenuWords from './MenuWords.svelte'
  import MenuSheet from './MenuSheet.svelte'
  import MenuStats from './MenuStats.svelte'
  import MenuSettings from './MenuSettings.svelte'
  import MenuDecks from './MenuDecks.svelte'
  import MenuBackup from './MenuBackup.svelte'
  import MenuOffline from './MenuOffline.svelte'
  import AddWord from './AddWord.svelte'
  import Icon from './Icon.svelte'

  const TITLES = {
    words: 'Words',
    sheet: 'Google Sheet',
    progress: 'Progress',
    settings: 'Settings',
    backup: 'Backup',
    offline: 'Offline',
    add: 'Add word',
  }

  const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

  // The Google Sheet row: is it connected, and did the last sync go well.
  function sheetValue(settings, now) {
    if (!sheetConnected()) return { text: 'not connected' }
    if (ui.sheetError) return { text: 'error', bad: true }
    if (ui.sheetWaiting) return { text: `${ui.sheetWaiting} waiting` }
    const time = settings.arkuszSynchro?.czas
    if (!time) return { text: 'not synced yet' }
    const when = dayStart(new Date(time)) === dayStart(now) ? clockTime(time) : new Date(time).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
    return { text: `synced ${when}`, ok: true }
  }

  // Calendar days, so a backup from last night is not "today".
  function backupValue(iso, now) {
    if (!iso) return 'never'
    const days = Math.round((dayStart(now) - dayStart(new Date(iso))) / 86400000)
    return days <= 0 ? 'today' : `${count(days, 'day', 'days')} ago`
  }

  function offlineValue() {
    if (offlineReady()) return 'ready'
    if (!('serviceWorker' in navigator)) return 'not supported'
    if (navigator.serviceWorker.controller && !ui.offline) return 'checking'
    return 'not ready'
  }

  const view = $derived.by(() => {
    const state = model.state
    const now = new Date()
    const streak = study.currentStreak(state.streak, now)
    return {
      top: ui.newVersion || backupNeeded() || (!!model.session && !!model.undo),
      canUndo: !!model.session && !!model.undo,
      rows: [
        { page: 'words', name: 'Words', value: { text: study.searchWords(model.index, '', 0, { skipped: state.pominiete }).total.toLocaleString('en-GB') } },
        { page: 'sheet', name: 'Google Sheet', value: sheetValue(state.ustawienia, now) },
        { page: 'progress', name: 'Progress', value: { text: streak ? `${count(streak, 'day', 'days')} in a row` : 'no streak yet' } },
        { page: 'settings', name: 'Settings', value: { text: `${state.ustawienia.celDzienny} a day` } },
      ],
      backup: backupValue(state.ostatniaKopia, now),
      offline: offlineValue(),
    }
  })
</script>

{#snippet value(v)}
  {#if v}<span class="nav-value" class:ok={v.ok} class:bad={v.bad}>{v.text}</span>{/if}
{/snippet}

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="overlay-backdrop" onclick={closeMenu}></div>
{#if !ui.menuPage}
  <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
  <section class="sheet menu-main" role="dialog" aria-label="Menu">
    <header class="sheet-header"><h2>Menu</h2><button class="close" type="button" aria-label="Close" onclick={closeMenu}><Icon name="close" /></button></header>
    <div class="sheet-body">
      {#if view.top}
        <div class="menu-top">
          <Banners />
          {#if view.canUndo}<button class="button" id="undo-grade" type="button" onclick={undoGrade}>Undo last grade</button>{/if}
        </div>
      {/if}
      <button class="button primary" id="open-add-word" type="button" onclick={() => openMenuPage('add')}>Add word</button>
      <nav class="nav" aria-label="Menu pages">
        {#each view.rows as row (row.page)}
          <button class="nav-row" id="nav-{row.page}" type="button" onclick={() => openMenuPage(row.page)}>
            <span class="nav-what">{row.name}</span>{@render value(row.value)}<Icon name="next" />
          </button>
        {/each}
      </nav>
      <div class="nav quiet">
        <button class="nav-row" id="nav-backup" type="button" onclick={() => openMenuPage('backup')}><span class="nav-what">Backup</span>{@render value({ text: view.backup })}</button>
        <button class="nav-row" id="open-guide" type="button" onclick={showGuide}><span class="nav-what">How to learn</span></button>
        <button class="nav-row" id="open-gestures" type="button" onclick={showTutorial}><span class="nav-what">Gestures</span></button>
        <button class="nav-row" id="nav-offline" type="button" onclick={() => openMenuPage('offline')}><span class="nav-what">Offline</span>{@render value({ text: view.offline })}</button>
      </div>
    </div>
  </section>
{:else}
  <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
  <section class="sheet full menu-page" role="dialog" aria-label={TITLES[ui.menuPage]} data-page={ui.menuPage}>
    <header class="sheet-header">
      <button class="back" id="menu-back" type="button" aria-label="Back to Menu" onclick={backToMenu}><Icon name="back" /><span>Menu</span></button>
      <button class="close" type="button" aria-label="Close" onclick={closeMenu}><Icon name="close" /></button>
    </header>
    <div class="sheet-body">
      <h2 class="page-title" class:tight={ui.menuPage === 'add'}>{TITLES[ui.menuPage]}</h2>
      {#if ui.menuPage === 'words'}
        <MenuWords />
      {:else if ui.menuPage === 'sheet'}
        <MenuSheet />
      {:else if ui.menuPage === 'progress'}
        <MenuStats />
      {:else if ui.menuPage === 'settings'}
        <MenuSettings />
        <MenuDecks />
        <div class="sources" id="sources-section">
          <div class="cap">Sources and license</div>
          {#each model.decks as d}<p>{d.zrodlo ? `${d.nazwa}: ${d.zrodlo}` : d.nazwa}</p>{/each}
          {#if !model.decks.length}<p class="muted">No decks added.</p>{/if}
          <p class="muted">Review algorithm: FSRS-6 (open-spaced-repetition, MIT license). Pronunciation: the system speech synthesis. Words come from files added in the app.</p>
        </div>
      {:else if ui.menuPage === 'backup'}
        <MenuBackup />
      {:else if ui.menuPage === 'offline'}
        <MenuOffline />
      {:else if ui.menuPage === 'add'}
        <AddWord />
      {/if}
    </div>
  </section>
{/if}
