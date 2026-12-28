package app.myexpenses;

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

/** Sends waiting changes to the sheet, and reads the sheet back for a restore. */
final class Sync {
    static final int BATCH = 200;
    static volatile boolean busy;

    /** `code`: net (no answer, try later), google (Google had a problem), busy, link, key, bad. */
    static final class Problem extends Exception {
        final String code;
        Problem(String code) { super(code); this.code = code; }
        boolean passing() { return code.equals("net") || code.equals("google") || code.equals("busy"); }
    }

    interface Http { String post(String url, String body) throws Problem; }

    private static final Pattern CODE =
        Pattern.compile("https://script\\.google\\.com/(a/macros/[\\w.-]+/|macros/)(?:u/\\d+/)?(s/[\\w-]+/exec)#([0-9a-f]{40})");

    /** Tidies a pasted connection code, or returns null when it is not one. */
    static String parse(String text) {
        Matcher m = CODE.matcher(text == null ? "" : text.replaceAll("\\s+", ""));
        return m.matches() ? "https://script.google.com/" + m.group(1) + m.group(2) + "#" + m.group(3) : null;
    }

    static JSONObject call(Http http, String link, JSONObject q) throws Problem {
        int cut = link.lastIndexOf('#');
        try {
            String reply = http.post(link.substring(0, cut), q.put("key", link.substring(cut + 1)).toString()).trim();
            if (!reply.startsWith("{")) throw new Problem("link"); // a Google web page, not our script
            JSONObject r = new JSONObject(reply);
            if (r.optBoolean("ok")) return r;
            String e = r.optString("error");
            throw new Problem(e.equals("key") || e.equals("busy") ? e : "bad");
        } catch (JSONException e) {
            throw new Problem("google");
        }
    }

    /** Backs up everything that is waiting. `check` first compares with the sheet. Returns null when done, or what went wrong. */
    static synchronized Problem run(Store s, Http http, boolean check) {
        String link = s.meta("link");
        if (link.isEmpty()) return null;
        busy = true;
        Store.tell();
        Problem p = null;
        try {
            if (check) s.requeue(call(http, link, new JSONObject().put("op", "index")).getJSONObject("ids"));
            boolean sent = check;
            while (link.equals(s.meta("link"))) {
                List<JSONObject> rows = s.pending(BATCH);
                JSONObject set = s.pendingSettings();
                if (rows.isEmpty() && set == null) {
                    if (sent) s.meta("last", String.valueOf(System.currentTimeMillis()));
                    break;
                }
                push(s, http, link, rows, set);
                sent = true;
                Store.tell();
            }
        } catch (Problem e) {
            p = e;
        } catch (JSONException e) {
            p = new Problem("bad");
        } finally {
            busy = false;
        }
        if (link.equals(s.meta("link"))) s.meta("err", p == null ? "" : p.code);
        Store.tell();
        return p;
    }

    private static void push(Store s, Http http, String link, List<JSONObject> rows, JSONObject set) throws Problem, JSONException {
        Map<String, Long> vers = new HashMap<>();
        JSONArray out = new JSONArray();
        for (JSONObject o : rows) {
            vers.put(o.getString("id"), o.getLong("ver"));
            o.remove("ver");
            o.put("s", s.words(o)); // for people reading the sheet; not used when restoring
            out.put(o);
        }
        JSONObject q = new JSONObject().put("op", "push").put("cur", s.meta("cur")).put("rows", out);
        if (set != null) q.put("settings", set);
        JSONArray saved = call(http, link, q).getJSONArray("saved");
        if (!link.equals(s.meta("link"))) return; // moved to another sheet meanwhile
        int n = 0;
        for (int i = 0; i < saved.length(); i++) {
            Long v = vers.get(saved.getString(i));
            if (v != null) { s.ack(saved.getString(i), v); n++; }
        }
        if (n < vers.size()) throw new Problem("bad"); // never go round forever on rows the sheet does not accept
        if (set != null) s.ackSettings(set.getLong("u"));
    }

    /** Everything in the sheet: {rows, settings}. Changes nothing on the phone. */
    static JSONObject pull(Http http, String link) throws Problem {
        try {
            JSONArray all = new JSONArray();
            JSONObject set = null;
            int from = 0;
            do {
                JSONObject r = call(http, link, new JSONObject().put("op", "pull").put("from", from));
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
    static final Http WEB = (url, body) -> {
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
    };

    private static String read(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] b = new byte[16384];
        for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }
}
