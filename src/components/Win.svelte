<script>
  // A win over the whole screen (T3): the end of a round, a new level, the daily goal or a milestone of known words.
  // It goes away by itself (app.svelte.js) or with a tap anywhere. The round win lets touches through to the card
  // and closes on the first touch (onPointerDown), the bigger ones stop touches until the tap. Confetti positions come from the piece number,
  // not from random, so every win looks the same and a screenshot test can compare it.
  import { skipWin } from '../app.svelte.js'

  let { win } = $props()

  const COLORS = ['#ffd23f', '#3ee0a1', '#ff5ca8', '#5cc8ff', '#a98bff', '#ff8a3d']
  const big = $derived(win.kind !== 'round')
  const pieces = $derived(
    Array.from({ length: big ? 36 : 18 }, (_, i) => ({
      x: (i * 37 + 11) % 100,
      delay: (i * 53) % 380,
      duration: 900 + ((i * 29) % 700),
      turn: ((i * 47) % 360) - 180,
      drift: ((i * 31) % 60) - 30,
      color: COLORS[i % COLORS.length],
      wide: i % 3 === 0,
    })),
  )
</script>

<!-- Any key closes the win too (onKey in app.svelte.js), so the click handler has its keyboard twin. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions, a11y_no_noninteractive_element_interactions -->
<div class="win win-{win.kind}" id="win" role="status" aria-live="polite" onclick={skipWin}>
  <div class="confetti" aria-hidden="true">
    {#each pieces as p}
      <i class:wide={p.wide} style:left="{p.x}%" style:background={p.color} style:animation-delay="{p.delay}ms" style:animation-duration="{p.duration}ms" style:--turn="{p.turn}deg" style:--drift="{p.drift}px"></i>
    {/each}
  </div>
  <div class="win-body">
    {#if win.kind === 'level'}<div class="win-badge" aria-hidden="true">{win.title.replace('Level ', '')}</div>{/if}
    <div class="win-title">{win.title}</div>
    <div class="win-line">{win.line}</div>
  </div>
</div>
