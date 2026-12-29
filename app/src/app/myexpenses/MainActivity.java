package app.myexpenses;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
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
    private static final int SAVE = 1, OPEN = 2, MAKE = 3, KEEP = 4;
    private static final int MAX_FILE = 30_000_000;
    private static long lastGone;
    private WebView web;
    private String saving;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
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

    private void send(String what, Object data) { send(what, data, ""); }

    /** `way`: which of the two backups this is about. */
    private void send(String what, Object data, String way) {
        String js;
        try {
            js = "window.onPhone && onPhone(" + new JSONObject().put("what", what).put("data", data).put("way", way) + ")";
        } catch (JSONException e) {
            return;
        }
        runOnUiThread(() -> { if (!isDestroyed()) web.evaluateJavascript(js, null); });
    }

    @Override protected void onActivityResult(int code, int result, Intent in) {
        if (SignIn.result(this, code, result, in)) return;
        if (code == MAKE || code == KEEP) { kept(result == RESULT_OK && in != null ? in.getData() : null, code == MAKE); return; }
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

    /** The person picked the file to keep up to date, or closed the file screen (null). */
    private void kept(Uri uri, boolean made) {
        if (uri == null) { send("kept", "nofile"); return; }
        new Thread(() -> {
            Object r;
            try {
                String name = FileBackup.keep(this, uri, made), link = FileBackup.LINK + uri;
                Store store = Store.get(this);
                String old = store.meta("fileLink");
                if (!old.equals(link)) FileBackup.release(this, old);
                store.connect(Way.FILE, link, name);
                BackupJob.daily(this);
                r = new JSONObject().put("made", made);
            } catch (Sync.Problem e) { r = e.code; } catch (JSONException | RuntimeException e) { r = "bad"; }
            send("kept", r);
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
                store.connect(Way.SHEET, Sync.GOOGLE + sheet.getString("id"), email);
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
            try { return store.load().toString(); } catch (JSONException | RuntimeException e) { return ""; }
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
                String r = store.merge(new JSONArray(rows), null, apply).toString();
                if (apply) BackupJob.soon(MainActivity.this);
                return r;
            } catch (JSONException | RuntimeException e) { return ""; }
        }

        @JavascriptInterface public void connect(String code) {
            String link = Sync.parse(code);
            if (link == null) { send("connected", "code"); return; }
            work("connected", Way.SHEET, () -> {
                Sync.call(link, new JSONObject().put("op", "hello"));
                store.connect(Way.SHEET, link, "");
                BackupJob.daily(MainActivity.this);
                return "";
            });
        }

        /** Google sign-in. With an empty `email` the person picks one. */
        @JavascriptInterface public void signIn(String email) { runOnUiThread(() -> SignIn.start(MainActivity.this, email)); }

        @JavascriptInterface public void openSheet() {
            String link = store.meta("link");
            if (!link.startsWith(Sync.GOOGLE)) return;
            Uri at = Uri.parse("https://docs.google.com/spreadsheets/d/" + link.substring(Sync.GOOGLE.length()));
            runOnUiThread(() -> { try { startActivity(new Intent(Intent.ACTION_VIEW, at)); } catch (RuntimeException e) { send("notOpened", null); } });
        }

        /** Lets the person pick the one file that the app then keeps up to date: a new one, or the one from an earlier phone. */
        @JavascriptInterface public void keepFile(boolean make) {
            Intent i = make ? new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/json").putExtra(Intent.EXTRA_TITLE, "My expenses backup.json")
                : new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*");
            open(i, make ? MAKE : KEEP);
        }

        @JavascriptInterface public void disconnect(String way) {
            Way w = Way.of(way);
            if (w == Way.FILE) FileBackup.release(MainActivity.this, store.meta("fileLink"));
            store.connect(w, "", "");
            BackupJob.daily(MainActivity.this);
        }

        @JavascriptInterface public void backUpNow(String way) {
            work("backedUp", Way.of(way), () -> {
                Sync.Problem p = Sync.run(MainActivity.this, Way.of(way), true);
                return p == null ? "" : p.code;
            });
        }

        /** Reads one backup. Answers with counts; the phone changes only with `apply` true. */
        @JavascriptInterface public void restore(String way, boolean apply) {
            Way w = Way.of(way);
            work(apply ? "restored" : "found", w, () -> {
                JSONObject all = Sync.pull(Sync.to(MainActivity.this, w));
                JSONObject n = store.merge(all.getJSONArray("rows"), w, apply);
                if (apply) store.settingsFrom(w, all.optJSONObject("settings"));
                if (apply) BackupJob.soon(MainActivity.this); // the other backup gets them too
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
                try { startActivityForResult(i, code); } catch (RuntimeException e) { if (code > OPEN) send("kept", "nofile"); else send(code == SAVE ? "fileSaved" : "fileOpened", code == SAVE ? false : ""); }
            });
        }

        private void work(String what, Way w, Job job) {
            new Thread(() -> {
                Object r;
                try { r = job.run(); } catch (Sync.Problem e) { r = e.code; } catch (JSONException | RuntimeException e) { r = "bad"; }
                send(what, r, w.toString());
            }).start();
        }
    }

    private interface Job { Object run() throws Sync.Problem, JSONException; }
}
