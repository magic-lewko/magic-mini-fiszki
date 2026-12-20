<script>
  // Line icons of look A (T14): an arrow per grade (the swipe direction), the menu and the speaker, and (T18) the
  // chevrons of the menu pages. No emoji anywhere: an emoji looks different on every system and pulls the eye away
  // from the word.
  let { name } = $props()
  const PATHS = {
    left: ['M19 12H5M12 19l-7-7 7-7'],
    right: ['M5 12h14M12 5l7 7-7 7'],
    up: ['M12 19V5M5 12l7-7 7 7'],
    down: ['M12 5v14M19 12l-7 7-7-7'],
    close: ['M18 6 6 18M6 6l12 12'],
    menu: ['M4 7h16M4 12h16M4 17h16'],
    next: ['m9 6 6 6-6 6'],
    back: ['m15 6-6 6 6 6'],
    speaker: ['M11 5 6 9H2v6h4l5 4V5z', 'M15.5 8.5a5 5 0 0 1 0 7', 'M19 5a10 10 0 0 1 0 14'],
  }
</script>

<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" data-icon={name}>
  {#each PATHS[name] ?? [] as d}<path {d} />{/each}
</svg>
