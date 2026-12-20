// The Google side of the web app: doPost and doGet, and the real services that handleRequest (core.js) works with.
// Nothing here decides anything about words; apps-script.test.mjs runs this file too, with fake Google services.

// Plain text: what the script writes stays text, so "=1+1", "007", "1/2" or "true" never become a formula, a number
// or a date.
const PLAIN_TEXT = '@'
const RUNNING_TEXT = 'Fiszki: skrypt działa.'

function doPost(e) {
  let text
  try {
    const body = e && e.postData ? String(e.postData.contents || '') : ''
    text = handleRequest(body, googleServices())
  } catch (error) {
    console.error(error)
    text = failureText('internal', errorText(error))
  }
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON)
}

function doGet() {
  return ContentService.createTextOutput(RUNNING_TEXT)
}

// The words are in the first tab, whatever its name.
function firstTab() {
  return SpreadsheetApp.getActiveSpreadsheet().getSheets()[0]
}

function makeRoom(tab, lastRow, lastColumn) {
  if (lastRow > tab.getMaxRows()) tab.insertRowsAfter(tab.getMaxRows(), lastRow - tab.getMaxRows())
  if (lastColumn > tab.getMaxColumns()) tab.insertColumnsAfter(tab.getMaxColumns(), lastColumn - tab.getMaxColumns())
}

// The sheet for core.js: display values (what the user sees), row and column numbers from 1.
function googleSheet() {
  let opened = null
  const tab = () => opened || (opened = firstTab())
  return {
    read() {
      const rows = tab().getLastRow()
      const columns = tab().getLastColumn()
      if (!rows || !columns) return []
      return tab().getRange(1, 1, rows, columns).getDisplayValues()
    },
    row(nr) {
      const columns = tab().getLastColumn()
      if (!columns || nr < 1 || nr > tab().getLastRow()) return []
      return tab().getRange(nr, 1, 1, columns).getDisplayValues()[0]
    },
    write(nr, column, values) {
      makeRoom(tab(), nr, column + values.length - 1)
      tab().getRange(nr, column, 1, values.length).setNumberFormat(PLAIN_TEXT).setValues([values])
    },
    remove(nr) {
      // Sheets refuses to delete the last row that is not frozen.
      if (tab().getMaxRows() - tab().getFrozenRows() <= 1) tab().insertRowAfter(tab().getMaxRows())
      tab().deleteRow(nr)
    },
    append(rows) {
      const first = tab().getLastRow() + 1
      const width = rows[0].length
      makeRoom(tab(), first + rows.length - 1, width)
      tab().getRange(first, 1, rows.length, width).setNumberFormat(PLAIN_TEXT).setValues(rows)
    },
    url() {
      return SpreadsheetApp.getActiveSpreadsheet().getUrl()
    },
  }
}

function googleDrive() {
  return {
    folderExists(id) {
      try {
        return !DriveApp.getFolderById(id).isTrashed()
      } catch (error) {
        return false
      }
    },
    createFolder(name) {
      return DriveApp.createFolder(name).getId()
    },
    save(folderId, name, type, data) {
      const blob = Utilities.newBlob(Utilities.base64Decode(data), type, name)
      return DriveApp.getFolderById(folderId).createFile(blob).getId()
    },
    // Throws when the file does not exist or the owner cannot open it.
    file(id) {
      const file = DriveApp.getFileById(id)
      const parents = []
      const folders = file.getParents()
      while (folders.hasNext()) parents.push(folders.next().getId())
      return {
        parents,
        trashed: file.isTrashed(),
        type: file.getMimeType(),
        size: file.getSize(),
        data: () => Utilities.base64Encode(file.getBlob().getBytes()),
      }
    },
  }
}

// Throws when the address cannot be reached at all.
function googleFetch(url) {
  const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true })
  const headers = response.getHeaders()
  let type = ''
  Object.keys(headers).forEach((name) => {
    if (name.toLowerCase() === 'content-type') type = String(headers[name])
  })
  const bytes = response.getContent()
  return {
    code: response.getResponseCode(),
    type,
    size: bytes.length,
    data: () => Utilities.base64Encode(bytes),
  }
}

function googleServices() {
  const properties = PropertiesService.getScriptProperties()
  const lock = LockService.getScriptLock()
  return {
    sheet: googleSheet(),
    drive: googleDrive(),
    fetch: googleFetch,
    properties: {
      get: (name) => properties.getProperty(name),
      set: (name, value) => properties.setProperty(name, value),
    },
    lock: {
      take: (ms) => lock.tryLock(ms),
      release() {
        try {
          SpreadsheetApp.flush()
        } finally {
          lock.releaseLock()
        }
      },
    },
  }
}
