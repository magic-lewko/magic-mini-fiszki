<script>
  // An empty deck: one sentence and three ways in, the built-in words (in seasons of 1000), pasting a list or loading a backup.
  import { reloadWords, showAddWords } from '../app.svelte.js'
</script>

<section class="screen">
  <div class="logo">🃏</div>
  <h2>Add words to start</h2>
  <p class="muted">Load the built-in words, played in seasons of 1000 with the most common first, or paste your own list. Words stay on the phone and work offline.</p>
  <div class="buttons">
    <button class="button primary" id="load-built-in" type="button" onclick={reloadWords}>Load words</button>
    <button class="button" type="button" onclick={() => showAddWords()}>Add words</button>
    <label class="button" for="backup-file">Load backup</label>
  </div>
</section>
