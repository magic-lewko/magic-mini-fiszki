<script>
  // A win (T3, look A): the end of a round, the daily goal, a new season or a milestone of known words, as a calm panel
  // with a title and one line. No confetti. It goes away by itself (app.svelte.js) or with a tap anywhere. The round
  // win lets touches through to the card and closes on the first touch (onPointerDown), the bigger ones stop touches
  // until the tap.
  import { skipWin } from '../app.svelte.js'

  let { win } = $props()
</script>

<!-- Any key closes the win too (onKey in app.svelte.js), so the click handler has its keyboard twin. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions, a11y_no_noninteractive_element_interactions -->
<div class="win win-{win.kind}" id="win" role="status" aria-live="polite" onclick={skipWin}>
  <div class="win-body">
    <div class="win-title">{win.title}</div>
    <div class="win-line">{win.line}</div>
    {#if win.kind !== 'round'}<div class="win-close">Tap to continue</div>{/if}
  </div>
</div>
