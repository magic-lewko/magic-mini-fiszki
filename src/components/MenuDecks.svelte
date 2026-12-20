<script>
  // Decks (H): the switch "study this deck", removing a whole deck with its progress, and "Reload words": the built-in
  // deck from the start, with progress reset.
  import * as study from '../study.js'
  import { model, reloadWords, removeDeck, showAddWords, toggleDeck } from '../app.svelte.js'

  const list = $derived(study.deckList({ words: model.words, cards: model.state.karty, disabledDecks: model.state.ustawienia.wylaczoneTalie || [] }))
</script>

<div class="decks" id="decks-section">
  <div class="cap">Decks</div>
  {#if !list.length}<p class="muted">You have no deck yet.</p>{/if}
  {#each list as d}
    <div class="deck-row">
      <div class="deck-info"><span class="deck-name">{d.name}</span><span class="muted small">{`${d.known} / ${d.total} known${d.enabled ? '' : ' · not in study'}`}</span></div>
      <button class="toggle" type="button" role="switch" data-deck={d.name} aria-checked={String(d.enabled)} aria-label="Study deck {d.name}" onclick={() => toggleDeck(d.name, !d.enabled)}></button>
      <div class="deck-actions"><button class="button small" type="button" aria-label="Remove deck {d.name}" onclick={() => removeDeck(d.name)}>Remove</button></div>
    </div>
  {/each}
  <div class="buttons" style="margin-top: 10px">
    <button class="button" id="reload-words" type="button" onclick={reloadWords}>Reload words</button>
    <button class="button" id="add-deck" type="button" onclick={() => showAddWords()}>Add deck</button>
  </div>
</div>
