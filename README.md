# magic-mini-fiszki

English flashcards for the phone (offline PWA). An EN card (what does it mean?) and a speaking card PL (say it in English), a grade with one of four buttons under the card or a swipe in one of four directions, FSRS-6 reviews. After the first opening it works without the internet. Built with Svelte 5 (runes) and Vite.

The app has no built-in word list. Words are added in the app (paste or file) and stay on the phone (IndexedDB). Progress is in localStorage, and the backup has both the words and the progress.

The review algorithm `lib/fsrs.mjs` (with its test `lib/fsrs.test.mjs`) is a copy from `magic-mini-english`, the same as in the PC app. It is shared, so it keeps its Polish names; a fix of the algorithm must go to both projects.

## How to use it

1. **The app opens at once on a card.** No start screen: if there is something to review, the first card waits for a touch.
2. **A tap reveals** the answer. **A double tap** (the second within 280 ms) undoes the last grade. The first tap works at once and waits for nothing.
3. **A grade is a button under the card**: **Trash** (arrow down, the word leaves study, the same as "Skip"), **Don't know** (arrow left), **Not sure** (arrow up, saved as "Almost") and **Know** (arrow right). Each arrow is the direction of its swipe and the only colored part of the button. The same arrow shows while you swipe and on the card after the grade. Every button vibrates on the iPhone, a swipe does not.
4. **The same grades are swipes**: **right** "Know", **left** "Don't know", **up** "Almost", **down** throws the word out of study (the same as "Skip"). The card follows the finger on both axes; after the threshold is crossed (90 px horizontally, 80 px vertically or a fast flick) the direction lights up with a color and an icon, before you let go. Below the threshold the card goes back to the center. The cross on the card (or Escape) ends study and goes to the home screen.
5. **The card shows the word and examples**: the English word (with the speaker button), and after revealing the translation with an example sentence. A word with different meanings (get, run) has one sentence on the front and all its meanings with sentences after revealing. No IPA or hints on the card. A small caption in the corner says which side is asked (English or Polish); the bar over the card shows the progress (see below). A long text gets smaller until the whole card fits the screen (`src/components/fit.js`); only a text too long even at the smallest readable size makes the card scroll with a finger, and then up and down are graded with the buttons.
6. **A grade works at once, also on a hidden card**: a word you know ends with one move, without touching it first. A tap is for words you want to check - and only then the answer time counts. The exception: "Already know" (`z`) works only at the first exposure of a word.
7. **Screen reader and keyboard**: hidden buttons in the footer (class `sr-only`) and shortcuts: space reveals, arrows in four directions match the four swipes, `z` is "Already know".
8. **The home screen** (after a sitting, after the cross and when there is nothing to play now): "Today" with the date at the top, one big number - cards today against the daily goal, with a thin bar - and three rows: **Streak**, **Season** (for example "213 / 1,000 words" with its bar) and **Tomorrow** (cards that wait tomorrow, in amber when that is more than your review cap, or more than 60 with no cap). After a sitting **Last sitting** shows cards, new words, the time and the best run. **Play** is at the bottom. It fits a 375x667 screen with no scrolling.

### Rounds without a daily limit

Study goes in **rounds of 10 cards**, one after another, until you end it with the cross (or Escape). There is no daily limit of new words and no daily review cap: you decide how long to play, 10 minutes or an hour.

- **Order in a round**: cards in their learning steps that are due, then all due reviews (the ones closest to being forgotten first), then new speaking cards (at most 5 in a round), then new words. So playing longer never leaves a debt behind.
- **A word in its learning steps comes back in the same sitting**: after "Know" a new word comes back in 10 minutes, after "Don't know" in a minute. A later round brings it back when its time comes; when nothing else is left, it comes back at once (learning ahead, up to 20 minutes before its time, like Anki). "Don't know" on one of the last cards of a round takes the word off the round, and a later round brings it back.
- **The end of a round** gets a short win over the screen (about 1 s), and the next round starts under it. The win does not stop your finger: the first touch closes it and already reveals or swipes the card under it. Bigger wins (daily goal, season, milestone) close with a tap.
- **The cross** shows the summary of the sitting on the home screen. With nothing to play now, the home screen says when cards come back ("All done for now. 3 cards come back later today, the first at 19:40.") and "Come back tomorrow" only when that is true.
- **The backlog safety (catch-up mode)**: when more than 2x the review cap is due (120 with the default cap of 60), rounds have only due cards, with no new words, until the backlog drops below the cap. The cap itself is not in the settings any more; a value saved by an older version still counts.
- The settings "New words per day", "Session length" and "Daily review cap" are gone from the menu, and the "+10" button too. Their saved values stay in the save untouched.

