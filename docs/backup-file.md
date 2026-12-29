# Backup file in Google Drive, without registering the app

Version 7. Google sign-in needs a one-time registration of the app with Google. This way needs none: the person picks one file in Android's own file screen, and the app keeps that file up to date.

## How it works
- **Make a backup file** uses Android's `ACTION_CREATE_DOCUMENT`, **Use the backup file I already have** uses `ACTION_OPEN_DOCUMENT`. The app takes [lasting access](https://developer.android.com/training/data-storage/shared/documents-files#persist-permissions) to that one file. Android keeps this access, also after a restart. It sees no other file.
- The Drive app does the uploading. The app never talks to Google itself here.
- It uses the same code as the sheets (`Sync`, `BackupJob`), with its own queue and jobs since version 8, so both can be on ([more](two-backups.md)). `FileBackup` answers the same three questions as a sheet: index, pull and push.
- The file has the same format as **Save backup file**, with deleted entries kept apart in `gone`.

## Rules that protect the backup
- A file can only be replaced as a whole. What the file has and the phone does not is always kept, so a new or empty phone cannot clear it.
- Before each write, the full new contents are saved on the phone (`backup-copy.json`). A file that comes out empty or cut short is written again from that copy.
- Entries count as backed up only after the file was read back and is the same.
- A file that is not a whole backup from this app is refused and not changed.
- Places on the phone itself (Downloads, internal storage) are refused, because they are lost with the phone.
- If the file is gone, the app may no longer use it, or the Drive app is missing, the backup stops, says so and offers to choose or make a file. Entries stay on the phone.
- If the phone is lost at the very moment of a bad write, Google Drive [keeps earlier versions](https://support.google.com/drive/answer/2409045) of a file for a while.

## Not certain
- Google does not document how the Drive app treats these writes. [Another project](https://github.com/mauriciabad/cucuto/pull/212) reports that Drive refuses the write mode `wt` and accepts `rwt`, so the app tries both, then `w` with the rest of an old, longer text covered by spaces.
- The app can only tell that the Drive app took the file, not that the upload to Google is finished. Drive may wait, for example for Wi-Fi.
- A file in Drive's bin may still accept writes. Not known.

## Checked
On an Android 11 emulator with a practice Drive (`test/cloud`): first backup, automatic backup, writes that are cut short, empty, lost or late, a file changed by another phone, a new phone, a phone with entries of its own, a wrong file, a deleted file, saving while the app is closed, and saving after a phone restart without opening the app (`file` to `restarted` in `test/phone.js`). Not checked: the real Drive app with a real account.
