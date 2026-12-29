package app.myexpenses;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.os.Build;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Every expense on this phone. Each row has `ver`, which goes up on every change, and `acked`,
 * the last version the sheet confirmed, and `filed`, the same for the backup file. A row waits for a place while they differ.
 */
final class Store extends SQLiteOpenHelper {
    /** t: type (e expense, i money in, m move, s set aside, r taken back, W account, G goal), k: account, k2: move to, g: goal. */
    private static final String[] COLUMNS_2 =
        {"t TEXT NOT NULL DEFAULT 'e'", "k TEXT NOT NULL DEFAULT ''", "k2 TEXT NOT NULL DEFAULT ''", "g TEXT NOT NULL DEFAULT ''"};
    private static final String COLUMN_3 = "filed INTEGER NOT NULL DEFAULT 0";
    private static final long MOST = 1_000_000_000_000L;
    private static final String ID = "[A-Za-z0-9][\\w-]{0,39}";
    private static Store shared;
    /** Called after any change, on whatever thread made it. */
    static volatile Runnable changed;

    static synchronized Store get(Context c) {
        if (shared == null) {
            Context app = c.getApplicationContext();
            shared = Build.VERSION.SDK_INT >= 28 ? new Store(app, "expenses.db", safest()) : new Store(app, "expenses.db");
        }
        return shared;
    }

    /** Each save reaches the phone's storage before we say it is saved, even if the battery dies. */
    private static SQLiteDatabase.OpenParams safest() {
        return new SQLiteDatabase.OpenParams.Builder().setJournalMode("TRUNCATE").setSynchronousMode("FULL").build();
    }