### Seasons of 1000 words and feedback

The built-in deck (its 3256 studied words, without the basic A1 and A2 words, see below) is played in **seasons of 1000 words**, the most common first (the deck order): 4 seasons. New words come only from the current season, and the goal on the screen is its end: 1,000 words in season 1, 2,000 in season 2 and so on. The goal counts the words of the built-in deck that are started or removed (Trash), and every 1000 of them open the next season with the biggest win ("Season 2 unlocked!"), also when the last word goes to the trash or is removed in the word list. The season comes from the progress itself, so nothing new is saved: someone with 3000 started words is in season 4 at once, and resetting one early word does not take a season back. Seasons only limit new words: a word that already has progress keeps coming back in reviews, wherever it is in the deck. When the rest of a season waits only because of similar words (interference), the next free words in the deck order come in, so the end of a season never leaves you with nothing new. Own words (pasted text, other decks) have no seasons and are always open. The thin bar at the top (outside study) and the big bar on the home screen show the goal: the fill is the words done for the goal (with seasons: started or removed words of the built-in deck, without them: known words, where the EN card is not new any more), the lighter part inside is solid words (stability of at least 30 days).

- **XP** for a grade: "Don't know" 10, "Almost" 30, "Know" 50, "Already know" 20, plus 10 for every fifth card in a row. **The combo** (grades other than "Don't know" in a row) multiplies the XP: x2 from 10 in a row, x3 from 20, x4 from 30. "Don't know" resets it.
- **XP and levels are not shown any more** (look A, T14), but they still count and are saved (the field `exp` and the day history), so they can come back one day. A level comes from all XP ever earned: level L needs 400 + 200 (L - 1) XP.
- **The daily goal** in cards (Menu > Settings > Daily goal: 30, 60, 100, 150, 200 or 300, 60 by default) is the big number on the home screen and "24/60 today" over the card.
- **During study** the bar over the card shows "24/60 today", "12 in a row" with the multiplier as text (x2, x3, x4), and under them the round number and its 10 steps. After a grade the card flies out in the swipe direction and the next one comes in, with a sound, a vibration (on the buttons) and a thin flash on the screen edge. There are no bursts, confetti, flying XP or screen shake. The "Know" sound climbs one semitone with every card of the combo (up to an octave) and drops back after a mistake; every fifth card in a row and a multiplier rise have their own sound.
- **Wins** are a calm panel in the middle with one line: the end of a round ("Round 3 done", "24/60 today"), the daily goal, a new season and a milestone of known words (50, 100, 250, 500, 750, 1000, 1500, 2000, 2500, 3000, then every 500). There is no level win. They come one after another, each goes away by itself (1-2 s) or with a tap or any key.
- **Sounds** are made in code (Web Audio, no files) and can be turned off in Menu > Settings > Sounds. With reduced motion turned on in the system, movement goes away; colors, numbers, a short color flash and sounds stay.
- **Look A "Graphite"**: a neutral graphite with no brand color. Color is only on the grades (green "Know", amber "Not sure", red "Don't know"), everything else is graphite and off-white, with no emoji. `contrast.test.mjs` checks that text and grade colors have at least 4.5:1.

`expRazem` is saved under the old field `exp`, as before.

### The Google Sheet "Fiszki" (your words)

The Google Sheet "Fiszki" is the database of your own words, so Claude on the phone can add, fix and remove them while you talk ("dodaj do fiszek commute"). A script in the sheet (`apps-script/`) keeps the sheet and the app in sync both ways. The skill `flashcards` (in the `find-skills` repo) tells Claude how to use the sheet.

