// The "Fiszki" menu of the sheet: the link for the phone, a new link when the old one leaked, preparing the sheet.
// UI texts are Polish, like in the sheet "Dom". The first menu use is when the owner agrees to the permissions.

const MENU_NAME = 'Fiszki'
const CONNECT_TITLE = 'Połącz z telefonem'
const NOT_DEPLOYED_TEXT = 'Skrypt nie jest jeszcze wdrożony.'
const COLUMN_WIDTHS = { w: 180, pl: 180, zdanie: 320, zdaniePl: 320, zdjecie: 260, id: 160 }

const COPY_SCRIPT = `function copyLink(button) {
  var input = document.getElementById('link')
  var done = function () {
    button.textContent = 'Skopiowano'
  }
  var fallback = function () {
    input.select()
    if (document.execCommand('copy')) done()
  }
  if (navigator.clipboard) navigator.clipboard.writeText(input.value).then(done, fallback)
  else fallback()
}`

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu(MENU_NAME)
    .addItem(CONNECT_TITLE, 'connectPhone')
    .addItem('Nowy link', 'replaceLink')
    .addSeparator()
    .addItem('Przygotuj arkusz', 'prepareSheet')
    .addToUi()
}

// deployment.local.js (made by scripts/deploy-script.mjs, not in git) sets DEPLOYMENT_ID.
function deploymentId() {
  return typeof DEPLOYMENT_ID === 'string' ? DEPLOYMENT_ID : ''
}

// 64 hex characters from two random UUIDs.
function createKey() {
  const key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '')
  PropertiesService.getScriptProperties().setProperty(KEY_PROPERTY, key)
  return key
}

function linkDialogHtml(link) {
  const lines = [
    'Wklej ten link w apce Fiszki na telefonie: Menu > Google Sheet.',
    'Otwórz apkę z ekranu głównego, nie w Safari.',
  ]
  const warning =
    'Nikomu nie wysyłaj tego linku: kto go ma, może zmieniać słówka w tym arkuszu. Gdy link wycieknie, użyj Fiszki > Nowy link.'
  return `<style>body{font:14px sans-serif;line-height:1.45}input{width:100%;margin:8px 0;padding:6px;box-sizing:border-box}</style>
<p>${lines.map(escapeHtml).join('<br>')}</p>
<input id="link" readonly value="${escapeHtml(link)}" onclick="this.select()">
<button onclick="copyLink(this)">Kopiuj</button>
<p>${escapeHtml(warning)}</p>
<script>${COPY_SCRIPT}</script>`
}

function showLink(key) {
  const html = linkDialogHtml(connectLink(deploymentId(), key))
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(520).setHeight(300), CONNECT_TITLE)
}

function connectPhone() {
  const services = googleServices()
  // Touches Drive here, so the owner agrees to it now and not on the first photo from the phone.
  photoFolder(services)
  if (!deploymentId()) {
    SpreadsheetApp.getUi().alert(NOT_DEPLOYED_TEXT)
    return
  }
  showLink(services.properties.get(KEY_PROPERTY) || createKey())
}

function replaceLink() {
  const ui = SpreadsheetApp.getUi()
  if (!deploymentId()) {
    ui.alert(NOT_DEPLOYED_TEXT)
    return
  }
  const answer = ui.alert(
    'Nowy link',
    'Stary link przestanie działać na telefonie od razu. Telefon trzeba będzie połączyć nowym linkiem. Zrobić nowy link?',
    ui.ButtonSet.YES_NO,
  )
  if (answer !== ui.Button.YES) return
  showLink(createKey())
}

// Headers, frozen and bold row 1, plain text columns, widths. Can run again at any time: it adds only what is missing.
function prepareTab() {
  const sheet = googleSheet()
  const values = sheet.read()
  const adds = headersToAdd(values, FIELDS)
  for (const add of adds) sheet.write(1, add.column, [add.name])
  const tab = firstTab()
  if (tab.getMaxRows() < 2) tab.insertRowsAfter(tab.getMaxRows(), 100)
  tab.setFrozenRows(1)
  const header = withHeaders(values, adds)[0]
  tab.getRange(1, 1, 1, header.length).setFontWeight('bold')
  const map = headerMap(header)
  for (const field of FIELDS) {
    if (map[field] < 0) continue
    tab.getRange(1, map[field] + 1, tab.getMaxRows(), 1).setNumberFormat(PLAIN_TEXT)
    tab.setColumnWidth(map[field] + 1, COLUMN_WIDTHS[field])
  }
  return [
    adds.length ? `Dodane nagłówki: ${adds.map((add) => add.name).join(', ')}.` : 'Nagłówki były już na miejscu.',
    'Wiersz 1 jest zablokowany, a nagłówki pogrubione.',
    'Kolumny słówek mają format zwykłego tekstu, więc nic nie zmieni się w formułę ani datę.',
  ]
}

function prepareSheet() {
  const ui = SpreadsheetApp.getUi()
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(LOCK_WAIT_MS)) {
    ui.alert('Arkusz jest teraz zajęty. Spróbuj za chwilę.')
    return
  }
  let lines
  try {
    lines = prepareTab()
    SpreadsheetApp.flush()
  } finally {
    lock.releaseLock()
  }
  photoFolder(googleServices())
  lines.push(`Folder na zdjęcia: ${PHOTO_FOLDER_NAME} (Mój dysk).`)
  ui.alert('Przygotuj arkusz', lines.join('\n'), ui.ButtonSet.OK)
}
