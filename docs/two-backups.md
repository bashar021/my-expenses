# Three places: this phone, Google Drive, Google Sheet

Version 8. The phone always has the main copy. The person can add a backup file in Google Drive, a Google Sheet, or both, and each keeps itself up to date.

## How it works
- `Way` names the two backups, `SHEET` and `FILE`. Each has its own connection, its own column in the table `item` with the last version it confirmed (`acked`, `filed`), its own last time and problem, its own jobs and its own lock. So one that fails or is slow neither holds up the other nor counts as finished because the other is.
- A change is sent to both. Restoring from one also sends what came back to the other.
- When an entry differs, the newer version wins, as before.
- The settings screen shows each place as On, Off or Stopped, with its own last backup and what to do. The line on the main screen says which one is behind.
- Disconnecting one leaves the other alone.

## Update from version 7
Version 7 had one backup, a sheet or a file. The database goes from version 2 to 3 in one step: a file moves to its own place with everything it had confirmed, a sheet stays where it was. Nothing has to be connected again and nothing is sent twice.

## Limits
- Drive needs one tap from the person the first time. After that Android decides the exact moment: usually soon after a change, later when the phone saves battery or has no internet, and the app checks everything once a day.
- For the file, the app knows that the Drive app took it, not that the upload to Google is finished.

## Checked
The screens and the try-out page (`test/ui.js`, `test/try.js`), the update from version 7 with a backup file and a waiting change, and the part `file` of `test/phone.js` on an Android 11 emulator. Not finished: the parts `both`, `bothclosed` and `bothnew`. The first run of `both` stopped at a wrong count in the test itself: a deleted entry is a crossed-out row in the sheet, and the file may hold an entry from another phone.