- **The sheet** is private (not shared with anyone). The script makes it once from this computer: `npm run script:deploy` (it needs `npx clasp login` once, with the Google account of the sheet). The same command deploys a new version of the script; the web app address stays.
- **Connect once**: on a computer open the sheet, menu **Fiszki > Połącz z telefonem** (the first time Google asks you to allow the script: Advanced, go to the project), tap Kopiuj, send the link to the phone, open the app **from the Home Screen** and paste it in **Menu > Google Sheet**, Connect. A link opened in Safari does not connect Safari (it keeps its own data on the iPhone); it shows how to paste it in the app. The link has a secret key: it stays only in the phone settings and the backup. **Fiszki > Nowy link** makes a new key, and the old link stops working: the app then shows a field on the Google Sheet page for the new link, and pasting it keeps the words and the changes that wait (no need to disconnect).
- **Columns** in row 1, in any order: `english`, `polish`, `sentence`, `sentence pl`, `image`, `id`. Other columns are notes. The script fills an empty `id` with the English word; this is the id of the word in the app, so a fixed typo in `english` keeps the progress. A row with an error is listed in Menu > Google Sheet with its row number, and its word stays in the app.
- **Sync**: when the app opens, when you come back to it, when the internet is back, every 2 minutes while it is open, right after a change on the phone, and with "Sync now". Changes made without internet wait in a queue on the phone (IndexedDB) and go later, with retries after 5, 15 and 60 seconds.
- **From the sheet to the app**: a new row becomes a word of the deck "Google Sheet" (no seasons, first among the new words of the next round). A row of a built-in word keeps the built-in content and only brings the word into study at once (also a basic A1 word). A changed row changes the word. When the app and the sheet change the same cell at once, the sheet wins.
- **Deleted rows**: a word leaves the app when its row is gone from a full answer of the script, but only a word the sheet already had: a word added on the phone and not sent yet never disappears. Progress is never deleted: when the row comes back (also typed again), the word comes back with its progress. If more than 10 words would leave at once, the app asks first; Cancel puts their rows back. A built-in word goes back to its normal place in the built-in deck.
- **From the app to the sheet**: "Add word", a pasted list and "Restore" (also of a built-in word that came from the sheet) add rows, a changed word gets its cells changed, and "Remove" in Menu > Words deletes the row (the word stays in "Removed" with its progress). The trash on a card (swipe down) only takes the word out of study on the phone. Removing a deck in Settings deletes its rows too. At the first connection your own words (every deck except the built-in one) go to the sheet once, without copies.
- **Photos** (T17): the `image` cell takes a link to a picture on the web (https) or a Google Drive link to a file in the folder "Fiszki zdjęcia". The card shows it after revealing, above the answer. Menu > Words > a word > Add photo makes the photo smaller (800 px) and sends it to that Drive folder and its link to the sheet. Photos are kept on the phone in IndexedDB, so they work offline and stay after an app update. "Remove photo" clears the cell; the file on Drive stays.
- **Errors**: a message in Menu > Google Sheet says what to do (a link that no longer works, a script not allowed yet, no internet). An automatic sync stays quiet during a short network break.

### Answer time

The answer time counts from revealing the card, with nothing on the screen. A card graded by a swipe without revealing has no answer time (it counts as zero seconds), so no lowering applies to it.

**Over 8 seconds a "Know" is saved as "Almost"** (grade 2), quietly. An answer after such a long search is not knowledge ready to use. This does not apply to the first exposure of a word (a new card) or to training, because there time says nothing about knowledge. The thresholds (`MEDIUM_PACE_SECONDS`, `SLOW_PACE_SECONDS`) are constants in `src/study.js`. The median of the day's answer times goes to the history as `tempo` and is visible in the stats.

### Gesture tutorial

An overlay with four arrows and labels, only from **Menu > Gestures**; a tap closes it. It does not show by itself.

### Order of cards and interference

- **Order of due cards**: first the ones closest to being forgotten, so by the recall chance `przypomnienie(t, stability)` from FSRS, not by due date. Learning steps and cards after a mistake go before reviews, because their due dates count in minutes.
- **Speaking card unlocks**: at most 5 new speaking cards in a round, so rounds stay a mix of both directions.
- **Interference**: a new word waits if a similar word (the same main Polish meaning or a spelling one edit away) came into study within the last 7 days or is in the learning/relearning state. The collision index is counted by `src/collisions.js` once after the deck loads (about 60 ms for 2981 words) and kept in IndexedDB under a key that depends on the word count and a checksum. The app waits for this index before the first session, because the session is built right after the start.

### A streak without punishment

- **One graded card** counts the day. The daily goal is separate and optional.
- Next to the streak there is a counter that never resets: **study days in the last 30**.
- **Freezes**: one every 7 study days, a bank of at most 2. A day without study uses one automatically, without a message.
- **Recovering the streak**: two sessions within 48 hours after a break give back the days from before it. Once in 30 days. A sitting ended with the cross counts only after a whole round (10 cards).
- There is no message about losing anything.

