package app.myexpenses;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Sends waiting changes to one backup, and reads it back for a restore. A sheet is either one with our script in it,
 * reached by its connection code, or one the app made in the person's Google Drive (link = "google:" and the sheet's id).
 * A backup file (see FileBackup) takes the place of a sheet in the same way.
 */
final class Sync {
    static final String GOOGLE = "google:";
    private static final int SCRIPT_BATCH = 200, GOOGLE_BATCH = 1000;

    /**
     * `code`: net (no answer, try later), google (Google had a problem), busy, link, key, bad. With Google sign-in also signin (sign in
     * again), notick (Drive box left unticked), gone (sheet deleted), trash, full, setup (app not registered with Google), play, cancel.
     * With a file: local (a place on this phone), nokeep (no lasting access), notours, fileperm, filegone, noapp, space (this phone is full).
     */
    static final class Problem extends Exception {
        final String code;
        Problem(String code) { super(code); this.code = code; }
        boolean passing() { return code.equals("net") || code.equals("google") || code.equals("busy"); }
    }

    /** Answers index, pull and push. */
    interface Backup { JSONObject call(JSONObject q) throws Problem; }

    static Backup to(Context c, Way w) {
        String link = Store.get(c).meta(w.key("link"));
        if (link.startsWith(GOOGLE)) return new Google(c, Store.get(c).meta("email"), link.substring(GOOGLE.length()));
        if (link.startsWith(FileBackup.LINK)) return new FileBackup(c, link);
        return q -> call(link, q);
    }

    private static final Pattern CODE =
        Pattern.compile("https://script\\.google\\.com/(a/macros/[\\w.-]+/|macros/)(?:u/\\d+/)?(s/[\\w-]+/exec)#([0-9a-f]{40})");

    /** Tidies a pasted connection code, or returns null when it is not one. */
    static String parse(String text) {
        Matcher m = CODE.matcher(text == null ? "" : text.replaceAll("\\s+", ""));
        return m.matches() ? "https://script.google.com/" + m.group(1) + m.group(2) + "#" + m.group(3) : null;
    }

    static JSONObject call(String link, JSONObject q) throws Problem {
        int cut = link.lastIndexOf('#');
        try {
            String reply = post(link.substring(0, cut), q.put("key", link.substring(cut + 1)).toString()).trim();
            if (!reply.startsWith("{")) throw new Problem("link"); // a Google web page, not our script
            JSONObject r = new JSONObject(reply);
            if (r.optBoolean("ok")) return r;
            String e = r.optString("error");
            throw new Problem(e.equals("key") || e.equals("busy") ? e : "bad");
        } catch (JSONException e) {
            throw new Problem("google");
        }
    }

    /** Backs up everything that is waiting for this place. `check` first compares with what is there. Returns null when done, or what went wrong. */
    static Problem run(Context c, Way w, boolean check) {
        synchronized (w) { return alone(c, w, check); } // the other place goes on meanwhile
    }

    private static Problem alone(Context c, Way w, boolean check) {
        Store s = Store.get(c);
        String at = w.key("link"), link = s.meta(at);
        if (link.isEmpty()) return null;
        Backup b = to(c, w);
        w.busy = true;
        Store.tell();
        Problem p = null;
        try {
            if (check) s.requeue(w, b.call(new JSONObject().put("op", "index")).getJSONObject("ids"));
            boolean sent = check;
            while (link.equals(s.meta(at))) {
                List<JSONObject> rows = s.pending(w, link.startsWith(GOOGLE) ? GOOGLE_BATCH : w == Way.FILE ? Integer.MAX_VALUE : SCRIPT_BATCH);
                JSONObject set = s.pendingSettings(w);
                if (rows.isEmpty() && set == null) {
                    if (sent) s.meta(w.key("last"), String.valueOf(System.currentTimeMillis()));
                    break;
                }
                push(s, b, w, link, rows, set);
                sent = true;
                Store.tell();
            }
        } catch (Problem e) {
            p = e;
        } catch (JSONException e) {
            p = new Problem("bad");
        } finally {
            w.busy = false;
        }
        if (link.equals(s.meta(at))) s.meta(w.key("err"), p == null ? "" : p.code);
        Store.tell();
        return p;
    }

