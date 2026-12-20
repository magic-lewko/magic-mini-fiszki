<script>
  // The home screen (T15, look A): one big number leads - cards today of the daily goal - and the rest are calm rows:
  // the streak, the season and tomorrow. After a sitting "Last sitting" stands above Play. When nothing can be played
  // now, one honest sentence says when cards come back, and Play is off. XP and the level still count, but are not
  // shown.
  import { ui } from '../ui.svelte.js'
  import { endCelebration, startSession } from '../app.svelte.js'
  import { doneForNowText, plural } from '../text.js'
  import Banners from './Banners.svelte'

  let { data } = $props()
  const p = $derived(data.progress)
  const goal = $derived(data.goal)
  const summary = $derived(data.summary)
  const hasCards = $derived(data.hasCards)
  const tomorrow = $derived(data.tomorrow)
  const number = (n) => n.toLocaleString('en-GB')
</script>

<!-- The short entrance after a sitting can be skipped with a tap anywhere on the screen. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<section class="screen home" class:celebrating={ui.celebrating} onclick={endCelebration}>
  <div class="today" id="daily-goal" class:done={goal.reached}>
    <div class="today-lead"><span class="today-count" id="today-count">{goal.done}</span><span class="today-of">/ {goal.goal} cards</span></div>
    <div class="line-bar" role="progressbar" aria-label="Cards today of the daily goal" aria-valuemin="0" aria-valuemax={goal.goal} aria-valuenow={goal.done}><i style:transform={`scaleX(${goal.ratio})`}></i></div>
    <div class="today-sub">{goal.reached ? 'Daily goal reached' : `${number(goal.goal - goal.done)} to the daily goal`}</div>
  </div>

  <dl class="home-rows">
    <div id="streak"><dt>Streak</dt><dd>{data.streak} <small>{plural(data.streak, 'day', 'days')}</small></dd></div>
    <div class="with-bar" id="season-row">
      <dt id="season-tag">{p.season ? `Season ${p.season}` : 'Words'}</dt>
      <dd><span id="goal-count">{number(p.goalDone)} <small>/ {number(p.goal)}</small></span> <small>words</small></dd>
      <div class="line-bar" role="progressbar" aria-label="Words of the goal" aria-valuemin="0" aria-valuemax={p.goal} aria-valuenow={p.goalDone}>
        <i style:transform={`scaleX(${p.goalRatio})`}></i><i class="solid" style:transform={`scaleX(${p.solidGoalRatio})`}></i>
      </div>
    </div>
    <div id="tomorrow-line" class:heavy={tomorrow.heavy}><dt>Tomorrow</dt><dd>{number(tomorrow.count)} <small>{plural(tomorrow.count, 'card', 'cards')}</small></dd></div>
  </dl>

  {#if summary}
    <div class="session-end" id="session-end">
      <div class="end-title"><span>{summary.title}</span></div>
      <div class="end-stats">
        {#each summary.numbers as n}<div class="end-stat end-{n.key}"><b>{n.value}</b><span>{n.label}</span></div>{/each}
      </div>
    </div>
  {/if}

  <div class="home-spacer"></div>
  {#if !hasCards}
    <p class="muted home-note" id="done-for-now">{p.total === 0 ? 'All decks are off. Turn them on in Menu > Settings > Decks.' : doneForNowText(data.laterToday, data.nextAt)}</p>
  {:else if data.catchUp}
    <p class="muted small home-note">Catch-up: due words first, new words come back after them.</p>
  {/if}
  <div class="home-buttons">
    <button class="button primary large play" id="play-reviews" type="button" disabled={!hasCards} onclick={() => startSession()}>{summary ? 'Play again' : 'Play'}</button>
  </div>
  <Banners />
</section>