### Hard words (leeches)

After every 6 mistakes on a card the app shows the panel "This word is hard for you" with three choices: **Put away for 3 weeks** (due date today + 21 days), **Skip** (the word leaves study) and **Keep learning**. The card history is never deleted, because FSRS learns from it. The panel comes back only after 6 more mistakes.

### "Already know" and "Skip"

The built-in deck has plenty of words you already know. There are two separate ways out for them, both in **Menu > Words** (and for the screen reader also among the hidden card buttons). "Skip" is also the **Trash** button and the swipe down.

- **Already know** (only for a new card) is **a single check in about 45 days**. Plain FSRS after an "easy" grade would give about 8 days, so a hundred words marked in three days would come back in one wave. The card goes straight to reviews; after this one check it counts normally.
- **Skip** (for **any** word, both directions) throws the word out of study for good: it is not in any session, in the new words limit or in "Due". Progress is not deleted - the cards of both directions stay untouched in memory, so **Menu > Words > Removed**, a tap on the word, **Restore** puts the word back at exactly the same place in the schedule. Undo also works for a skip.

In the stats skipped words have their own row. "Known words" still count the ones that went through study, and the deck finish forecast counts only words that can still be introduced.

### Due date fuzz

Every grade outside training moves the FSRS due date by a few percent one way or the other (at most +/-21 days, only for due dates further than 3 days). The shift is deterministic (a hash of the card key and the due date, no randomness), so a grade result can be repeated and tested. Thanks to it cards graded on the same day do not all come back on one day.

At the first start after this change the app once spreads due dates that are already saved (more strongly, by +/-25%), and saves `rozproszono: 1`, so it does not do it again. New cards, overdue cards and cards closer than 3 days stay untouched.

### "Hard words" mode (training)

The button is at the bottom of **Menu > Progress**, with the number of available cards; when there is no card with a mistake, it is disabled with the label "No hard words".

Training takes cards (both directions) with at least one mistake, the ones with most mistakes first. **A grade in training does not change the card state or the due date** - it is only practice. Points, combo, the daily goal, the streak and the day history still count.

### Undoing a grade

You undo with **a double tap on the card** (the second within 280 ms). The first tap works at once (reveals) and does not wait for a second one. While the snapshot is valid, the top of the menu also has "Undo last grade", and the screen reader has a hidden button on the card. Undo brings back exactly the previous state (the card, the skipped list, total points, the streak, the day counter, combo, history) and shows the card in the same reveal state it had. The snapshot is dropped after the next grade, after leaving the session and after the app starts. When there is nothing to undo, nothing happens.

### Decks (Menu > Settings)

The **Decks** part of Settings lists decks in the order they were added, with the number of words, the number of known words and the switch "study this deck". A turned off deck leaves study (one filter in the engine, the same one that filters skipped words), but its progress stays untouched in the save, so turning it on gives everything back at the same place in the schedule. All decks are on by default, so with one deck nothing changes.

A new deck is added with "Add deck" here or Menu > Add word > **Paste a list**: the same "Add words" sheet (a pasted list or a .json or .txt file), which has the field **Deck name** (by default the name from the file or "Pasted YYYY-MM-DD"). The "Remove" button deletes the words of the deck **together with their progress**, after a confirmation that says how many words and cards will be lost.

The list of turned off decks lives in the settings as the optional field `wylaczoneTalie`. `SAVE_VERSION` stays 1, and a save without this field loads with no change (all decks on).

### The menu

The menu (the button in the top corner, outside study) is one short page that fits a 375x667 screen with no scrolling. At the top, only when they have something to say: the banners (a new version, a backup to make) and "Undo last grade". Then the main button **Add word** and four rows with a short value and a chevron: **Words** (words in study), **Google Sheet** ("synced 12:04", "not connected", "N waiting" or "error"), **Progress** (the streak) and **Settings** (the daily goal). Under them smaller rows: **Backup** (today, N days ago or never), **How to learn**, **Gestures** and **Offline** (ready or not). Every row opens its own full screen page with **‹ Menu** (back) on the left and the close on the right.

