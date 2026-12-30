package app.myexpenses;

import android.app.Activity;
import android.content.Intent;
import android.content.UriPermission;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The only screen. The page in assets/index.html draws it and talks to `Phone` below. */
public final class MainActivity extends Activity {
    private static final int SAVE = 1, OPEN = 2, NOTIFY = 3;
    private static final int MAX_FILE = 30_000_000;
    private static long lastGone;
    private WebView web;
    private String saving;
    /** The screen that a pressed reminder asked for. */
    private String opening = "";

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (b == null && (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) pressed(getIntent());
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setTextZoom(Math.round(100 * Math.min(1.5f, getResources().getConfiguration().fontScale)));
        web.setWebViewClient(new WebViewClient() { // the app never opens other pages inside itself
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }

            /** Android may stop the page's own process to free memory. Expenses are in storage, so just open the screen again. */
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                long now = SystemClock.elapsedRealtime();
                boolean again = lastGone != 0 && now - lastGone < 60_000;
                lastGone = now;
                if (again) finish(); else recreate(); // twice in a minute: close instead of going round and round
                return true;
            }
        });
        web.addJavascriptInterface(new Phone(), "Phone");
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
        BackupJob.daily(this);
        for (UriPermission p : getContentResolver().getPersistedUriPermissions()) { // the backup file that versions 7 and 8 kept
            try { getContentResolver().releasePersistableUriPermission(p.getUri(), Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION); } catch (SecurityException e) { /* already gone */ }
        }
    }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        pressed(i);
        send("changed", null); // the page then asks for `opening`
    }

    private synchronized void pressed(Intent i) {
        String to = i.getStringExtra("open");
        if (to != null) opening = to;
    }

    private synchronized String opening() {
        String to = opening;
        opening = "";
        return to;
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        if (code == NOTIFY) send("mayNotify", Remind.allowed(this));
    }

    @Override protected void onStart() {
        super.onStart();
        Store.changed = () -> send("changed", null);
        send("changed", null);
        BackupJob.soon(this);
    }

    @Override protected void onStop() {
        Store.changed = null;
        super.onStop();
    }

    @Override protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("window.goBack ? goBack() : false", r -> { if (!"true".equals(r)) moveTaskToBack(true); });
    }

    private void send(String what, Object data) {
        String js;
        try {
            js = "window.onPhone && onPhone(" + new JSONObject().put("what", what).put("data", data) + ")";
        } catch (JSONException e) {
            return;
        }
        runOnUiThread(() -> { if (!isDestroyed()) web.evaluateJavascript(js, null); });
    }

    @Override protected void onActivityResult(int code, int result, Intent in) {
        if (SignIn.result(this, code, result, in)) return;
        String text = saving;
        if (code == SAVE) saving = null;
        if (result != RESULT_OK || in == null || in.getData() == null) return;
        Uri uri = in.getData();
        new Thread(() -> {
            try {
                if (code == SAVE) {
                    if (text == null) throw new IOException("lost");
                    try (OutputStream o = getContentResolver().openOutputStream(uri, "wt")) { o.write(text.getBytes(StandardCharsets.UTF_8)); }
                    send("fileSaved", true);
                } else {
                    send("fileOpened", read(uri));
                }
            } catch (IOException | RuntimeException e) {
                send(code == SAVE ? "fileSaved" : "fileOpened", code == SAVE ? false : "");
            }
        }).start();
    }

    /** Google answered. `why` is empty when the app may use its own files in this person's Drive. */
    void signedIn(String email, String why) {
        if (!why.isEmpty()) { send("signedIn", why); return; }
        new Thread(() -> {
            Object r;
            try {
                JSONObject sheet = Google.findOrMake(this, email);
                Store store = Store.get(this);
                store.connect(Sync.GOOGLE + sheet.getString("id"), email);
                BackupJob.daily(this);
                r = new JSONObject().put("email", email).put("made", sheet.getBoolean("made"));
            } catch (Sync.Problem e) { r = e.code; } catch (JSONException | RuntimeException e) { r = "google"; }
            send("signedIn", r);
        }).start();
    }

    private String read(Uri uri) throws IOException {
        try (InputStream i = getContentResolver().openInputStream(uri)) {
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] b = new byte[16384];
            for (int n; (n = i.read(b)) > 0; ) {
                o.write(b, 0, n);
                if (o.size() > MAX_FILE) throw new IOException("too big");
            }
            return new String(o.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    /** What the page may ask for. Calls come in on their own thread and return only when the work is on storage. */
    private final class Phone {
        private final Store store = Store.get(MainActivity.this);

        @JavascriptInterface public String load() {
            try { JSONObject o = store.load(); if (o.getJSONArray("made").length() > 0) BackupJob.soon(MainActivity.this); return o.toString(); } catch (JSONException | RuntimeException e) { return ""; }
        }

        @JavascriptInterface public String status() {
            try { return store.status().toString(); } catch (JSONException | RuntimeException e) { return ""; }
        }

        @JavascriptInterface public boolean save(String rows) {
            try { store.save(new JSONArray(rows)); } catch (JSONException | RuntimeException e) { return false; }
            BackupJob.soon(MainActivity.this);
            return true;
        }

        @JavascriptInterface public boolean settings(String s) {
            try { store.settings(new JSONObject(s)); } catch (JSONException | RuntimeException e) { return false; }
            BackupJob.soon(MainActivity.this);
            return true;
        }

        /** The currency on screen, for the sheet's Currency column. It may be a guess, so it is not a saved setting. */
        @JavascriptInterface public void showing(String currency) {
            if (currency.matches("[A-Z]{3}") && !currency.equals(store.meta("cur"))) store.meta("cur", currency);
        }

        /** Counts, and with `apply` true also takes, the expenses of a backup file. */
        @JavascriptInterface public String addFromFile(String rows, boolean apply) {
            try {
                String r = store.merge(new JSONArray(rows), false, apply).toString();
                if (apply) BackupJob.soon(MainActivity.this);
                return r;
            } catch (JSONException | RuntimeException e) { return ""; }
        }

        @JavascriptInterface public void connect(String code) {
            String link = Sync.parse(code);
            if (link == null) { send("connected", "code"); return; }
            work("connected", () -> {
                Sync.call(link, new JSONObject().put("op", "hello"));
                store.connect(link, "");
                BackupJob.daily(MainActivity.this);
                return "";
            });
        }

        // ---------- reminders ----------
        /** The coming reminders, see Remind. The page sends them after every change. */
        @JavascriptInterface public void plan(String list) {
            try { Remind.plan(MainActivity.this, list); } catch (JSONException | RuntimeException e) { /* the old list stays */ }
        }

        @JavascriptInterface public boolean mayNotify() { return Remind.allowed(MainActivity.this); }

        /** Android 13 and newer ask the person, twice at most. Older phones allow it unless it was switched off. */
        @JavascriptInterface public void askNotify() {
            store.meta("asked", "1");
            if (Build.VERSION.SDK_INT >= 33 && !mayNotify()) runOnUiThread(() -> requestPermissions(new String[] {"android.permission.POST_NOTIFICATIONS"}, NOTIFY));
            else send("mayNotify", mayNotify());
        }

        /** The phone's own page for this app's notifications. A phone that was never asked, such as a new one, asks first. */
        @JavascriptInterface public void openNotify() {
            if (Build.VERSION.SDK_INT >= 33 && store.meta("asked").isEmpty()) { askNotify(); return; }
            Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
            runOnUiThread(() -> { try { startActivity(i); } catch (RuntimeException e) { /* a phone without this page */ } });
        }

        @JavascriptInterface public void testReminder() { Remind.show(MainActivity.this, "Reminders work", "This is how a reminder looks.", "", 1); }

        /** Which screen a pressed reminder asked for, once. */
        @JavascriptInterface public String opening() { return MainActivity.this.opening(); }

        /** Google sign-in. With an empty `email` the person picks one. */
        @JavascriptInterface public void signIn(String email) { runOnUiThread(() -> SignIn.start(MainActivity.this, email)); }

        @JavascriptInterface public void openSheet() {
            String link = store.meta("link");
            if (!link.startsWith(Sync.GOOGLE)) return;
            Uri at = Uri.parse("https://docs.google.com/spreadsheets/d/" + link.substring(Sync.GOOGLE.length()));
            runOnUiThread(() -> { try { startActivity(new Intent(Intent.ACTION_VIEW, at)); } catch (RuntimeException e) { send("notOpened", null); } });
        }

        /** Opens Android's share screen, for example to email the setup steps to a computer. */
        @JavascriptInterface public void share(String title, String text) {
            Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TEXT, text);
            runOnUiThread(() -> { try { startActivity(Intent.createChooser(i, title)); } catch (RuntimeException e) { /* nothing to share with */ } });
        }

        /** The person has read that the backup file in Google Drive has ended. */
        @JavascriptInterface public void driveSeen() { store.meta("drive", ""); }

        @JavascriptInterface public void disconnect() {
            store.connect("", "");
            BackupJob.daily(MainActivity.this);
        }

        @JavascriptInterface public void backUpNow() {
            work("backedUp", () -> {
                Sync.Problem p = Sync.run(MainActivity.this, true);
                return p == null ? "" : p.code;
            });
        }

        /** Reads the sheet. Answers with counts; the phone changes only with `apply` true. */
        @JavascriptInterface public void restore(boolean apply) {
            work(apply ? "restored" : "found", () -> {
                JSONObject all = Sync.pull(Sync.to(MainActivity.this, store.meta("link")));
                JSONObject n = store.merge(all.getJSONArray("rows"), true, apply);
                if (apply) store.settingsFromSheet(all.optJSONObject("settings"));
                return n;
            });
        }

        @JavascriptInterface public void saveFile(String name, String text) {
            saving = text;
            open(new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/json").putExtra(Intent.EXTRA_TITLE, name), SAVE);
        }

        @JavascriptInterface public void openFile() { open(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*"), OPEN); }

        private void open(Intent i, int code) {
            i.addCategory(Intent.CATEGORY_OPENABLE);
            runOnUiThread(() -> {
                try { startActivityForResult(i, code); } catch (RuntimeException e) { send(code == SAVE ? "fileSaved" : "fileOpened", code == SAVE ? false : ""); }
            });
        }

        private void work(String what, Job job) {
            new Thread(() -> {
                Object r;
                try { r = job.run(); } catch (Sync.Problem e) { r = e.code; } catch (JSONException | RuntimeException e) { r = "bad"; }
                send(what, r);
            }).start();
        }
    }

    private interface Job { Object run() throws Sync.Problem, JSONException; }
}
