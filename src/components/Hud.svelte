<script>
  // The bar over the card during study (T14, look A): cards today of the daily goal, cards in a row with the
  // multiplier as text (x2, x3, x4), and under them the round with its steps. It only draws ui.hud, which
  // app.svelte.js counts after every grade. XP and the level still count, but are not shown.
  let { hud } = $props()

  const steps = $derived(Array.from({ length: Math.max(hud.total, 1) }, (_, i) => i < hud.cleared))
</script>

<div class="hud" id="hud">
  <div class="hud-row">
    <span class="hud-goal" id="hud-goal" class:done={hud.goal > 0 && hud.goalDone >= hud.goal}><b>{hud.goalDone}</b>/{hud.goal} today</span>
    <span class="hud-combo" id="hud-combo"><b>{hud.combo}</b> in a row{#if hud.multiplier > 1}<span class="hud-multiplier">x{hud.multiplier}</span>{/if}</span>
  </div>
  <div class="round-row">
    <span class="hud-round" id="hud-round">{hud.training ? 'Training' : `Round ${hud.round}`}</span>
    <div class="round-track" id="round-track" role="progressbar" aria-label={`Round progress: ${hud.cleared} of ${hud.total}`} aria-valuemin="0" aria-valuemax={hud.total} aria-valuenow={hud.cleared}>
      {#each steps as filled}<i class:filled></i>{/each}
    </div>
  </div>
</div>
