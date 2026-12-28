package app.myexpenses;

import android.content.Context;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * A backup sheet that the app makes in the person's own Google Drive. Answers the same requests as sheet/Code.gs and
 * writes the same columns, so the rest of the app does not care which of the two it talks to.
 */
final class Google implements Sync.Backup {
    private static final String DRIVE = "https://www.googleapis.com/drive/v3/files", SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
    private static final String NAME = "My expenses backup", SHEET = "application/vnd.google-apps.spreadsheet";
    private static final String[] HEAD = {"Date", "Category", "Note", "Amount", "Currency", "Status", "ID", "Data", "Type", "Account"};
    /** The tabs are found by these numbers, so a person may rename them. */
    private static final int EXPENSES = 1001, SETTINGS = 1002;
    private static final String FIELDS = "userEnteredValue,userEnteredFormat(numberFormat,textFormat)";

    private final Context app;
    private final String email, id;
    private String pass;

    Google(Context c, String email, String id) { app = c.getApplicationContext(); this.email = email; this.id = id; }

    // ---------- signing in ----------
    /** The backup sheet this app made earlier with this email, also from another phone. Makes one only when there is none. {id, made} */
    static JSONObject findOrMake(Context c, String email) throws Sync.Problem {
        Google g = new Google(c, email, "");
        try {
            String id = g.find(false);
            if (id == null && g.find(true) != null) throw new Sync.Problem("trash");
            boolean made = id == null;
            if (made) id = g.make();
            new Google(c, email, id).prepare();
            return new JSONObject().put("id", id).put("made", made);
        } catch (JSONException e) {
            throw new Sync.Problem("google"); // never make a second sheet because an answer was unreadable
        }
    }

    private String find(boolean trashed) throws Sync.Problem, JSONException {
        String page = "", q = enc("mimeType='" + SHEET + "' and trashed=" + trashed + " and 'me' in owners");
        do { // drive.file only ever lists files that this app made or opened. The oldest one is the backup.
            JSONObject r = call("GET", DRIVE + "?spaces=drive&orderBy=createdTime&pageSize=100&fields=" + enc("nextPageToken,incompleteSearch,files(id)")
                + "&q=" + q + (page.isEmpty() ? "" : "&pageToken=" + enc(page)), null);
            JSONArray files = r.getJSONArray("files");
            if (files.length() > 0) return files.getJSONObject(0).getString("id");
            if (r.optBoolean("incompleteSearch")) throw new Sync.Problem("google");
            page = r.optString("nextPageToken");
        } while (!page.isEmpty());
        return null;
    }

    private String make() throws Sync.Problem, JSONException {
        JSONArray tabs = new JSONArray().put(expensesTab("Expenses").put("data", new JSONArray().put(new JSONObject().put("rowData", new JSONArray().put(head())))))
            .put(settingsTab("Settings"));
        return call("POST", SHEETS + "?fields=spreadsheetId", new JSONObject().put("properties", new JSONObject().put("title", NAME)).put("sheets", tabs))
            .getString("spreadsheetId");
    }

    private static JSONObject expensesTab(String name) throws JSONException {
        return new JSONObject().put("properties", new JSONObject().put("sheetId", EXPENSES).put("title", name)
            .put("gridProperties", new JSONObject().put("rowCount", 1000).put("columnCount", HEAD.length).put("frozenRowCount", 1)));
    }

    private static JSONObject settingsTab(String name) throws JSONException {
        return new JSONObject().put("properties", new JSONObject().put("sheetId", SETTINGS).put("title", name).put("hidden", true)
            .put("gridProperties", new JSONObject().put("rowCount", 5).put("columnCount", 2)));
    }

    /** Puts back a tab that was deleted, and hides the two columns that are for the app only. Safe to repeat. */
    private void prepare() throws Sync.Problem, JSONException {
        JSONArray tabs = call("GET", SHEETS + "/" + id + "?fields=" + enc("sheets.properties(sheetId,title)"), null).getJSONArray("sheets"), todo = new JSONArray();
        boolean expenses = false, settings = false;
        StringBuilder names = new StringBuilder("\n");
        for (int i = 0; i < tabs.length(); i++) {
            JSONObject p = tabs.getJSONObject(i).getJSONObject("properties");
            expenses |= p.optInt("sheetId") == EXPENSES;
            settings |= p.optInt("sheetId") == SETTINGS;
            names.append(p.optString("title").toLowerCase()).append('\n');
        }
        if (!expenses) {
            todo.put(new JSONObject().put("addSheet", expensesTab(free("Expenses", names))));
            todo.put(new JSONObject().put("updateCells", new JSONObject().put("rows", new JSONArray().put(head())).put("fields", FIELDS).put("start", cell(EXPENSES, 0))));
        }
        if (!settings) todo.put(new JSONObject().put("addSheet", settingsTab(free("Settings", names))));
        todo.put(new JSONObject().put("updateDimensionProperties", new JSONObject().put("fields", "hiddenByUser")
            .put("properties", new JSONObject().put("hiddenByUser", true))
            .put("range", new JSONObject().put("sheetId", EXPENSES).put("dimension", "COLUMNS").put("startIndex", 6).put("endIndex", 8))));
        change(todo);
    }

