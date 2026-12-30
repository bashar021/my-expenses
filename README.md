<div align="center">

# My expenses

**A small, fast expense tracker for Android that works offline and backs up to your own Google Sheet.**

![Platform: Android 8.0+](https://img.shields.io/badge/platform-Android%208.0%2B-0b4f43)
![Version 1.13](https://img.shields.io/badge/version-1.13-0b4f43)
![APK size: about 250 KB](https://img.shields.io/badge/APK-about%20250%20KB-0b4f43)
![Libraries: only Google sign-in](https://img.shields.io/badge/libraries-only%20Google%20sign--in-0b4f43)

<img src="docs/screenshots/home.png" width="240" alt="Home screen: spent, income and money left this month, with spending by category">
<img src="docs/screenshots/add-expense.png" width="240" alt="Add expense screen with category pictures, and a number pad with keys for the date and the account">
<img src="docs/screenshots/insights.png" width="240" alt="Insights screen: what is safe to spend each day, how it is worked out, and things worth a look">

</div>

## Contents

[Features](#features) · [Screenshots](#screenshots) · [Project status](#project-status) · [Build and install](#build-and-install) · [Set up the backup](#set-up-the-backup) · [How it works](#how-it-works) · [Privacy](#privacy-and-security) · [Development](#development)

## Features

- **Quick to use.** Type an amount, pick a category, save. The last category and account are already chosen, and you can undo.
- **Everything in the number pad.** One key opens a calendar and one picks the account. Both show the current choice.
- **Insights, without AI.** See what is safe to spend each day, get early warnings, and spot missing, repeated or changed bills. Each month has a summary, and a “what if” slider shows what spending less would do. It is all worked out on the phone.
- **Monthly entries.** Set up salary, rent or EMI once, and the app adds the entry on its day every month. A month that was missed is added later with the right date, and never twice.
- **Reminders.** A notification the day before a bill, when you spend too fast, and when nothing was added for a few days. Each has its own switch, and they work without internet and when the app is closed.
- **Your own categories.** Add, rename, join or remove them where you pick them, each with a picture and a colour.
- **Works offline.** Every entry is saved on the phone first. No internet is needed to use the app.
- **Syncs with your Google Sheet by itself.** Soon after every change, when internet returns, and once a day, also when the app is closed. The app shows the last sync, what is waiting and any problem.
- **Every setup step is in the app.** One button sends the steps and the script link to your computer.
- **Easy to change phones.** Paste the same code on the new phone and your entries come back.
- **Extra copy.** Save a backup file by hand and open it again at any time.
- **Several accounts.** Keep a balance for each bank account and for cash, and move money between them.
- **Savings goals.** Set money aside for something, then spend it when you have enough. Give a goal a date, and the app says how much to put aside each month and whether that fits.
- **Suggestions while you add.** One tap repeats what you add often, and the note suggests the right category.
- **Income and charts.** Compare income with expenses over 1, 6 or 12 months, and see where the money went.
- **Monthly budget, search, and a dark theme.**

You type account balances in yourself. The app does not connect to any bank.

## Screenshots

| Accounts | Savings goals | Connect a sheet | Syncing | Dark theme |
|:---:|:---:|:---:|:---:|:---:|
| <img src="docs/screenshots/accounts.png" width="160" alt="Accounts screen with two banks and cash"> | <img src="docs/screenshots/savings.png" width="160" alt="Savings screen with two goals and their progress"> | <img src="docs/screenshots/sign-in.png" width="160" alt="Google Sheet page with the steps to connect"> | <img src="docs/screenshots/backup.png" width="160" alt="Google Sheet page when connected, with the last sync time"> | <img src="docs/screenshots/home-dark.png" width="160" alt="Home screen in the dark theme"> |

<sub>These are the app's real screens, captured in a browser with the [try-out page](#try-it-in-a-browser). The entries are made up, and the backup shown went to its practice sheet.</sub>

| What if I spend less? | Charts | Monthly entries |
|:---:|:---:|:---:|
| <img src="docs/screenshots/what-if.png" width="200" alt="Slider for spending less on a category, and when a goal would be reached"> | <img src="docs/screenshots/charts.png" width="200" alt="Charts screen with income, expenses and spending by day"> | <img src="docs/screenshots/monthly.png" width="200" alt="Monthly entries with salary, rent and EMI, and the total in and out each month"> |

| Settings | Reminders | Choose the date | New category |
|:---:|:---:|:---:|:---:|
| <img src="docs/screenshots/settings.png" width="200" alt="Settings screen with the Google Sheet, monthly entries, budget, currency, reminders and backup file"> | <img src="docs/screenshots/reminders.png" width="200" alt="Reminders page with a switch for bills, spending and quiet days, and the next reminders"> | <img src="docs/screenshots/choose-date.png" width="200" alt="Calendar opened from the number pad, with Today and Yesterday buttons"> | <img src="docs/screenshots/new-category.png" width="200" alt="New category screen with a name, ten colours and a grid of pictures"> |

## Project status

This is an early version. Please read this before you rely on it.

| Area | Status |
|---|---|
| Screens, sheet script and try-out page | Automated tests pass |
| Saving, background backup and restore | Tested on an Android 11 emulator against a stand-in for Google Sheets |
| Backup by Google email, and moving to a new phone | Tested on the same emulator against a stand-in for Google Drive and Sheets. **Not tested yet with a real Google account** |
| Backup to a real Google Sheet | **Not tested yet** |
| Installing on a real phone | Version 1.6 runs on a real phone. An earlier version got stuck on "Installing" there, and the cause has not been found |
| Backup after the phone restarts | Not tested yet |
| Reminders | Tested on an Android 11 emulator: with the app closed, after a phone restart, and after an update. **Not tested yet on a real phone or on Android 13 and newer**, where the phone asks for permission first |

Until the backup has been tested with a real sheet, save a backup file now and then from **Settings → Save backup file**.

## Build and install

There is no ready-made download yet, so you build the app yourself. The build is one shell script and does not use Gradle.

**You need**

- Linux with `bash`, `zip` and JDK 21
- Android SDK Build-Tools 34 and Platform 34
- [R8 8.9.35](https://storage.googleapis.com/r8-releases/raw/8.9.35/r8lib.jar), which also contains D8
- Internet for the first build. `libs.sh` downloads Google's sign-in library and checks every file against `libs.txt`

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
export LIBS=~/my-expenses-libs
./build.sh
```

If your JDK is not in `/usr/lib/jvm/java-21-openjdk-amd64`, set `JAVA_HOME` too. The app is written to `out/my-expenses.apk`.

**3. Install**

```bash
adb install out/my-expenses.apk
```

You can also copy the file to the phone and open it there.

## Set up the backup

The backup is optional. Without it, entries are only on the phone.

### Connect a Google Sheet

You do this once, on a computer. It needs no sign-in on the phone and no Google Cloud project. The app shows the same steps in **Settings**, and can send them to your computer.

1. Open [sheets.new](https://sheets.new) with your personal Google account.
2. Choose **Extensions → Apps Script**. Replace what is there with [`sheet/Code.gs`](sheet/Code.gs) and save.
3. Choose **Deploy → New deployment**, type **Web app**. Set *Execute as* to **Me** and *Who has access* to **Anyone**. Deploy, and allow access.
4. Open the web app link in a new tab. The page says your sheet is ready.
5. In the sheet, open the **Connect** tab and paste the link in the yellow box. A code appears below it.
6. In the app, open **Settings**, paste the code and tap **Connect**. From then on, syncing is automatic.

> [!IMPORTANT]
> Keep the connection code private. Anyone who has it can read and change your backup.

### Or: with your Google email

In the app, open **Settings**, open **Connect with a Google email instead** and pick your email. On a new phone, tap **Get my entries back** and pick the same email.

Google only lets apps sign in that it knows. If you build the app with your own key, register it once. No secret goes into the app, and you do not need to build it again.

1. Create a project in the [Google Cloud console](https://console.cloud.google.com/), then [turn on the Google Drive and Google Sheets APIs](https://console.cloud.google.com/flows/enableapi?apiid=drive.googleapis.com,sheets.googleapis.com).
2. Open [Google Auth platform](https://console.cloud.google.com/auth/overview) and choose **Get started**. Choose **External** as the audience.
3. Under **Clients**, create a client of type **Android**. The package name is `app.myexpenses`. Get the SHA-1 of your key with `apksigner verify --print-certs out/my-expenses.apk`.
4. Under **Audience**, choose **Publish app**. If you leave it in testing, Google ends every sign-in after 7 days.

The app asks for one permission, [`drive.file`](https://developers.google.com/workspace/sheets/api/scopes): it can only see files that it made itself. [How the sign-in works](docs/google-sign-in.md) has the details.

## How it works

```mermaid
flowchart LR
    UI["App screens<br/>(WebView, bundled files)"] --> DB[("SQLite<br/>on the phone")]
    DB --> JOB["Background job<br/>runs when online"]
    JOB -- "Google email" --> GD["Sheet the app made<br/>in your Google Drive"]
    JOB -- "sheet address" --> GS["Script in<br/>your Google Sheet"]
    GD -. "restore" .-> DB
    GS -. "restore" .-> DB
```

- **The phone holds the main copy.** The screen says "saved" only after the entry is in the database.
- **An entry counts as backed up only when the sheet confirms it.** If a reply is lost, sending again does not create a duplicate.
- **A daily check** finds rows missing from the sheet and sends them again.
- **One backup sheet per email.** The app looks for its earlier sheet first, and makes one only when Google confirms that there is none.
- **Backup goes one way.** Editing the sheet does not change the app.

The design notes have the details: [plan and sync protocol](docs/plan.md), [backup by Google email](docs/google-sign-in.md), [accounts, savings, income and charts](docs/accounts-and-savings.md), [the sums behind Insights](docs/insights.md), and [the screens](docs/redesign.md).

## Privacy and security

- No ads, analytics or tracking. Signing in is optional.
- Entries stay on your phone and, if you turn on the backup, in your own Google Sheet.
- The app itself only contacts Google, over HTTPS: `www.googleapis.com` and `sheets.googleapis.com` with your email, or `script.google.com` and `script.googleusercontent.com` with a sheet address. The sign-in is done by Google Play services on the phone. The app never sees your password.
- It asks for four permissions: internet, network state, running after a restart (for the backup and reminders), and notifications (only when you turn on reminders).
- It does not ask to read your SMS or other apps' notifications.

## Development

```
app/       Android app: Java code, resources and the screens (assets/index.html)
sheet/     Script that runs inside the Google Sheet
try/       Try-out page: the same screens in a browser, with a pretend phone and sheet
test/      Automated tests
docs/      Design notes and screenshots
build.sh   Builds and signs the app
libs.sh    Downloads and checks Google's sign-in library (list in libs.txt)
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
node --test test/smart.js                 # the sums behind Insights
node --test test/remind.js                # what is reminded, and when
node --test test/manifest.test.js         # no permission that phones refuse
node test/ui.js                           # app screens
node test/monthly.js                      # monthly entries, with a moving clock
node test/insights.js                     # Insights, goal dates and suggestions
./try/build.sh && node test/try.js        # try-out page
```

To test on an Android emulator, start the stand-in for Google Drive and Sheets in one terminal with `node test/server.js`. Then, in another:

```bash
TEST=1 ./build.sh && adb install out/test.apk
node test/phone.js
```

Use an Android 11 (API 30) image if your computer has no hardware virtualization. It is slow there: run `test/calm.sh` once, keep `node test/calm.js` running beside the tests, and set `SLOW=3`. Before a release, also run `node test/phone.js upgrade OLD.apk NEW.apk` with two test builds, and `node test/phone.js remind`, which sets the emulator's clock and restarts it.

## Credits

- [Space Grotesk](https://github.com/floriankarsten/space-grotesk) font, under the [SIL Open Font License](app/assets/num-LICENSE.txt)
- [Lucide](https://lucide.dev) icons, under the [ISC License](app/assets/icons-LICENSE.txt)