- **Words**: the whole deck, one line per word (the English word, the translation and a small "sheet" mark for words the Google Sheet has), 100 lines at a time with "Show more" (scrolling near the end loads the next page by itself), search in English and Polish (case and Polish letters do not matter), the counter "showing 100 of 2981" under the list, and two views: **In study N** and **Removed N**. A tap on a word opens its actions at the bottom, with the level and the EN card state (new / learning / review in N days / mastered): **Already know** (only for a new card, a check in about 45 days without going into a session), **Reset progress** (both directions, after a confirmation), **Add photo** or **Remove photo**, **Report error** and the red **Remove** (one tap, the word leaves study and the list for good, like the trash in study, and stays out also after loading a new version of the deck; with the sheet connected it says "Remove (also from the sheet)"). In "Removed" a word has **Restore**, which gives it back to study without losing progress. A tap outside the panel closes it. Under the list, **Reported errors** (when there are some): the list, "Copy list" (JSON to the clipboard, and when the clipboard is not available, a selected text to copy) and "Clear".
- **Add word**: the fields English, Polish and Sentence (optional), and **Add** at the bottom. Return in English goes to Polish, in the other fields it adds the word. A new word goes to the deck "My words" (with the sheet connected to "Google Sheet", and to the sheet too); a built-in word you add only comes into study at once. **Paste a list** opens adding a pasted list or a file.
- **Progress**: the stats (below) and, at the bottom, the hard words training.
- **Settings**: the daily goal, the speaking card hint, sounds, speaking after reveal, speaking cards and the habit anchor, then **Decks** and **Sources and license**.
- **Backup**: the date of the last backup, **Save backup** and **Load backup**.
- **Offline**: whether the app works without internet, the version, saved files, persistent storage and "Check for update".

### Stats (Menu > Progress)

- the stats start with a few short sentences ("You know 412 of 2981 words, 62 solid.", "This week 340 cards.", "Longest streak: 13 days.", "You usually answer in 2.5 s."), and the whole table of numbers is under the expandable **Details**,
- a heatmap of the last 30 days: columns are weekdays, 5 intensity levels, the date and the number of cards in the tooltip, and a summary under the grid ("today N cards · best day · study days"),
- "Solid words": EN cards with a stability of at least 30 days (the lighter part of the deck bar grows from them), "Mastered": at least 21 days, and "Skipped": how many words are removed from study,
- a deck finish forecast from the pace of new words in the last 14 days ("At this pace: around 15 February 2027 (413 days)."); without data it says "No pace data."

## Code

```text
src/                   # the app, Vite builds dist/ from it
├─ index.html, main.js, styles.css
├─ public/             # manifest.webmanifest and icon-*.png (copied as they are)
├─ components/         # Svelte components (only the view)
├─ app.svelte.js       # app control: study, home screen, menu, decks, backup, offline
├─ ui.svelte.js        # view state (runes)
├─ study.js            # study logic: session, daily limits, review cap, catch-up, streak, stats
├─ storage.js          # progress in localStorage and the backup file
├─ database.js         # deck and collision index in IndexedDB
├─ collisions.js       # index of similar words (interference)
├─ words.js            # word import: pasted text, JSON, merging
├─ grading.js          # grading a card, taking cards off a session
├─ text.js             # UI texts and text helpers
└─ speech.js, haptics.js     # pronunciation (Web Speech) and vibration on iOS
lib/fsrs.mjs           # FSRS-6 review algorithm (shared with magic-mini-english)
*.test.mjs             # unit tests (node --test), tests.mjs imports all of them
browser-tests.mjs      # the whole app in headless Chrome through CDP
live-tests.mjs         # the deployed app on GitHub Pages
build.mjs              # Vite build + dist/sw.js with VERSION (a content hash)
server.mjs             # static server for dist/ on 127.0.0.1:4200
deploy.sh              # build and push dist/ to the gh-pages branch
vite.config.js         # root src/, base /magic-mini-fiszki/
tools/icon.svg         # the app icon (a white card with a gold lightning bolt on violet-pink)
tools/icons.mjs        # makes the PNG icons from icon.svg with headless Chrome
data/example.json      # a few words for a manual test
talie/                 # word decks (JSON outside the repo), talie/zrodla/ - how the Oxford deck was made
```

The domain logic (`study.js`, `storage.js`, `words.js`, `collisions.js`, `grading.js`, `text.js`) is plain JS without DOM and without timers, tested in Node. Svelte is only the view layer.