    private static void push(Store s, Backup b, Way w, String link, List<JSONObject> rows, JSONObject set) throws Problem, JSONException {
        Map<String, Long> vers = new HashMap<>();
        JSONArray out = new JSONArray();
        for (JSONObject o : rows) {
            vers.put(o.getString("id"), o.getLong("ver"));
            o.remove("ver");
            if (w == Way.SHEET) o.put("s", s.words(o)); // for people reading the sheet; not used when restoring
            out.put(o);
        }
        JSONObject q = new JSONObject().put("op", "push").put("cur", s.meta("cur")).put("rows", out);
        if (set != null) q.put("settings", set);
        JSONArray saved = b.call(q).getJSONArray("saved");
        if (!link.equals(s.meta(w.key("link")))) return; // moved to another sheet or file meanwhile
        Map<String, Long> done = new HashMap<>();
        for (int i = 0; i < saved.length(); i++) {
            Long v = vers.get(saved.getString(i));
            if (v != null) done.put(saved.getString(i), v);
        }
        s.ack(w, done);
        if (done.size() < vers.size()) throw new Problem("bad"); // never go round forever on rows the sheet does not accept
        if (set != null) s.ackSettings(w, set.getLong("u"));
    }

    /** Everything in the sheet: {rows, settings}. Changes nothing on the phone. */
    static JSONObject pull(Backup b) throws Problem {
        try {
            JSONArray all = new JSONArray();
            JSONObject set = null;
            int from = 0;
            do {
                JSONObject r = b.call(new JSONObject().put("op", "pull").put("from", from));
                JSONArray a = r.getJSONArray("rows");
                for (int i = 0; i < a.length(); i++) all.put(a.get(i));
                set = r.optJSONObject("settings");
                int next = r.optInt("next");
                if (next != 0 && next <= from) throw new Problem("bad");
                from = next;
            } while (from != 0);
            return new JSONObject().put("rows", all).put("settings", set);
        } catch (JSONException e) {
            throw new Problem("bad");
        }
    }

    /** The real connection. Google answers a script call with a redirect to a one-time address that must be read with GET. */
    private static String post(String url, String body) throws Problem {
        try {
            String at = url, send = body;
            for (int hop = 0; hop < 6; hop++) {
                URL u = new URL(at);
                String host = u.getHost();
                boolean google = host.equals("script.google.com") || host.equals("script.googleusercontent.com");
                if (!u.getProtocol().equals("https") || !google) throw new Problem("link"); // for example Google's sign-in page
                HttpURLConnection c = (HttpURLConnection) u.openConnection();
                try {
                    c.setInstanceFollowRedirects(false);
                    c.setConnectTimeout(20000);
                    c.setReadTimeout(90000);
                    if (send != null) {
                        byte[] b = send.getBytes(StandardCharsets.UTF_8);
                        c.setDoOutput(true);
                        c.setFixedLengthStreamingMode(b.length);
                        c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                        c.getOutputStream().write(b);
                    }
                    int status = c.getResponseCode();
                    if (status == 200) return read(c.getInputStream());
                    if (status == 429 || status >= 500) throw new Problem("google");
                    String to = c.getHeaderField("Location");
                    if (status < 300 || status >= 400 || to == null) throw new Problem("link");
                    at = new URL(u, to).toString();
                    send = null;
                } finally {
                    c.disconnect();
                }
            }
            throw new Problem("link");
        } catch (IOException e) {
            throw new Problem("net");
        }
    }

    static String read(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] b = new byte[16384];
        for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }
}