    private static String free(String name, CharSequence taken) { return taken.toString().contains("\n" + name.toLowerCase() + "\n") ? name + " (app)" : name; }

    // ---------- the same requests as the script ----------
    @Override public JSONObject call(JSONObject q) throws Sync.Problem {
        try {
            switch (q.getString("op")) {
                case "index": {
                    if (call("GET", DRIVE + "/" + id + "?fields=trashed", null).optBoolean("trashed")) throw new Sync.Problem("trash");
                    JSONObject ids = new JSONObject();
                    JSONArray rows = read().rows;
                    for (int i = 0; i < rows.length(); i++) {
                        JSONObject o = data(rows.optJSONArray(i));
                        if (o != null) ids.put(o.getString("id"), Math.max(ids.optLong(o.getString("id")), o.optLong("u")));
                    }
                    return new JSONObject().put("ids", ids);
                }
                case "pull": {
                    Tabs t = read();
                    JSONArray out = new JSONArray();
                    for (int i = 0; i < t.rows.length(); i++) {
                        JSONObject o = data(t.rows.optJSONArray(i));
                        if (o != null) out.put(o);
                    }
                    return new JSONObject().put("rows", out).put("settings", t.settings);
                }
                case "push": return push(q);
                default: throw new Sync.Problem("bad");
            }
        } catch (JSONException e) {
            throw new Sync.Problem("google");
        }
    }

    /** One request that Google carries out completely or not at all. */
    private JSONObject push(JSONObject q) throws Sync.Problem, JSONException {
        Tabs t = read();
        Map<String, Integer> at = new HashMap<>();
        Map<String, Long> version = new HashMap<>();
        for (int i = 0; i < t.rows.length(); i++) {
            JSONArray r = t.rows.optJSONArray(i);
            JSONObject o = data(r);
            String key = o != null ? o.getString("id") : r == null ? "" : r.optString(0);
            if (key.isEmpty() || o == null && at.containsKey(key)) continue; // a damaged row is written again
            if (o != null && version.containsKey(key) && version.get(key) > o.optLong("u")) continue;
            at.put(key, i);
            if (o != null) version.put(key, o.optLong("u")); else version.remove(key);
        }
        JSONArray rows = q.getJSONArray("rows"), saved = new JSONArray(), todo = new JSONArray(), add = new JSONArray();
        for (int i = 0; i < rows.length(); i++) {
            JSONObject o = rows.getJSONObject(i);
            String key = o.getString("id");
            saved.put(key);
            Integer row = at.get(key);
            if (row == null) add.put(cells(o, q.optString("cur")));
            else if (!version.containsKey(key) || version.get(key) <= o.getLong("u")) {
                todo.put(new JSONObject().put("updateCells", new JSONObject().put("rows", new JSONArray().put(cells(o, q.optString("cur")))).put("fields", FIELDS).put("start", cell(EXPENSES, row))));
            }
        }
        if (add.length() > 0) todo.put(new JSONObject().put("appendCells", new JSONObject().put("sheetId", EXPENSES).put("rows", add).put("fields", FIELDS)));
        JSONObject set = q.optJSONObject("settings");
        if (set != null && (t.settings == null || t.settings.optLong("u") <= set.optLong("u"))) {
            JSONObject row = values(text("App settings (used when restoring)"), text(set.toString()));
            todo.put(new JSONObject().put("updateCells", new JSONObject().put("rows", new JSONArray().put(row)).put("fields", FIELDS).put("start", cell(SETTINGS, 0))));
        }
        if (todo.length() > 0) change(todo);
        return new JSONObject().put("saved", saved);
    }

    private static final class Tabs { JSONArray rows = new JSONArray(); JSONObject settings; }

    /** The hidden ID and Data columns, from the very first row, and the settings. */
    private Tabs read() throws Sync.Problem, JSONException {
        JSONObject q = new JSONObject().put("valueRenderOption", "UNFORMATTED_VALUE").put("dataFilters", new JSONArray()
            .put(range(EXPENSES, 6, 8)).put(range(SETTINGS, 1, 2)));
        String url = SHEETS + "/" + id + "/values:batchGetByDataFilter";
        JSONObject r;
        try {
            r = call("POST", url, q);
        } catch (Sync.Problem p) {
            if (!p.code.equals("bad")) throw p;
            prepare(); // someone deleted a tab
            r = call("POST", url, q);
        }
        Tabs t = new Tabs();
        JSONArray found = r.optJSONArray("valueRanges");
        for (int i = 0; found != null && i < found.length(); i++) {
            JSONObject f = found.getJSONObject(i);
            JSONArray v = f.getJSONObject("valueRange").optJSONArray("values");
            if (v == null) continue;
            if (f.getJSONArray("dataFilters").getJSONObject(0).getJSONObject("gridRange").getInt("sheetId") == EXPENSES) t.rows = v;
            else try { t.settings = new JSONObject(v.getJSONArray(0).getString(0)); } catch (JSONException e) { /* damaged by hand */ }
        }
        return t;
    }

