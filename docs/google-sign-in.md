# Backup by signing in with a Google email (version 5)

Goal: pick your Google email in the app, and it makes its own backup sheet and keeps it up to date. Sign in with the same email on a new phone and the entries come back. The sheet address (a script inside your own sheet) stays as a second option.

## How it works
- `SignIn.java` opens Google's list of emails, then asks Google for one permission, `drive.file`: only files that this app made. Google puts it in its lowest group, "non-sensitive" ([scopes](https://developers.google.com/workspace/sheets/api/scopes)).
- `Google.java` uses the Drive and Sheets web addresses directly. It answers the same four requests as the sheet script (hello, index, push, pull), so `Sync.java` treats both ways alike.
- Google gives a pass that lasts about an hour. The background job asks for a new one without showing a screen. When Google wants the person again, the app shows "Sign in again".

## Never two sheets, never an overwritten one
1. After sign-in the app first lists the sheets it made in that Drive. It uses the oldest.
2. It makes a sheet only when that list is complete and empty. If Google does not answer, nothing is made.
3. A sheet in the Drive bin is reported, and no new one is made beside it.
4. A phone with no entries takes the sheet's entries at once. A phone that has entries adds its own to the sheet and asks before it takes any.
5. One push is one request that Google applies as a whole or not at all. Rows are found by their ID, so sending twice adds nothing.

## Setting up Google (once, by whoever builds the app)
Google only answers apps it knows: package name plus the SHA-1 of the signing key. No secret goes into the app, and it needs no rebuild afterwards.

1. Make a project in the [Google Cloud console](https://console.cloud.google.com/) and [turn on the Drive and Sheets APIs](https://console.cloud.google.com/flows/enableapi?apiid=drive.googleapis.com,sheets.googleapis.com).
2. In [Google Auth platform](https://console.cloud.google.com/auth/overview), choose Get started. Audience: External.
3. In [Clients](https://console.cloud.google.com/auth/clients), create a client of type Android with package `app.myexpenses` and the SHA-1 of your key (`apksigner verify --print-certs out/my-expenses.apk`).
4. In [Audience](https://console.cloud.google.com/auth/audience), choose Publish app. In "Testing", Google ends every sign-in [after 7 days](https://support.google.com/cloud/answer/15549945).

A phone sees the sheet from an earlier phone because both use the same project. Keep the project, and never call `revokeAccess`. Google deletes a client that nobody has used [for six months](https://support.google.com/cloud/answer/15549257).

## When Google refuses
Google closes its screen as "cancelled" and puts the reason in the answer that comes back, for example `[8] UNREGISTERED_ON_API_CONSOLE` ([seen in another app](https://github.com/apoorvdarshan/fud-ai/issues/649)). Version 5 looked only at "cancelled" and said that no email was chosen. Since version 6 the app reads the reason and shows it with Google's number: 10 and "unregistered" mean the setup above, 8 mostly too, 7 is the network.

## Checked and not checked
Checked on an emulator, against a stand-in for Drive and Sheets (`test/google-api.js`): everything above. The requests are also compared with Google's published description of the Sheets API when `SCHEMAS` is set. On an emulator with Google's own services, the app opens the phone's real account list, and Google answers that the app is not registered yet, which the app reports in plain words. Not checked: a real Google account, so also not that a second phone finds the sheet there. Google's documents do not say it in one sentence; [an rclone test](https://forum.rclone.org/t/google-drive-changing-client-id-and-scope-drive-file-write-access/6693) shows that access goes with the project.
