<script>
  // T16: the link from the sheet menu was opened in a browser, not in the app from the Home Screen. On the iPhone a
  // browser keeps its own data, so connecting here would not connect the app: the panel says where to paste the link.
  import { closeConnectHere, connectHereAnyway, copyConnectLink } from '../app.svelte.js'
  import Icon from './Icon.svelte'
</script>

<div class="overlay-backdrop"></div>
<!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
<section class="sheet" role="dialog" aria-label="Google Sheet link">
  <header class="sheet-header"><h2>Google Sheet</h2><button class="close" type="button" aria-label="Close" onclick={closeConnectHere}><Icon name="close" /></button></header>
  <div class="sheet-body">
    <p class="connect-text">Open the app from your Home Screen and paste this link in Menu &gt; Google Sheet.</p>
    <div class="page-buttons wide">
      <button class="button primary" id="connect-copy" type="button" onclick={copyConnectLink}>Copy link</button>
      <button class="button" id="connect-here-anyway" type="button" onclick={connectHereAnyway}>Connect in this browser</button>
    </div>
  </div>
</section>