    private static JSONObject range(int tab, int from, int to) throws JSONException {
        return new JSONObject().put("gridRange", new JSONObject().put("sheetId", tab).put("startRowIndex", 0).put("startColumnIndex", from).put("endColumnIndex", to));
    }

    private static JSONObject data(JSONArray row) {
        try {
            JSONObject o = new JSONObject(row.getString(1));
            return o.optString("id").isEmpty() ? null : o;
        } catch (JSONException | NullPointerException e) {
            return null; // the heading, an empty row, or damaged by hand
        }
    }

    private void change(JSONArray requests) throws Sync.Problem, JSONException {
        call("POST", SHEETS + "/" + id + ":batchUpdate?fields=spreadsheetId", new JSONObject().put("requests", requests));
    }

    // ---------- cells ----------
    private static JSONObject cell(int tab, int row) throws JSONException { return new JSONObject().put("sheetId", tab).put("rowIndex", row).put("columnIndex", 0); }

    private static JSONObject head() throws JSONException {
        JSONObject[] c = new JSONObject[HEAD.length];
        for (int i = 0; i < c.length; i++) c[i] = text(HEAD[i]).put("userEnteredFormat", new JSONObject().put("textFormat", new JSONObject().put("bold", true)));
        return values(c);
    }

    private static JSONObject cells(JSONObject row, String cur) throws JSONException {
        JSONObject o = new JSONObject(row.toString());
        JSONArray words = o.getJSONArray("s");
        o.remove("s");
        boolean gone = o.optInt("x") == 1;
        double amount = o.getLong("a") / 1000.0;
        long day = LocalDate.parse(o.getString("d")).toEpochDay() + 25569; // how Sheets counts days
        return values(number(day, "DATE", "yyyy-mm-dd"), text(o.optString("c")), text(o.optString("n")), gone ? new JSONObject() : number(amount, "NUMBER", "#,##0.00"),
            text(cur), text(gone ? "Deleted (was " + (amount == Math.rint(amount) ? String.valueOf((long) amount) : String.valueOf(amount)) + ")" : ""),
            text(o.getString("id")), text(o.toString()), text(words.optString(0)), text(words.optString(1)));
    }

    private static JSONObject values(JSONObject... c) throws JSONException { return new JSONObject().put("values", new JSONArray(java.util.Arrays.asList(c))); }

    /** Text stays exactly as typed: no formulas, no dates. */
    private static JSONObject text(String v) throws JSONException {
        return v.isEmpty() ? new JSONObject() : new JSONObject().put("userEnteredValue", new JSONObject().put("stringValue", v));
    }

    private static JSONObject number(double v, String type, String pattern) throws JSONException {
        return new JSONObject().put("userEnteredValue", new JSONObject().put("numberValue", v))
            .put("userEnteredFormat", new JSONObject().put("numberFormat", new JSONObject().put("type", type).put("pattern", pattern)));
    }

    // ---------- the connection ----------
    private static String enc(String s) {
        try { return URLEncoder.encode(s, "UTF-8"); } catch (java.io.UnsupportedEncodingException e) { throw new IllegalStateException(e); }
    }

    private JSONObject call(String method, String url, JSONObject body) throws Sync.Problem {
        if (pass == null) pass = SignIn.token(app, email, null);
        for (boolean again = false; ; again = true) {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                try {
                    c.setRequestMethod(method);
                    c.setInstanceFollowRedirects(false);
                    c.setConnectTimeout(20000);
                    c.setReadTimeout(90000);
                    c.setRequestProperty("Authorization", "Bearer " + pass);
                    if (body != null) {
                        byte[] b = body.toString().getBytes(StandardCharsets.UTF_8);
                        c.setDoOutput(true);
                        c.setFixedLengthStreamingMode(b.length);
                        c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                        c.getOutputStream().write(b);
                    }
                    int status = c.getResponseCode();
                    if (status == 200) return new JSONObject(Sync.read(c.getInputStream()));
                    if (status == 401 && !again) { pass = SignIn.token(app, email, pass); continue; }
                    InputStream e = c.getErrorStream();
                    throw new Sync.Problem(why(status, e == null ? "" : Sync.read(e)));
                } finally {
                    c.disconnect();
                }
            } catch (IOException e) {
                throw new Sync.Problem("net");
            } catch (JSONException e) {
                throw new Sync.Problem("google"); // for example a public Wi-Fi's own page
            }
        }
    }

    private static String why(int status, String body) {
        if (status == 401) return "signin";
        if (status == 404) return "gone";
        if (status == 400) return "bad";
        if (status != 403) return "google";
        if (body.contains("SERVICE_DISABLED") || body.contains("accessNotConfigured")) return "setup";
        if (body.contains("storageQuotaExceeded")) return "full";
        if (body.contains("LimitExceeded") || body.contains("RATE_LIMIT") || body.contains("quotaExceeded")) return "google";
        return "signin";
    }
}
