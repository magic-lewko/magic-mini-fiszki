<script>
  // The Backup page: the backup file has the words and all progress. "Load backup" is a label of the hidden file field
  // in App.svelte, because iOS opens the file picker only from a real tap on it.
  import { makeBackup, model } from '../app.svelte.js'

  const last = $derived(model.state.ostatniaKopia)
</script>

<div class="backup-page" id="backup-section">
  <p>{last ? `Last backup: ${new Date(last).toLocaleString('en-GB')}` : 'You have no backup yet.'}</p>
  <p class="page-hint">The backup has the words and all progress. On a new phone just load it.</p>
  <div class="page-buttons wide">
    <button class="button" type="button" onclick={makeBackup}>Save backup</button>
    <label class="button" for="backup-file">Load backup</label>
  </div>
</div>
