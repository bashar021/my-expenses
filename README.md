<div align="center">

# My expenses

**A small, fast expense tracker for Android that works offline and backs up to your own Google Sheet.**

![Platform: Android 8.0+](https://img.shields.io/badge/platform-Android%208.0%2B-0b4f43)
![Version 1.4](https://img.shields.io/badge/version-1.4-0b4f43)
![APK size: about 80 KB](https://img.shields.io/badge/APK-about%2080%20KB-0b4f43)
![No third-party libraries](https://img.shields.io/badge/libraries-none-0b4f43)

<img src="docs/screenshots/home.png" width="240" alt="Home screen: spent, income and money left this month, with spending by category">
<img src="docs/screenshots/add-expense.png" width="240" alt="Add expense screen with a number pad and category pictures">
<img src="docs/screenshots/charts.png" width="240" alt="Charts screen comparing income and expenses over six months">

</div>

## Contents

[Features](#features) · [Screenshots](#screenshots) · [Project status](#project-status) · [Build and install](#build-and-install) · [Set up the backup](#set-up-the-google-sheet-backup) · [How it works](#how-it-works) · [Privacy](#privacy-and-security) · [Development](#development)

## Features

- **Quick to use.** Type an amount, pick a category, save. The last category and account are already chosen, and you can undo.
- **Works offline.** Every entry is saved on the phone first. No internet is needed to use the app.
- **Backs up to your own sheet.** Changes go to a Google Sheet that you own when the phone is online, even when the app is closed.
- **Restore.** Bring your entries back from the sheet, or save and open a backup file.
- **Several accounts.** Keep a balance for each bank account and for cash, and move money between them.
- **Savings goals.** Set money aside for something, then spend it when you have enough.
- **Income and charts.** Compare income with expenses over 1, 6 or 12 months, and see where the money went.
- **Monthly budget, your own categories, search, and a dark theme.**

You type account balances in yourself. The app does not connect to any bank.

## Screenshots

| Accounts | Savings goals | Backup and settings | Dark theme |
|:---:|:---:|:---:|:---:|
| <img src="docs/screenshots/accounts.png" width="200" alt="Accounts screen with two banks and cash"> | <img src="docs/screenshots/savings.png" width="200" alt="Savings screen with two goals and their progress"> | <img src="docs/screenshots/backup.png" width="200" alt="Settings screen with Google Sheet backup and backup file"> | <img src="docs/screenshots/home-dark.png" width="200" alt="Home screen in the dark theme"> |

<sub>These are the app's real screens, captured in a browser with the [try-out page](#try-it-in-a-browser). The entries are made up, and the backup shown went to its practice sheet.</sub>

## Project status

This is an early version. Please read this before you rely on it.

| Area | Status |
|---|---|
| Screens, sheet script and try-out page | Automated tests pass |
| Saving, background backup and restore | Tested on an Android 11 emulator against a stand-in for Google Sheets |
| Backup to a real Google Sheet | **Not tested yet** |
| Installing on a real phone | **Known problem:** on one phone, installation got stuck on "Installing". The cause has not been found |
| Backup after the phone restarts | Not tested yet |

Until the backup has been tested with a real sheet, save a backup file now and then from **Settings → Save backup file**.

## Build and install

There is no ready-made download yet, so you build the app yourself. The build is one shell script and does not use Gradle.

**You need**

- Linux with `bash`, `zip` and JDK 21
- Android SDK Build-Tools 34 and Platform 34
- [D8, from r8 8.9.35](https://storage.googleapis.com/r8-releases/raw/8.9.35/r8lib.jar)

**1. Create a signing key (once)**

```bash
mkdir -p ~/my-expenses-key
(umask 077; openssl rand -hex 16 > ~/my-expenses-key/password.txt)
keytool -genkeypair -storetype PKCS12 -keystore ~/my-expenses-key/release.p12 \
  -storepass:file ~/my-expenses-key/password.txt -alias release \
  -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=My expenses"
```

Keep this folder private and backed up. Android accepts an update only if it is signed with the same key.

**2. Build**

```bash
export PATH="$ANDROID_HOME/build-tools/34.0.0:$PATH"
export SDK="$ANDROID_HOME/platforms/android-34/android.jar"
export D8=/path/to/r8lib.jar
export KEYS=~/my-expenses-key
./build.sh
```

If your JDK is not in `/usr/lib/jvm/java-21-openjdk-amd64`, set `JAVA_HOME` too. The app is written to `out/my-expenses.apk`.

**3. Install**

```bash
adb install out/my-expenses.apk
```

You can also copy the file to the phone and open it there.

## Set up the Google Sheet backup

You do this once, on a computer. The backup is optional.

1. Open [sheets.new](https://sheets.new) with your personal Google account.
2. Choose **Extensions → Apps Script**. Replace what is there with [`sheet/Code.gs`](sheet/Code.gs) and save.
3. Choose **Deploy → New deployment**, type **Web app**. Set *Execute as* to **Me** and *Who has access* to **Anyone**. Deploy, and allow access.
4. Open the web app link in a new tab. The page says your sheet is ready.
5. In the sheet, open the **Connect** tab and paste the link in the yellow box. A code appears below it.
6. In the app, open **Settings**, paste the code and tap **Connect**.

> [!IMPORTANT]
> Keep the connection code private. Anyone who has it can read and change your backup.

## How it works

```mermaid
flowchart LR
    UI["App screens<br/>(WebView, bundled files)"] --> DB[("SQLite<br/>on the phone")]
    DB --> JOB["Background job<br/>runs when online"]
    JOB -- "HTTPS" --> GS["Script in<br/>your Google Sheet"]
    GS -. "restore, when you ask" .-> DB
```

- **The phone holds the main copy.** The screen says "saved" only after the entry is in the database.
- **An entry counts as backed up only when the sheet confirms it.** If a reply is lost, sending again does not create a duplicate.
- **A daily check** finds rows missing from the sheet and sends them again.
- **Backup goes one way.** Editing the sheet does not change the app.

The design notes have the details: [plan and sync protocol](docs/plan.md), [accounts, savings, income and charts](docs/accounts-and-savings.md), and [the version 4 redesign](docs/redesign.md).

## Privacy and security

- No accounts, ads, analytics or tracking.
- Entries stay on your phone and, if you connect one, in your own Google Sheet.
- The app only contacts `script.google.com` and `script.googleusercontent.com`, over HTTPS.
- It asks for three permissions: internet, network state, and running after a restart (for the backup).

## Development

```
app/       Android app: Java code, resources and the screens (assets/index.html)
sheet/     Script that runs inside the Google Sheet
try/       Try-out page: the same screens in a browser, with a pretend phone and sheet
test/      Automated tests
docs/      Design notes and screenshots
build.sh   Builds and signs the app
VERSION    Version number; raise it for every release
```

### Try it in a browser

You can use the screens without a phone. This needs Python 3.

```bash
./try/build.sh
python3 -m http.server 8000 --directory build/try
```

Open <http://localhost:8000>. What you enter stays in that browser, and nothing goes to Google.

### Run the tests

This needs Node.js. The browser tests also need Playwright.

```bash
npm install --no-save playwright && npx playwright install chromium

node --test test/sheet.test.js            # sheet script
node test/ui.js                           # app screens
./try/build.sh && node test/try.js        # try-out page
```

To test on an Android emulator, start the stand-in for Google Sheets in one terminal with `node test/server.js`. Then, in another:

```bash
TEST=1 ./build.sh && adb install out/test.apk
node test/phone.js
```

Use an Android 11 (API 30) image if your computer has no hardware virtualization. Before a release, also run `node test/phone.js upgrade OLD.apk NEW.apk` with two test builds.

## Credits

- [Space Grotesk](https://github.com/floriankarsten/space-grotesk) font, under the [SIL Open Font License](app/assets/num-LICENSE.txt)
- [Lucide](https://lucide.dev) icons, under the [ISC License](app/assets/icons-LICENSE.txt)
