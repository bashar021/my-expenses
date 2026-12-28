package app.myexpenses;

import android.content.Context;
import android.content.Intent;
import java.net.HttpURLConnection;
import java.net.URL;

/** Test builds only: test/server.js decides which email is picked and whether it gets a pass. */
final class SignIn {
    static void start(MainActivity a, String email) {
        new Thread(() -> {
            try {
                String who = email.isEmpty() ? ask("/who") : email;
                if (who.startsWith("!")) a.signedIn(null, who.substring(1)); else a.signedIn(who, "");
            } catch (Sync.Problem e) { a.signedIn(null, e.code); }
        }).start();
    }

    static boolean result(MainActivity a, int code, int result, Intent in) { return false; }

    static String token(Context c, String email, String old) throws Sync.Problem {
        String t = ask("/token?email=" + email + (old == null ? "" : "&old=" + old));
        if (t.startsWith("!")) throw new Sync.Problem(t.substring(1));
        return t;
    }

    private static String ask(String path) throws Sync.Problem {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL("http://10.0.2.2:8099" + path).openConnection();
            c.setConnectTimeout(10000); c.setReadTimeout(20000);
            return Sync.read(c.getInputStream());
        } catch (java.io.IOException e) { throw new Sync.Problem("net"); }
    }
}