    Store(Context c, String name) { super(c, name, null, 3); }
    private Store(Context c, String name, SQLiteDatabase.OpenParams p) { super(c, name, 3, p); }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE item(id TEXT PRIMARY KEY,a INTEGER NOT NULL,c TEXT NOT NULL,n TEXT NOT NULL,d TEXT NOT NULL,"
            + "u INTEGER NOT NULL,x INTEGER NOT NULL,ver INTEGER NOT NULL,acked INTEGER NOT NULL," + String.join(",", COLUMNS_2) + "," + COLUMN_3 + ")");
        db.execSQL("CREATE TABLE meta(k TEXT PRIMARY KEY,v TEXT NOT NULL)");
    }

    /**
     * Version 1 had expenses only. They keep everything they had and get no account. Version 2 had one backup, a sheet or a file;
     * a file moves to its own place with all it had confirmed. Android runs this as one step: all or nothing.
     */
    @Override public void onUpgrade(SQLiteDatabase db, int from, int to) {
        if (from < 2) for (String c : COLUMNS_2) db.execSQL("ALTER TABLE item ADD " + c);
        if (from < 3) {
            db.execSQL("ALTER TABLE item ADD " + COLUMN_3);
            try (Cursor q = db.rawQuery("SELECT 1 FROM meta WHERE k='link' AND v LIKE '" + FileBackup.LINK + "%'", null)) { if (!q.moveToFirst()) return; }
            db.execSQL("UPDATE item SET filed=acked, acked=0");
            for (String k : new String[] {"link", "last", "err", "setSent"}) {
                db.execSQL("INSERT OR REPLACE INTO meta(k,v) SELECT ?,v FROM meta WHERE k=?", new Object[] {Way.FILE.key(k), k});
                db.execSQL("DELETE FROM meta WHERE k=?", new Object[] {k});
            }
        }
    }

    // ---------- small values ----------
    synchronized String meta(String k) {
        try (Cursor q = getReadableDatabase().rawQuery("SELECT v FROM meta WHERE k=?", new String[] {k})) {
            return q.moveToFirst() ? q.getString(0) : "";
        }
    }

    synchronized void meta(String k, String v) {
        ContentValues row = new ContentValues();
        row.put("k", k);
        row.put("v", v);
        if (getWritableDatabase().insertWithOnConflict("meta", null, row, SQLiteDatabase.CONFLICT_REPLACE) < 0) {
            throw new IllegalStateException("not saved");
        }
    }

    // ---------- expenses ----------
    /** Checks one expense and returns a clean copy, or null when it is not usable. */
    static JSONObject clean(JSONObject o) throws JSONException {
        if (o == null) return null;
        String id = o.optString("id"), d = o.optString("d");
        long a = o.optLong("a");
        String t = o.optString("t", "e"), k = ref(o, "k"), k2 = ref(o, "k2"), g = ref(o, "g");
        boolean whole = t.matches("[eimsrWG]") && !(t.matches("[sr]") && g.isEmpty())
            && !(t.equals("m") && (k.isEmpty() || k2.isEmpty() || k.equals(k2)));
        long least = t.equals("W") ? -MOST : t.equals("G") ? 0 : 1;
        if (!whole || !id.matches(ID) || a < least || a > MOST || !d.matches("(19|20)\\d\\d-\\d\\d-\\d\\d")) return null;
        try { LocalDate.parse(d); } catch (RuntimeException e) { return null; }
        return new JSONObject().put("id", id).put("a", a).put("c", cut(o.optString("c", "Other"), 30)).put("n", cut(o.optString("n"), 200))
            .put("d", d).put("u", Math.max(0, o.optLong("u"))).put("x", o.optInt("x") == 1 ? 1 : 0)
            .put("t", t).put("k", k).put("k2", k2).put("g", g);
    }

    private static String ref(JSONObject o, String key) { String v = o.optString(key); return v.matches(ID) ? v : ""; }

    private static String cut(String s, int max) { return s.length() <= max ? s : s.substring(0, max); }

    /** Saves expenses the person added, changed or deleted. All of them or none. */
    synchronized void save(JSONArray rows) throws JSONException {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            for (int i = 0; i < rows.length(); i++) {
                JSONObject o = clean(rows.getJSONObject(i));
                if (o == null) throw new JSONException("bad expense");
                long[] old = version(db, o.getString("id"));
                o.put("u", Math.max(System.currentTimeMillis(), old == null ? 0 : old[0] + 1));
                write(db, o, old == null ? 1 : old[1] + 1, old == null ? 0 : old[2], old == null ? 0 : old[4]);
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
        tell();
    }

    /**
     * Brings in expenses from a backup, or from a file opened by hand (`from` is null). Adds what is missing and takes a newer version; never drops anything
     * that is only on this phone. The other place still has to get them. With `apply` false it only counts. Returns {add, upd, del}.
     */
    synchronized JSONObject merge(JSONArray rows, Way from, boolean apply) throws JSONException {
        int add = 0, upd = 0, del = 0;
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            for (int i = 0; i < rows.length(); i++) {
                JSONObject o = clean(rows.optJSONObject(i));
                if (o == null) continue;
                String id = o.getString("id");
                boolean gone = o.getInt("x") == 1;
                long[] old = version(db, id);
                if (old != null && old[0] >= o.getLong("u")) continue;
                boolean here = old != null && old[3] == 0;
                if (gone) { if (here) del++; } else if (here) upd++; else add++;
                long ver = old == null ? 1 : old[1] + 1;
                if (apply) write(db, o, ver, from == Way.SHEET ? ver : old == null ? 0 : old[2], from == Way.FILE ? ver : old == null ? 0 : old[4]);
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
        if (apply) tell();
        return new JSONObject().put("add", add).put("upd", upd).put("del", del);
    }

    private static long[] version(SQLiteDatabase db, String id) {
        try (Cursor q = db.rawQuery("SELECT u,ver,acked,x,filed FROM item WHERE id=?", new String[] {id})) {
            return q.moveToFirst() ? new long[] {q.getLong(0), q.getLong(1), q.getLong(2), q.getLong(3), q.getLong(4)} : null;
        }
    }

    private static void write(SQLiteDatabase db, JSONObject o, long ver, long acked, long filed) throws JSONException {
        ContentValues v = new ContentValues();
        for (String k : new String[] {"id", "c", "n", "d", "t", "k", "k2", "g"}) v.put(k, o.getString(k));
        for (String k : new String[] {"a", "u", "x"}) v.put(k, o.getLong(k));
        v.put("ver", ver);
        v.put("acked", acked);
        v.put("filed", filed);
        if (db.insertWithOnConflict("item", null, v, SQLiteDatabase.CONFLICT_REPLACE) < 0) throw new IllegalStateException("not saved");
    }

    private JSONArray rows(String where, boolean withVersion) throws JSONException {
        JSONArray out = new JSONArray();
        boolean sheet = on(Way.SHEET), file = on(Way.FILE);
        try (Cursor q = getReadableDatabase().rawQuery("SELECT id,a,c,n,d,u,x,ver,acked,t,k,k2,g,filed FROM item WHERE " + where, null)) {
            while (q.moveToNext()) {
                JSONObject o = new JSONObject().put("id", q.getString(0)).put("a", q.getLong(1)).put("c", q.getString(2)).put("n", q.getString(3))
                    .put("d", q.getString(4)).put("u", q.getLong(5)).put("x", q.getInt(6)).put("t", q.getString(9));
                for (int i = 10; i < 13; i++) if (!q.getString(i).isEmpty()) o.put(q.getColumnName(i), q.getString(i));
                if (withVersion) o.put("ver", q.getLong(7)); else if (sheet && q.getLong(7) != q.getLong(8) || file && q.getLong(7) != q.getLong(13)) o.put("w", 1);
                out.put(o);
            }
        }
        return out;
    }

    /** What the screen shows: everything that is not deleted, settings, and how the backup is doing. */
    synchronized JSONObject load() throws JSONException {
        return new JSONObject().put("items", rows("x=0", false)).put("set", settings()).put("sync", status());
    }

    boolean on(Way w) { return !meta(w.key("link")).isEmpty(); }

    /** {sheet, file}: how each of the two is doing. */
    synchronized JSONObject status() throws JSONException {
        String sheet = meta("link"), file = meta("fileLink");
        return new JSONObject().put("sheet", status(Way.SHEET).put("email", sheet.startsWith(Sync.GOOGLE) ? meta("email") : ""))
            .put("file", status(Way.FILE).put("name", meta("fileName")).put("drive", file.startsWith(FileBackup.LINK + "content://com.google.android.apps.docs")));
    }

    private JSONObject status(Way w) throws JSONException {
        return new JSONObject().put("on", on(w)).put("wait", on(w) ? waiting(w) : 0).put("last", number(w.key("last"))).put("err", meta(w.key("err"))).put("busy", w.busy);
    }

    private long number(String k) { String v = meta(k); return v.isEmpty() ? 0 : Long.parseLong(v); }

    private int waiting(Way w) {
        try (Cursor q = getReadableDatabase().rawQuery("SELECT COUNT(*) FROM item WHERE ver<>" + w.column, null)) {
            q.moveToFirst();
            return q.getInt(0);
        }
    }

    /** What a row is and which account it belongs to, in words, for the sheet's Type and Account columns. */
    synchronized JSONArray words(JSONObject o) throws JSONException {
        String goal = name(o.optString("g")), type;
        switch (o.getString("t")) {
            case "i": type = "Income"; break;
            case "m": type = "Move to " + name(o.optString("k2")); break;
            case "s": type = "Set aside for " + goal; break;
            case "r": type = "Taken back from " + goal; break;
            case "W": type = "Account"; break;
            case "G": type = "Savings goal"; break;
            default: type = goal.isEmpty() ? "Expense" : "Expense from savings: " + goal;
        }
        return new JSONArray().put(type).put(o.getString("t").equals("W") ? o.getString("n") : name(o.optString("k")));
    }

    private String name(String id) {
        if (id.isEmpty()) return "";
        try (Cursor q = getReadableDatabase().rawQuery("SELECT n FROM item WHERE id=?", new String[] {id})) {
            return q.moveToFirst() ? q.getString(0) : "";
        }
    }

    // ---------- settings ----------
    synchronized JSONObject settings() throws JSONException {
        String s = meta("set");
        return s.isEmpty() ? new JSONObject() : new JSONObject(s);
    }

    synchronized void settings(JSONObject s) throws JSONException {
        meta("set", s.put("u", Math.max(System.currentTimeMillis(), settings().optLong("u") + 1)).toString());
        tell();
    }

    synchronized void settingsFrom(Way w, JSONObject s) throws JSONException {
        if (s == null || s.optLong("u") <= settings().optLong("u")) return;
        meta("set", s.toString());
        meta(w.key("setSent"), String.valueOf(s.optLong("u")));
        tell();
    }

    // ---------- backup ----------
    synchronized List<JSONObject> pending(Way w, int max) throws JSONException {
        JSONArray a = rows("ver<>" + w.column + " ORDER BY rowid LIMIT " + max, true);
        List<JSONObject> out = new ArrayList<>();
        for (int i = 0; i < a.length(); i++) out.add(a.getJSONObject(i));
        return out;
    }

    /** The settings, when this place does not have this version yet. */
    synchronized JSONObject pendingSettings(Way w) throws JSONException {
        JSONObject s = settings();
        return s.optLong("u") > number(w.key("setSent")) ? s : null;
    }

    synchronized void ackSettings(Way w, long u) { meta(w.key("setSent"), String.valueOf(u)); }

    /** This place has these versions. If an expense changed meanwhile, its `ver` is higher and it stays waiting. */
    synchronized void ack(Way w, Map<String, Long> vers) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction(); // one write to storage, not one for every expense
        try {
            for (Map.Entry<String, Long> e : vers.entrySet()) db.execSQL("UPDATE item SET " + w.column + "=? WHERE id=?", new Object[] {e.getValue(), e.getKey()});
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    /** Compares with what the backup really holds and queues anything missing or out of date there. */
    synchronized void requeue(Way w, JSONObject there) throws JSONException {
        JSONArray all = rows("ver=" + w.column, false);
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            for (int i = 0; i < all.length(); i++) {
                JSONObject o = all.getJSONObject(i);
                String id = o.getString("id");
                boolean stale = there.has(id) ? there.getLong(id) < o.getLong("u") : o.getInt("x") == 0;
                if (stale) db.execSQL("UPDATE item SET " + w.column + "=0 WHERE id=?", new Object[] {id});
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    /** A different place knows nothing yet, so everything is sent to it. An empty link disconnects. `who`: the email or the file's name. */
    synchronized void connect(Way w, String link, String who) {
        if (!link.equals(meta(w.key("link")))) {
            getWritableDatabase().execSQL("UPDATE item SET " + w.column + "=0");
            meta(w.key("setSent"), "0");
            meta(w.key("last"), "0");
        }
        meta(w == Way.FILE ? "fileName" : "email", who);
        meta(w.key("link"), link);
        meta(w.key("err"), "");
        tell();
    }

    static void tell() {
        Runnable r = changed;
        if (r != null) r.run();
    }
}
