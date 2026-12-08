<script>
  // The bar over the card during study (T3): level, round, daily goal, combo with its multiplier and XP of today,
  // and under them the round progress in steps. It only draws ui.hud, which app.svelte.js counts after every grade.
  let { hud } = $props()

  const steps = $derived(Array.from({ length: Math.max(hud.total, 1) }, (_, i) => i < hud.cleared))
  const RING = 2 * Math.PI * 9
</script>

<div class="hud" id="hud">
  <div class="hud-row">
    <span class="hud-chip hud-level" title="Level">
      <svg class="hud-level-ring" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" class="ring-track" />
        <circle cx="12" cy="12" r="9" class="ring-fill" style:stroke-dasharray={`${RING * hud.levelRatio} ${RING}`} style:opacity={hud.levelRatio > 0 ? 1 : 0} />
      </svg>
      <span>Lv {hud.level}</span>
    </span>
    <span class="hud-chip hud-goal" class:done={hud.goalRatio >= 1} title="Daily goal">{hud.goalDone}/{hud.goal}</span>
    <span class="hud-spacer"></span>
    <span class="hud-chip hud-combo" id="hud-combo" class:on={hud.combo >= 3} class:x2={hud.multiplier === 2} class:x3={hud.multiplier === 3} class:x4={hud.multiplier >= 4}>
      {#key hud.combo}<span class="hud-combo-count">{hud.combo}</span>{/key}
      <span class="hud-combo-label">combo</span>
      {#if hud.multiplier > 1}<b class="hud-multiplier">x{hud.multiplier}</b>{/if}
    </span>
    <span class="hud-chip hud-xp" id="hud-xp">{#key hud.xpToday}<span class="hud-xp-value">{hud.xpToday.toLocaleString('en-GB')}</span>{/key} XP</span>
  </div>
  <div class="round-row">
    <span class="hud-round" id="hud-round">{hud.training ? 'Training' : `Round ${hud.round}`}</span>
    <div class="round-track" id="round-track" role="progressbar" aria-label={`Round progress: ${hud.cleared} of ${hud.total}`} aria-valuemin="0" aria-valuemax={hud.total} aria-valuenow={hud.cleared}>
      {#each steps as filled}<i class:filled></i>{/each}
    </div>
  </div>
</div>
