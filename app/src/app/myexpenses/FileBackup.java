package app.myexpenses;

import android.content.ContentProviderClient;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.SystemClock;
import android.provider.DocumentsContract;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Keeps one file up to date that the person picked in Android's own file screen, for example in Google Drive (link = "file:" and the
 * file's address). Needs no registration with Google: Android gives this app that one file, and the Drive app does the uploading.
 *
 * A file can only be replaced as a whole, so three things protect it. What the file has and this phone does not is always kept. A file
 * that cannot be understood is never written over, unless this app wrote it. And a private copy of the contents is on this phone before
 * each write, so a write that was cut off is put right the next time.
 */
final class FileBackup implements Sync.Backup {
    static final String LINK = "file:";
    private static final int MOST = 30_000_000, BOTH = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private static final Object ONE = new Object(); // never read while writing

    private final Context c;
    private final ContentResolver r;
    private final Uri uri;

    FileBackup(Context c, String link) {
        this.c = c.getApplicationContext();
        r = c.getContentResolver();
        uri = Uri.parse(link.substring(LINK.length()));
    }

    /** The entries, deleted ones too, and the settings. */
    private static final class Book {
        final Map<String, JSONObject> rows = new LinkedHashMap<>();
        JSONObject set;

        /** The newer version of each entry wins. True when anything changed. */
        boolean take(JSONArray a, boolean gone) throws JSONException {
            boolean any = false;
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i), old = rows.get(o.getString("id"));
                if (old != null && old.optLong("u") >= o.optLong("u")) continue;
                if (gone) o.put("x", 1);
                rows.put(o.getString("id"), o);
                any = true;
            }
            return any;
        }

        boolean take(JSONObject s) {
            if (s == null || set != null && set.optLong("u") >= s.optLong("u")) return false;
            set = s;
            return true;
        }

        boolean take(Book b) throws JSONException { return take(new JSONArray(b.rows.values()), false) | take(b.set); }

        /** The same format as “Save backup file” makes, so this file can also be opened by hand. Deleted entries are kept apart. */
        String text() throws JSONException {
            JSONArray items = new JSONArray(), gone = new JSONArray();
            long total = 0;
            for (JSONObject o : rows.values()) {
                if (o.optInt("x") == 1) { gone.put(o); continue; }
                items.put(o);
                total += o.getLong("a");
            }
            return new JSONObject().put("format", "my-expenses-backup").put("version", 2).put("savedAt", Instant.now().toString())
                .put("amountsIn", "thousandths").put("count", items.length()).put("total", total)
                .put("settings", set == null ? new JSONObject() : set).put("items", items).put("gone", gone).toString();
        }

        /** Null when this is not a whole backup from this app. */
        static Book of(String text) {
            try {
                JSONObject o = new JSONObject(text.startsWith("\ufeff") ? text.substring(1) : text);
                JSONArray items = o.getJSONArray("items");
                if (!o.getString("format").equals("my-expenses-backup") || o.getInt("version") > 2 || items.length() != o.getInt("count")) return null;
                Book b = new Book();
                b.take(items, false);
                if (o.has("gone")) b.take(o.getJSONArray("gone"), true);
                JSONObject s = o.optJSONObject("settings");
                if (s != null && s.optLong("u") > 0) b.set = s;
                return b;
            } catch (JSONException e) {
                return null;
            }
        }
    }

    // ---------- picking the file ----------
    /** Takes lasting access to a file that was just picked. `made`: Android has just made it, so it is empty. Returns its name. */
    static String keep(Context c, Uri uri, boolean made) throws Sync.Problem {
        ContentResolver r = c.getContentResolver();
        FileBackup f = new FileBackup(c, LINK + uri);
        try {
            String at = String.valueOf(uri.getAuthority());
            if (at.equals("com.android.externalstorage.documents") || at.startsWith("com.android.providers.")) throw new Sync.Problem("local");
            try { r.takePersistableUriPermission(uri, BOTH); } catch (SecurityException e) { throw new Sync.Problem("nokeep"); }
            synchronized (ONE) {
                boolean same = Store.get(c).meta("fileLink").equals(LINK + uri);
                if (!same || made) f.copy().delete();
                if (made) f.remember(new Book().text());
                else f.look(); // stops here when it is not our backup
            }
            return f.name();
        } catch (JSONException e) {
            throw new Sync.Problem("bad");
        } catch (Sync.Problem e) {
            if (!Store.get(c).meta("fileLink").equals(LINK + uri)) {
                if (made) try { DocumentsContract.deleteDocument(r, uri); } catch (IOException | RuntimeException left) { /* an empty file stays */ }
                release(c, LINK + uri);
            }
            throw e;
        }
    }

    static void release(Context c, String link) {
        if (!link.startsWith(LINK)) return;
        try { c.getContentResolver().releasePersistableUriPermission(Uri.parse(link.substring(LINK.length())), BOTH); } catch (SecurityException e) { /* already gone */ }
    }

    private String name() {
        try (Cursor q = r.query(uri, new String[] {DocumentsContract.Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
            if (q != null && q.moveToFirst() && q.getString(0) != null) return q.getString(0);
        } catch (RuntimeException e) { /* the name is only for show */ }
        return "My expenses backup.json";
    }

    // ---------- index, pull, push ----------
    @Override public JSONObject call(JSONObject q) throws Sync.Problem {
        synchronized (ONE) {
            try {
                Book file = look();
                switch (q.getString("op")) {
                    case "index": {
                        JSONObject ids = new JSONObject();
                        for (JSONObject o : file.rows.values()) ids.put(o.getString("id"), o.optLong("u"));
                        return new JSONObject().put("ids", ids);
                    }
                    case "pull": {
                        file.take(remembered());
                        return new JSONObject().put("rows", new JSONArray(file.rows.values())).put("settings", file.set);
                    }
                    default: {
                        boolean more = file.take(remembered());
                        JSONArray rows = q.getJSONArray("rows"), saved = new JSONArray();
                        for (int i = 0; i < rows.length(); i++) saved.put(rows.getJSONObject(i).getString("id"));
                        more |= file.take(rows, false) | file.take(q.optJSONObject("settings"));
                        if (more || blank) write(file.text());
                        return new JSONObject().put("saved", saved);
                    }
                }
            } catch (JSONException e) {
                throw new Sync.Problem("bad");
            }
        }
    }

    private boolean blank; // the file must be written, also when there is nothing new

    /** What the file has now. Empty when it is damaged and this phone has the copy to put it right. */
    private Book look() throws Sync.Problem {
        String text = read();
        Book b = text.trim().isEmpty() ? null : Book.of(text);
        blank = b == null;
        if (b != null) return b;
        if (!copy().exists()) throw new Sync.Problem("notours");
        return new Book();
    }

    private File copy() { return new File(c.getFilesDir(), "backup-copy.json"); }

    private Book remembered() {
        try (InputStream i = new FileInputStream(copy())) {
            Book b = Book.of(all(i));
            return b == null ? new Book() : b;
        } catch (IOException e) {
            return new Book();
        }
    }

    private void remember(String text) throws Sync.Problem {
        File next = new File(c.getFilesDir(), "backup-copy.new");
        try (FileOutputStream o = new FileOutputStream(next)) {
            o.write(text.getBytes(StandardCharsets.UTF_8));
            o.getFD().sync();
        } catch (IOException e) {
            throw new Sync.Problem("space");
        }
        if (!next.renameTo(copy())) throw new Sync.Problem("space");
    }

    // ---------- the file itself ----------
    private String read() throws Sync.Problem {
        ready();
        try (InputStream i = r.openInputStream(uri)) {
            if (i == null) throw new Sync.Problem("net");
            return all(i);
        } catch (IOException | RuntimeException e) {
            throw why(e);
        }
    }

    private void write(String text) throws Sync.Problem {
        remember(text);
        byte[] b = text.getBytes(StandardCharsets.UTF_8);
        Exception last = null;
        boolean done = false;
        for (String mode : new String[] {"wt", "rwt", "w"}) { // not every place knows every way of saying "replace all of it"
            int fill = mode.equals("w") ? Math.max(0, length() - b.length) : 0; // "w" may leave the end of a longer old text: cover it with spaces
            try (OutputStream o = r.openOutputStream(uri, mode)) {
                if (o == null) throw new FileNotFoundException();
                o.write(b);
                byte[] space = new byte[fill];
                java.util.Arrays.fill(space, (byte) ' ');
                o.write(space);
                done = true;
            } catch (FileNotFoundException | IllegalArgumentException | UnsupportedOperationException e) {
                last = e;
                continue;
            } catch (IOException | RuntimeException e) {
                throw why(e);
            }
            break;
        }
        if (!done) throw why(last);
        for (int i = 0; i < 4; i++) { // only what can be read back counts as backed up
            SystemClock.sleep(i * 1500L);
            if (read().trim().equals(text)) return;
        }
        throw new Sync.Problem("net"); // the next try first looks if it has arrived after all
    }

    private int length() {
        try (InputStream i = r.openInputStream(uri)) { return i == null ? 0 : all(i).getBytes(StandardCharsets.UTF_8).length; } catch (IOException | RuntimeException e) { return 0; }
    }

    private static String all(InputStream i) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        byte[] b = new byte[16384];
        for (int n; (n = i.read(b)) > 0; ) {
            o.write(b, 0, n);
            if (o.size() > MOST) throw new IOException("too big");
        }
        return new String(o.toByteArray(), StandardCharsets.UTF_8);
    }

    private void ready() throws Sync.Problem {
        ContentProviderClient p = null;
        try { p = r.acquireUnstableContentProviderClient(uri); } catch (SecurityException e) { /* there, but closed to us */ }
        if (p != null) p.close();
        for (UriPermission u : r.getPersistedUriPermissions()) if (u.getUri().equals(uri) && u.isReadPermission() && u.isWritePermission()) {
            if (p == null) throw new Sync.Problem("noapp");
            return;
        }
        throw new Sync.Problem("fileperm");
    }

    private Sync.Problem why(Exception e) {
        if (e instanceof SecurityException) return new Sync.Problem("fileperm");
        if (!(e instanceof FileNotFoundException)) return new Sync.Problem("net");
        if (c.getSystemService(ConnectivityManager.class).getActiveNetwork() == null) return new Sync.Problem("net");
        try (Cursor q = r.query(uri, new String[] {DocumentsContract.Document.COLUMN_DOCUMENT_ID}, null, null, null)) {
            return new Sync.Problem(q == null || q.getCount() == 0 ? "filegone" : "net");
        } catch (SecurityException x) {
            return new Sync.Problem("fileperm");
        } catch (RuntimeException x) {
            return new Sync.Problem("net");
        }
    }
}
