# Offline expense app (Android) implementation plan

**Goal:** an installed Android app that keeps expenses on the phone and copies changes to the user's own Google Sheet when online, with restore.
**Architecture:** no third-party libraries (since version 5 only Google's sign-in library, see `google-sign-in.md`). Java shell: SQLite store, JobScheduler backup, one WebView screen from bundled assets. Sheet side: a script inside the user's sheet (doPost). Built with aapt2 + javac + d8 + apksigner (`build.sh`).

## Constraints
- minSdk 26, targetSdk 34. Permissions: INTERNET, ACCESS_NETWORK_STATE, RECEIVE_BOOT_COMPLETED only.
- Amounts are whole thousandths. Backup file format stays `my-expenses-backup` v1, same ids as the first version.
- A change is saved in SQLite before the screen says saved. It counts as backed up only when the sheet names its id in the reply.
- The sheet row is found by id, newer `u` wins, deletes are marked rows. Phone to sheet only; restore is asked for by the user and never removes phone-only expenses.
- Only https on script.google.com and googleusercontent.com is contacted.

## Protocol (POST JSON to /exec, key in body)
- expense `{id,a,c,n,d,u,x}` where x=1 means deleted.
- `hello` -> `{ok,count}`; `push {rows,settings?}` -> `{ok,saved:[id]}`; `index` -> `{ok,ids:{id:u}}`; `pull {from}` -> `{ok,rows,next,settings}`.
- errors `{ok:false,error:"key"|"busy"|"bad"}`.

## Review focus (each has a test)
1. Reply lost after the sheet wrote the rows: resend makes no duplicate.
2. Expense edited while its older version is being sent: stays waiting.
3. Row removed or sheet emptied by hand: daily check sends it again.
4. Notes like `=1+1`, `007`, `3/4`: stay as typed.
5. Link replaced, wrong key, or Google's sign-in page returned as HTML: clear message, nothing marked as backed up.

## Tasks
- [x] 1 `sheet/Code.gs`, tested in Node against a fake sheet (`test/sheet.test.js`)
- [x] 2 `Store.java`: `load() save(JSONArray) pending(int) ack(id,ver) resendMissing(ids) preview/applyRestore(rows)`
- [x] 3 `Sync.java`: `run(Store, Http, boolean full)`, `Link.parse(String)`; tested against the real Code.gs behind a local server that redirects like Google does
- [x] 4 `BackupJob.java`, `MainActivity.java`, manifest, build and signing
- [x] 5 `assets/index.html`, tested in Chromium at phone size
- [x] 6 run the built app on an Android emulator: offline use, backup while closed, restore after reinstall
