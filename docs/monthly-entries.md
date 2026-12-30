# Monthly entries, even keys and Settings (version 11)

Goal: keys of the same size in the number pad, a better Settings screen, and entries that repeat every month, such as salary, EMI and rent.

**Monthly entries**
- A rule is kept in the settings under `monthly`: `{id, t (e, i or m), a, c, n, k, k2, day, from, off}`. It goes to the sheet and the backup file with the other settings. The sheet script needs no change.
- `Store.fill` adds what is due. It runs when the app opens and before every sync, so the daily background sync adds entries too when a sheet is connected. Without a sheet, the entry is added with its right date the next time the app is opened.
- The id of an added entry is `m-RULE-YEARMONTH`. A month can therefore never be added twice: not after a restart, not on a second phone, not after a restore, and not after the person deleted that entry.
- Its change time is the start of its due day, so a change made by hand is always newer.
- Days 29 to 31 fall on the last day of a shorter month.
- At most 24 missed months are added.
- Changing, pausing or removing a rule never touches entries that are already there. Starting again, or choosing another day, counts from today and fills in nothing from before.
- `test/bridge.js` and `try/phone.js` hold the same rules in JavaScript, for the screen tests and the try-out page.

**Number pad**: four equal columns and rows. The date and account keys show a small picture above their text so that they fit the same size.

**Settings**: one short list with the current state on every row. The Google Sheet steps, the budget and the currency each have their own page. The phone's back key returns to the list first.
