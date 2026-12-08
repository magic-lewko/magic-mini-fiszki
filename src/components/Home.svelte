<script>
  // The home screen (T2, T3, T9): level with its XP bar, the daily goal ring, the streak, the season goal with the next
  // milestone and the Play button. After a sitting its summary stands above the button. When nothing can be played
  // now, one honest sentence says when cards come back.
  import { Tween } from 'svelte/motion'
  import { cubicOut } from 'svelte/easing'
  import { reducedMotion, ui } from '../ui.svelte.js'
  import { endCelebration, startSession } from '../app.svelte.js'
  import { doneForNowText } from '../text.js'
  import { levelFromXp } from '../study.js'
  import Banners from './Banners.svelte'

  let { data } = $props()
  const p = $derived(data.progress)
  const level = $derived(data.level)
  const goal = $derived(data.goal)
  const summary = $derived(data.summary)
  const hasCards = $derived(data.hasCards)
  const RING = 2 * Math.PI * 24
  const number = (n) => n.toLocaleString('en-GB')
  // T8: after a sitting XP, the level and the goal words count up from where the sitting started, like a score screen.
  const COUNT_UP_MS = 1400
  const COUNT_UP_DELAY_MS = 250
  const start = (field, now) => (!reducedMotion() && data.summary?.from ? Math.min(data.summary.from[field], now) : now)
  const xpShown = new Tween(start('xp', data.xpTotal ?? 0), { duration: COUNT_UP_MS, easing: cubicOut })
  const goalShown = new Tween(start('goalDone', data.progress.goalDone), { duration: COUNT_UP_MS, easing: cubicOut })
  $effect(() => {
    const options = reducedMotion() ? { duration: 0 } : { delay: COUNT_UP_DELAY_MS }
    xpShown.set(data.xpTotal ?? 0, options)
    goalShown.set(data.progress.goalDone, options)
  })
  const shownLevel = $derived(data.xpTotal === undefined ? level : levelFromXp(Math.round(xpShown.current)))
  const shownGoal = $derived(Math.round(goalShown.current))
  const countingUp = $derived(Math.round(xpShown.current) !== (data.xpTotal ?? 0) || shownGoal !== p.goalDone)
  const goalLine = $derived(
    p.bonus > 0
      ? `Goal reached! Bonus +${number(p.bonus)}${p.nextMilestone ? ` · next ${number(p.nextMilestone)}` : ''}`
      : p.nextMilestone
        ? `Next milestone: ${number(p.nextMilestone)} (${number(p.nextMilestone - p.known)} to go)`
        : `${number(p.solid)} solid`,
  )
</script>

<!-- The celebration after a sitting can be skipped with a tap anywhere on the screen. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<section class="screen home" class:celebrating={ui.celebrating} class:counting={countingUp} onclick={endCelebration}>
  <div class="player" id="player">
    {#key shownLevel.level}<div class="level-badge" aria-hidden="true">{shownLevel.level}</div>{/key}
    <div class="player-info">
      <div class="player-title">Level {shownLevel.level}</div>
      <div class="xp-track" role="progressbar" aria-label="XP to the next level" aria-valuemin="0" aria-valuemax={level.needed} aria-valuenow={level.into}><i style:transform={`scaleX(${shownLevel.ratio})`}></i></div>
      <div class="player-xp">{number(shownLevel.into)} / {number(shownLevel.needed)} XP</div>
    </div>
  </div>

  <div class="home-tiles">
    <div class="tile goal-tile" class:done={goal.reached} id="daily-goal">
      <svg class="goal-ring" viewBox="0 0 56 56" aria-hidden="true">
        <circle cx="28" cy="28" r="24" class="ring-track" />
        <circle cx="28" cy="28" r="24" class="ring-fill" style:stroke-dasharray={`${RING * goal.ratio} ${RING}`} style:opacity={goal.ratio > 0 ? 1 : 0} />
      </svg>
      <div class="tile-text"><b>{goal.done}/{goal.goal}</b><span>{goal.reached ? 'goal done!' : 'cards today'}</span></div>
    </div>
    <div class="tile streak-tile" class:on={data.streak > 0} id="streak">
      <svg class="flame" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-6 1-9.5z" /></svg>
      <div class="tile-text"><b>{data.streak}</b><span>{data.streak === 1 ? 'day streak' : 'days streak'}</span></div>
    </div>
  </div>

  <div class="goal-card" id="goal-card">
    <div class="goal-head"><span class="goal-count" id="goal-count">{number(shownGoal)} / {number(p.goal)}</span><span class="goal-label">words</span>{#if p.season}<span class="season-tag" id="season-tag">Season {p.season}</span>{/if}</div>
    <div class="deck-track goal-track" role="progressbar" aria-label="Words of the goal" aria-valuemin="0" aria-valuemax={p.goal} aria-valuenow={p.goalDone}>
      <i class="known" style:transform={`scaleX(${p.goal ? shownGoal / p.goal : 0})`}></i><i class="solid" style:transform={`scaleX(${p.solidGoalRatio})`}></i>
    </div>
    <div class="goal-line">{goalLine}</div>
  </div>

  {#if summary}
    <div class="session-end" id="session-end">
      <div class="end-title">{summary.title}</div>
      <div class="end-stats">
        {#each summary.numbers as n}<div class="end-stat end-{n.key}"><b>{n.value}</b><span>{n.label}</span></div>{/each}
      </div>
      {#if summary.tomorrow}<p class="muted small tomorrow-line" id="tomorrow-line" class:heavy={summary.tomorrowHeavy}>{summary.tomorrow}</p>{/if}
    </div>
  {/if}

  {#if !hasCards}
    <p class="muted" id="done-for-now">{p.total === 0 ? 'All decks are off. Turn them on in Menu > Decks.' : doneForNowText(data.laterToday, data.nextAt)}</p>
  {:else if data.catchUp}
    <p class="muted small">Catch-up: due words first, new words come back after them.</p>
  {/if}
  <div class="home-buttons">
    <button class="button primary large play" id="play-reviews" type="button" disabled={!hasCards} onclick={() => startSession()}>{summary ? 'Play again' : 'Play'}</button>
  </div>
  <Banners />
</section>
