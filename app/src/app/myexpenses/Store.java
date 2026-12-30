package app.myexpenses;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.os.Build;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Every expense on this phone. Each row has `ver`, which goes up on every change, and `acked`,
 * the last version the sheet confirmed. A row is waiting for backup while they differ.
 */
final class Store extends SQLiteOpenHelper {
    /** t: type (e expense, i money in, m move, s set aside, r taken back, W account, G goal), k: account, k2: move to, g: goal. */
    private static final String[] COLUMNS_2 =
        {"t TEXT NOT NULL DEFAULT 'e'", "k TEXT NOT NULL DEFAULT ''", "k2 TEXT NOT NULL DEFAULT ''", "g TEXT NOT NULL DEFAULT ''"};
    private static final long MOST = 1_000_000_000_000L;
    /** How far back missed monthly entries are added. */
    private static final int MOST_MONTHS = 24;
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

    Store(Context c, String name) { super(c, name, null, 4); }
    private Store(Context c, String name, SQLiteDatabase.OpenParams p) { super(c, name, 4, p); }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE item(id TEXT PRIMARY KEY,a INTEGER NOT NULL,c TEXT NOT NULL,n TEXT NOT NULL,d TEXT NOT NULL,"
            + "u INTEGER NOT NULL,x INTEGER NOT NULL,ver INTEGER NOT NULL,acked INTEGER NOT NULL" + "," + String.join(",", COLUMNS_2) + ")");
        db.execSQL("CREATE TABLE meta(k TEXT PRIMARY KEY,v TEXT NOT NULL)");
    }

    /**
     * Version 1 had expenses only. They keep everything they had and get no account. App versions 7 and 8 could also keep a backup file
     * in Google Drive (link "file:", later under fileLink). That is gone: no entry changes, the file is left as it is, and `drive` tells
     * the person once. A sheet stays connected. Android runs this as one step: all or nothing.
     */
    @Override public void onUpgrade(SQLiteDatabase db, int from, int to) {
        if (from < 2) for (String c : COLUMNS_2) db.execSQL("ALTER TABLE item ADD " + c);
        if (from > 3 || !has(db, "SELECT 1 FROM meta WHERE k IN ('link','fileLink') AND v LIKE 'file:%'")) return;
        db.execSQL("INSERT OR REPLACE INTO meta(k,v) VALUES('drive','1')");
        if (has(db, "SELECT 1 FROM meta WHERE k='link' AND v LIKE 'file:%'")) { // the file was what `acked` was about: a sheet has none of it yet
            db.execSQL("UPDATE item SET acked=0");
            db.execSQL("DELETE FROM meta WHERE k IN ('link','last','err','setSent')");
        }
        db.execSQL("DELETE FROM meta WHERE k IN ('fileLink','fileName','fileLast','fileErr','fileSetSent')");
    }

    private static boolean has(SQLiteDatabase db, String sql) {
        try (Cursor q = db.rawQuery(sql, null)) { return q.moveToFirst(); }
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
                write(db, o, old == null ? 1 : old[1] + 1, old == null ? 0 : old[2]);
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
        tell();
    }

    /**
     * Brings in expenses from the sheet or a backup file. Adds what is missing and takes a newer version; never drops anything
     * that is only on this phone. With `apply` false it only counts. Returns {add, upd, del}.
     */
    synchronized JSONObject merge(JSONArray rows, boolean fromSheet, boolean apply) throws JSONException {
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
                if (apply) write(db, o, ver, fromSheet ? ver : 0);
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
        if (apply) tell();
        return new JSONObject().put("add", add).put("upd", upd).put("del", del);
    }

    private static long[] version(SQLiteDatabase db, String id) {
        try (Cursor q = db.rawQuery("SELECT u,ver,acked,x FROM item WHERE id=?", new String[] {id})) {
            return q.moveToFirst() ? new long[] {q.getLong(0), q.getLong(1), q.getLong(2), q.getLong(3)} : null;
        }
    }

    private static void write(SQLiteDatabase db, JSONObject o, long ver, long acked) throws JSONException {
        ContentValues v = new ContentValues();
        for (String k : new String[] {"id", "c", "n", "d", "t", "k", "k2", "g"}) v.put(k, o.getString(k));
        for (String k : new String[] {"a", "u", "x"}) v.put(k, o.getLong(k));
        v.put("ver", ver);
        v.put("acked", acked);
        if (db.insertWithOnConflict("item", null, v, SQLiteDatabase.CONFLICT_REPLACE) < 0) throw new IllegalStateException("not saved");
    }

    private JSONArray rows(String where, boolean withVersion) throws JSONException {
        JSONArray out = new JSONArray();
        try (Cursor q = getReadableDatabase().rawQuery("SELECT id,a,c,n,d,u,x,ver,acked,t,k,k2,g FROM item WHERE " + where, null)) {
            while (q.moveToNext()) {
                JSONObject o = new JSONObject().put("id", q.getString(0)).put("a", q.getLong(1)).put("c", q.getString(2)).put("n", q.getString(3))
                    .put("d", q.getString(4)).put("u", q.getLong(5)).put("x", q.getInt(6)).put("t", q.getString(9));
                for (int i = 10; i < 13; i++) if (!q.getString(i).isEmpty()) o.put(q.getColumnName(i), q.getString(i));
                if (withVersion) o.put("ver", q.getLong(7)); else if (q.getLong(7) != q.getLong(8)) o.put("w", 1);
                out.put(o);
            }
        }
        return out;
    }

    // ---------- monthly entries ----------
    /**
     * Adds every monthly entry that is due and not there yet, also for months when the app was not opened. Each one has a fixed id
     * (m-RULE-YEARMONTH), so a month is never added twice: not after a restore, not on a second phone, and not after the person deleted
     * it. Its `u` is the day it was due, so any change made by hand, here or in the sheet, is newer and wins.
     */
    synchronized void fill(LocalDate today) throws JSONException {
        JSONArray rules = settings().optJSONArray("monthly");
        if (rules == null || rules.length() == 0) return;
        List<String> made = new ArrayList<>();
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            for (int i = 0; i < rules.length(); i++) {
                JSONObject r = rules.optJSONObject(i);
                if (r == null || r.optInt("off") == 1 || !r.optString("t").matches("[eim]")) continue;
                int day = r.optInt("day");
                LocalDate from;
                try { from = LocalDate.parse(r.optString("from")); } catch (RuntimeException e) { continue; }
                if (day < 1 || day > 31) continue;
                if (from.isBefore(today.minusMonths(MOST_MONTHS))) from = today.minusMonths(MOST_MONTHS);
                for (YearMonth m = YearMonth.from(from); !m.isAfter(YearMonth.from(today)); m = m.plusMonths(1)) {
                    LocalDate due = m.atDay(Math.min(day, m.lengthOfMonth())); // the 31st is the last day of a shorter month
                    if (due.isBefore(from) || due.isAfter(today)) continue;
                    String id = "m-" + r.optString("id") + "-" + (m.getYear() * 100 + m.getMonthValue());
                    if (version(db, id) != null) continue;
                    JSONObject o = clean(new JSONObject().put("id", id).put("a", r.optLong("a")).put("c", r.optString("c", "Other")).put("n", r.optString("n"))
                        .put("d", due.toString()).put("t", r.optString("t")).put("k", account(db, r.optString("k"))).put("k2", account(db, r.optString("k2")))
                        .put("u", due.atStartOfDay().toInstant(ZoneOffset.UTC).toEpochMilli()));
                    if (o == null) continue; // for example a move whose account was removed
                    write(db, o, 1, 0);
                    made.add(id);
                }
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
        if (!made.isEmpty()) meta("made", (meta("made") + " " + String.join(" ", made)).trim());
    }

    /** An account that was removed is left out. */
    private static String account(SQLiteDatabase db, String id) {
        try (Cursor q = db.rawQuery("SELECT 1 FROM item WHERE id=? AND t='W' AND x=0", new String[] {id})) { return q.moveToFirst() ? id : ""; }
    }

    /** What the screen shows: everything that is not deleted, settings, and how the backup is doing. `made`: monthly entries added since
     *  the last time; `skip`: monthly entries that the person deleted; `told`: reminders already shown. */
    synchronized JSONObject load() throws JSONException {
        try { fill(LocalDate.now()); } catch (RuntimeException full) { /* the phone's storage is full: show what there is */ }
        String made = meta("made");
        if (!made.isEmpty()) meta("made", "");
        JSONArray skip = new JSONArray();
        try (Cursor q = getReadableDatabase().rawQuery("SELECT id FROM item WHERE x=1 AND id LIKE 'm-%'", null)) { while (q.moveToNext()) skip.put(q.getString(0)); }
        return new JSONObject().put("items", rows("x=0", false)).put("set", settings()).put("sync", status())
            .put("made", made.isEmpty() ? new JSONArray() : new JSONArray(made.split(" "))).put("skip", skip)
            .put("told", meta("told").isEmpty() ? new JSONArray() : new JSONArray(meta("told").split("\n")));
    }

    synchronized JSONObject status() throws JSONException {
        return new JSONObject().put("on", !meta("link").isEmpty()).put("wait", waiting()).put("last", number("last"))
            .put("err", meta("err")).put("email", meta("link").startsWith(Sync.GOOGLE) ? meta("email") : "").put("busy", Sync.busy).put("drive", !meta("drive").isEmpty());
    }

    private long number(String k) { String v = meta(k); return v.isEmpty() ? 0 : Long.parseLong(v); }

    private int waiting() {
        try (Cursor q = getReadableDatabase().rawQuery("SELECT COUNT(*) FROM item WHERE ver<>acked", null)) {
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

    synchronized void settingsFromSheet(JSONObject s) throws JSONException {
        if (s == null || s.optLong("u") <= settings().optLong("u")) return;
        meta("set", s.toString());
        meta("setSent", String.valueOf(s.optLong("u")));
        tell();
    }

    // ---------- backup ----------
    synchronized List<JSONObject> pending(int max) throws JSONException {
        JSONArray a = rows("ver<>acked ORDER BY rowid LIMIT " + max, true);
        List<JSONObject> out = new ArrayList<>();
        for (int i = 0; i < a.length(); i++) out.add(a.getJSONObject(i));
        return out;
    }

    /** The settings, when the sheet does not have this version yet. */
    synchronized JSONObject pendingSettings() throws JSONException {
        JSONObject s = settings();
        return s.optLong("u") > number("setSent") ? s : null;
    }

    synchronized void ackSettings(long u) { meta("setSent", String.valueOf(u)); }

    /** The sheet has these versions. If an expense changed meanwhile, its `ver` is higher and it stays waiting. */
    synchronized void ack(Map<String, Long> vers) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction(); // one write to storage, not one for every expense
        try {
            for (Map.Entry<String, Long> e : vers.entrySet()) db.execSQL("UPDATE item SET acked=? WHERE id=?", new Object[] {e.getValue(), e.getKey()});
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    /** Compares with what the sheet really holds and queues anything missing or out of date there. */
    synchronized void requeue(JSONObject inSheet) throws JSONException {
        JSONArray all = rows("ver=acked", false);
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            for (int i = 0; i < all.length(); i++) {
                JSONObject o = all.getJSONObject(i);
                String id = o.getString("id");
                boolean stale = inSheet.has(id) ? inSheet.getLong(id) < o.getLong("u") : o.getInt("x") == 0;
                if (stale) db.execSQL("UPDATE item SET acked=0 WHERE id=?", new Object[] {id});
            }
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    /** A different sheet knows nothing yet, so everything is sent to it. */
    synchronized void connect(String link, String email) {
        if (!link.equals(meta("link"))) {
            getWritableDatabase().execSQL("UPDATE item SET acked=0");
            meta("setSent", "0");
            meta("last", "0");
        }
        meta("email", email);
        meta("link", link);
        meta("err", "");
        tell();
    }

    static void tell() {
        Runnable r = changed;
        if (r != null) r.run();
    }
}
