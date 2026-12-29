package app.myexpenses;

import android.accounts.Account;
import android.accounts.AccountManager;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import com.google.android.gms.auth.api.identity.AuthorizationClient;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import java.util.Collections;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * Google sign-in, done by the phone's own Google Play services. The app never sees a password.
 * It asks for one thing: `drive.file`, the files this app made. It cannot see anything else in the person's Drive.
 * Never call revokeAccess: that would also cut the app off from the backup sheet it made earlier.
 */
final class SignIn {
    private static final int PICK = 11, ALLOW = 12;
    private static final String SCOPE = "https://www.googleapis.com/auth/drive.file", GOOGLE = "com.google";

    /** Shows the emails on this phone, or goes straight to `email` when it is given. The answer comes through `result`. */
    static void start(MainActivity a, String email) {
        if (!email.isEmpty()) { allow(a, email); return; }
        try {
            a.startActivityForResult(AccountManager.newChooseAccountIntent(null, null, new String[] {GOOGLE}, null, null, null, null), PICK);
        } catch (RuntimeException e) {
            a.signedIn(null, "play");
        }
    }

    /** True when the answer was for us. */
    static boolean result(MainActivity a, int code, int result, Intent in) {
        if (code == PICK) {
            String email = result == Activity.RESULT_OK && in != null ? in.getStringExtra(AccountManager.KEY_ACCOUNT_NAME) : null;
            if (email == null || email.isEmpty()) a.signedIn(null, "cancel"); else allow(a, email);
            return true;
        }
        if (code != ALLOW) return false;
        String email = Store.get(a).meta("asking");
        if (in == null || email.isEmpty()) { a.signedIn(null, "closed"); return true; }
        try { // also when the result is "cancelled": Google puts its reason for refusing in the same place

            AuthorizationResult r = Identity.getAuthorizationClient(a).getAuthorizationResultFromIntent(in);
            a.signedIn(email, granted(r) ? "" : "notick");
        } catch (ApiException e) {
            a.signedIn(null, refused(e));
        }
        return true;
    }

    private static void allow(MainActivity a, String email) {
        Store.get(a).meta("asking", email); // Android may close the app while Google's screen is open
        Identity.getAuthorizationClient(a).authorize(request(email)).addOnCompleteListener(t -> {
            if (!t.isSuccessful()) { a.signedIn(null, refused(t.getException())); return; }
            AuthorizationResult r = t.getResult();
            if (!r.hasResolution()) { a.signedIn(email, granted(r) ? "" : "notick"); return; }
            try {
                a.startIntentSenderForResult(r.getPendingIntent().getIntentSender(), ALLOW, null, 0, 0, 0);
            } catch (android.content.IntentSender.SendIntentException | RuntimeException e) {
                a.signedIn(null, "play");
            }
        });
    }

    /** A pass for about an hour, without showing anything. Also works when the app is closed. `old`: a pass Google just refused. */
    static String token(Context c, String email, String old) throws Sync.Problem {
        AuthorizationClient google = Identity.getAuthorizationClient(c);
        if (old != null) wait(google.clearToken(ClearTokenRequest.builder().setToken(old).build()));
        AuthorizationResult r = wait(google.authorize(request(email)));
        if (r.hasResolution() || r.getAccessToken() == null || !granted(r)) throw new Sync.Problem("signin");
        return r.getAccessToken();
    }

    private static AuthorizationRequest request(String email) {
        return AuthorizationRequest.builder().setRequestedScopes(Collections.singletonList(new Scope(SCOPE))).setAccount(new Account(email, GOOGLE)).build();
    }

    /** On Google's screen a person can leave the Drive box unticked. */
    private static boolean granted(AuthorizationResult r) { return r.getGrantedScopes().contains(SCOPE); }

    private static <T> T wait(Task<T> t) throws Sync.Problem {
        try {
            return Tasks.await(t, 40, TimeUnit.SECONDS);
        } catch (ExecutionException e) {
            throw new Sync.Problem(why(e.getCause()));
        } catch (TimeoutException e) {
            throw new Sync.Problem("net");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new Sync.Problem("net");
        }
    }

    /** Like `why`, for a person who is waiting. Adds Google's number, so that they can pass it on. */
    private static String refused(Throwable e) {
        int n = e instanceof ApiException ? ((ApiException) e).getStatusCode() : -1;
        String w = why(e);
        return w.equals("cancel") ? "closed" : w.equals("google") ? "refused " + n : w + " " + n;
    }

    /** Google's numbers (CommonStatusCodes) as our words. */
    private static String why(Throwable e) {
        int n = e instanceof ApiException ? ((ApiException) e).getStatusCode() : -1;
        if (String.valueOf(e.getMessage()).matches("(?is).*(UNREGISTERED_ON_API_CONSOLE|not registered).*")) return "setup"; // comes with number 8
        switch (n) {
            case 7: case 14: case 15: case 20: return "net"; // network, interrupted, timeout, connection suspended
            case 1: case 2: case 3: case 9: case 17: return "play"; // Google Play services missing, old, off, or not usable
            case 4: case 5: case 6: return "signin";
            case 10: return "setup"; // this app is not registered with Google
            case 16: return "cancel";
            default: return "google";
        }
    }
}