Saved data keeps the Polish field names of the old version (for example `karty`, `ustawienia.noweDziennie`, a word's `pl` and `zdanie`), because this is the format stored on the phone and in the deck and backup files. Names in code are English.

## Build and tests

First `npm install` (once). Commands from the project folder:

```text
npm start                 # build and server: http://127.0.0.1:4200/magic-mini-fiszki/
npm run dev               # Vite dev server (no service worker): http://127.0.0.1:4300/magic-mini-fiszki/
npm run build             # src/ + lib/fsrs.mjs -> dist/ (+ dist/sw.js, dist/.nojekyll)
npm test                  # logic and algorithm tests; from the folder above: node --test magic-mini-fiszki/
npm run test:browser      # build and the whole app in headless Chrome (swipes, grade buttons, decks, offline, engine)
npm run test:live         # the deployed app on GitHub Pages: install, deck import, grade, offline
npm run icons             # only when the icons change, the PNGs are in src/public/
```

Browser tests drive real Chrome through CDP (touch, not clicking in the DOM), so they catch what unit tests do not see: an overlay covering the card, a swipe below the threshold, sideways scrolling.

- `browser-tests.mjs` needs the built `dist/` (`npm run build`) and the deck `talie/oxford3000.json` (engine scenarios need a big deck; the deck stays outside the repo). The unit tests for collisions also read this deck,
- `live-tests.mjs` checks what really is on Pages, so run it after `bash deploy.sh`,
- variables: `CHROME` (another browser path), `MMF_DECK` (another deck), `MMF_WORK_DIR` (folder for the Chrome profile and screenshots; `%TEMP%/mmf-tests` by default, it must be short, otherwise Chrome does not create CacheStorage), `MMF_PROFILE` (another Chrome profile folder), `MMF_URL` (another address for the live test).

## Local test

```text
npm start
```

- <http://127.0.0.1:4200/magic-mini-fiszki/> (the root address redirects there; the folder is the same as on GitHub Pages, so offline mode works)
- example words: `data/example.json` (Add words > Load from file)
- Chrome DevTools > Application: Service Workers, Cache Storage (`mmf-<version>`), IndexedDB (`mmf`), Local Storage (`mmf-v1`)
- Network > Offline and reload the page: it must load
- keyboard: space reveals, right arrow Know, left Don't know, up Almost, down Skip, `z` Already know, Escape ends study

## Deploy (GitHub Pages)

Address: **<https://magic-lewko.github.io/magic-mini-fiszki/>**

```text
bash deploy.sh
```

`deploy.sh` builds the app (it needs `node_modules`, so `npm install` first), uploads the content of `dist/` (with `.nojekyll`) to the `gh-pages` branch of the public repo `magic-lewko/magic-mini-fiszki` and waits until Pages serves the new version at the address without parameters (the CDN keeps an old file for up to 10 minutes). Open the app on the phone only after the message "Done". The `main` branch is for the source code from this folder (`dist/` is in `.gitignore`). If the repo or Pages do not exist yet, the script creates them. The login comes from Git Credential Manager.

Vite builds with `base: '/magic-mini-fiszki/'`, and the service worker is always `/magic-mini-fiszki/sw.js`, the same address as before, so the installed app updates its own registration. Every change of files gives a new `VERSION` in `sw.js`: the phone downloads it in the background and shows the banner "New version ready" on the home screen and in the menu. Pages keeps files in cache for up to 10 minutes, so a new version can arrive with a delay.

### The first update from the Polish version

The phone still runs the old version until the banner. The old app shows its own banner ("Nowa wersja gotowa"); a tap loads this version. The new service worker still accepts the old message `aktualizuj` and answers the status with the old fields, so this step works. Progress (`mmf-v1`), words (IndexedDB `mmf`) and backups stay as they are: the storage format did not change. Ready habit anchors saved in Polish (for example "po kawie") are read as their English versions. The name under the home screen icon ("Fiszki") changes only when the app is added to the home screen again. The same goes for the icon itself: iOS may keep the old icon until the app is added again. **Removing the app from the home screen deletes its data on the iPhone**, so first tap Menu > Backup > Save backup, then remove the app, add it again from Safari and use Load backup.

## Decks

### The built-in deck "English 5000"

- 5000 words from A1 to C1 in study order (level by level), made for this app: the word list, the levels, the translations and the sentences are our own, so the deck is in the repo and in the app (`dist/deck.json`). Nothing comes from a published word list.
- **Only the words worth learning are studied: 3256 of them.** The basic levels A1 and A2 are out of study (no new cards, no reviews, not in the goal, the seasons or the stats), except about a hundred tricky A2 words a Polish speaker gets wrong: false friends (actually, chef, billion, recipe), pairs that are easy to mix up (rise/raise, rob/steal, desert/dessert, whether), nouns without a plural (advice, news, furniture) and words with a second meaning (coach, patient, match). The list is in `src/tricky.js`. The basic words stay in the deck and in the word list, and their progress stays in the save, so nothing is lost. Own words (other decks) of any level are always studied.
- A word with different meanings (get, run, take, in...) has the field `znaczenia`: 2-4 meanings, each with its own sentence and translation. Its card shows one sentence on the front, with the word underlined, so it is clear which meaning is asked; the meaning changes with each review. After revealing, the card lists all meanings with sentences. Other words show the translation and one sentence.
- **Menu > Settings > Decks > Reload words** (and **Load words** on an empty app) downloads the deck and starts from zero: all decks and all progress (cards, history, streak, points) are reset, settings and removed words stay. The state from before goes to `mmf-v1-przed-wczytaniem`. The deck is not in the service worker cache, so an update does not download it again; after loading it lives in IndexedDB and works offline.
- `deck/list/*.tsv`: the words by level (`word<TAB>parts of speech`), `deck/chunks/` the first 5000 split into chunks of 250, `deck/parts/NN.json` the content of each chunk. `node deck/chunks.mjs check NN` checks a part, `node deck/build.mjs` builds `src/public/deck.json` (it stops on errors). A fix of a word: change it in `deck/parts/`, build, deploy, and in the app Reload words (this resets progress).

### The old Oxford deck

- `talie/oxford3000.json`: 2981 words from the Oxford 3000 list (A1-B2) with our own translations and sentences, after an independent review. It does not go into the built app (`gh-pages`). The raw OUP data with definitions is in `.gitignore`. Before the first push of the sources, decide whether the deck itself should be in a public repo, because the word choice and levels come from the Oxford list.
- `talie/zrodla/`: what the deck was made from and how (`dane/prepare.mjs` splits the list into packs, `dane/merge.mjs` merges translations and review fixes). The data files there keep their Polish names (`kolejnosc.json`, `wejscie-NN.json`, `wyjscie-NN.json`, `poprawki-N.json`). Add a fix of a single word to `FIXES` in `merge.mjs` and run `node dane/merge.mjs` from `talie/zrodla/`. The result goes to `talie/zrodla/dane/oxford3000.json`: copy it to `talie/` and load the deck again in the app. Progress stays.

## Installing on iPhone

1. Safari > type the address > Share > Add to Home Screen. Leave the switch "Open as Web App" (iOS 26) ON, otherwise the icon opens a normal Safari tab.
2. Always open it from the icon. Safari and the icon have separate data, progress from a Safari tab does not move to the app.
3. The first opening with internet. Wait until "offline ✓" shows in the top bar (it disappears once everything is saved; the state is in Menu > Offline).
4. Tap **Load words** (needs internet once).
5. Menu > Backup > Save backup > Save to Files (or iCloud Drive).

### How to move a file from Windows to the iPhone

- iCloud.com in the browser > iCloud Drive > upload the file. On the iPhone: Files > iCloud Drive.
- Or email it to yourself as an attachment. On the iPhone hold the attachment > Save to Files.

## Checklist before a trip (on a real iPhone)

- [ ] Menu > Offline: "Ready to work without internet ✓", saved files N/N
- [ ] airplane mode, close the app in the app switcher, open from the icon: it starts, the words are there
- [ ] in airplane mode one session, close the app and open it: points, streak and progress stayed
- [ ] leave the app to the home screen: the icon shows a badge with the number of cards for today (iOS 16.4+, only from the icon)
- [ ] vibration when tapping the card (reveal) and each grade button; a swipe on iOS does not vibrate, that is normal (Settings > Sounds & Haptics > System Haptics must be on)
- [ ] a swipe in four directions can be done with the thumb of one hand, and the direction highlight is visible before letting go
- [ ] a double tap undoes a grade, and a single tap reveals at once (without a noticeable delay)
- [ ] the home screen and the session end screen fit without scrolling (checked in Chrome at 375x667, but the iPhone has other system bars)
- [ ] 🔊 speaks English in airplane mode (if it is silent: Settings > Accessibility > Spoken Content > Voices > English, download a voice)
- [ ] moving the card with a swipe does not scroll the page and does not zoom it with a pinch
- [ ] VoiceOver sees the grade buttons even though nothing is visible on the screen
- [ ] Menu > Backup > Save backup, the file is visible in Files
- [ ] do not clear Safari data (Settings > Safari > Clear History and Website Data), it can delete progress

## On the road

- If the words disappear (an empty deck): Menu > Backup > Load backup gives back the words and progress. **Load words** gives the words back too, but it starts progress from zero.
- Menu > Backup > Load backup joins the backup with the current progress: newer reviews stay, an older file undoes nothing. The list of skipped words is the sum of both sides (if a word left study on either phone, it stays out). The state from before loading also goes to `mmf-v1-przed-wczytaniem`.
- The message "The word database does not respond": close the app in the app switcher and open it again.
- The message "Skipped N broken cards": the rest of the progress works, the raw save is in `mmf-v1-uszkodzony`.

### Rules

- Do not deploy new versions during a trip. A new version downloads in the background and turns on by itself after the app is closed, with no chance to check it before use.
- When fixing the spelling of a word in the deck, keep the old `id`. A new `id` is a new word: a duplicate without progress appears, and the old one stays in the deck.

## Word formats

1. A JSON object: `{ "nazwa": "English 5000", "zrodlo": "...", "slowa": [ { "id", "w", "pl", "poziom", "ipa", "czesci", "zdanie", "zdaniePl", "znaczenia" } ] }` (deck name, source, words; a word: id, English, Polish, level, IPA, parts of speech, sentence, Polish sentence, meanings). `znaczenia` is optional: `[ { "pl", "zdanie", "zdaniePl" } ]`, kept from two meanings.
2. A plain JSON array of words in the same shape.
3. Text, line by line: `english ; polish` or with a tab, optionally then `; sentence ; Polish sentence`. Empty lines and lines starting with `#` are skipped.

`w` and `pl` are required. `id` is `w` by default and is case sensitive ("May" and "may" are two words). The deck name is "Pasted YYYY-MM-DD" by default. On a new import new words go to the end of the study order, existing ones get new content (fields missing in the import stay), and progress is never deleted.

## Where the data is and how to get it back

The storage keys and field names are the same as in the Polish version, so an update does not lose anything.

- `mmf-v1` (localStorage): progress in a compact form, saved after every grade. The format still has `wersja: 1`: newer fields (`historia`, `zgloszenia`, `pominiete`, `rozproszono`, `nadrabianie`, `dzis.powtorki`, extra streak fields, settings `celDzienny`, `podpowiedzMowienie`, `maksPowtorekDziennie`, `samouczekGestow`, `wylaczoneTalie`) are optional, so a save from an older version of the app loads with no change, and a missing field gives a default value. The field `exp` stayed in the save under its old name and means "total points": the app does not show it, but does not delete it. The field `punktyTygodnia` from an older save is simply ignored. A card has 9 numbers, and two more (the "Know" in a row counter and the leech panel counter) are added only when they are not zero. `historia` is `{ "YYYY-MM-DD": { oceny, nowe, exp, sekundy, tempo, czasy } }` (grades, new cards, points, seconds, median answer time, raw times), trimmed at save to the last 180 days; `tempo` is the median of the day's answer times, and raw `czasy` (at most 200) stay only for today. `pominiete` is `{ "word id": "YYYY-MM-DD" }`, and `rozproszono: 1` means the one-time spread of due dates already happened.
- `mmf-v1-poprzedni`: a copy of progress from the start of the day; when `mmf-v1` is broken as a whole, the app comes back from it by itself, and puts the broken text into `mmf-v1-uszkodzony`. A single broken card is only skipped.
- `mmf-v1-przed-wczytaniem`: progress from before loading a backup from a file
- IndexedDB `mmf` / `dane` / `talia`: the words (the record `{ wersja, slowa, talie }`), `kolizje`: the collision index
- the file `flashcards-backup-YYYY-MM-DD.json` (older ones: `fiszki-kopia-YYYY-MM-DD.json`, the same format `mmf-kopia`): words and progress; Menu > Backup > Load backup restores everything on a new phone, and on a used one joins it with the saved progress
