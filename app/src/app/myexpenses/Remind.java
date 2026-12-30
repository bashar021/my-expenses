package app.myexpenses;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Shows reminders. The page decides what to say and when (Smart.remind) and hands over a list of {at, keys, title, text, open}, with `at`
 * in the phone's own time. This side keeps the list, wakes up for the next one, and remembers which keys it has shown.
 * Android forgets alarms when the phone restarts or the app is updated, so it is called then too, and when the clock changes.
 */
public final class Remind extends BroadcastReceiver {
    private static final String CHANNEL = "reminders";
    private static final int MOST = 100, MOST_TOLD = 300;

    @Override public void onReceive(Context c, Intent i) {
        PendingResult done = goAsync();
        new Thread(() -> {
            try { ring(c); } catch (JSONException | RuntimeException e) { /* for example a full phone: the next change makes a new list */ } finally { done.finish(); }
        }).start();
    }

    /** The page's new list replaces the old one. */
    static synchronized void plan(Context c, String list) throws JSONException {
        JSONArray in = new JSONArray(list), out = new JSONArray();
        List<String> told = told(c);
        for (int i = 0; i < in.length() && out.length() < MOST; i++) {
            JSONObject o = in.getJSONObject(i);
            JSONArray keys = o.getJSONArray("keys");
            boolean fresh = false;
            for (int k = 0; k < keys.length(); k++) fresh |= !told.contains(keys.getString(k));
            LocalDateTime.parse(o.getString("at")); // throws when it is not a time
            if (fresh) out.put(o);
        }
        if (!out.toString().equals(Store.get(c).meta("plan"))) Store.get(c).meta("plan", out.toString());
        arm(c, out);
    }

    /** Shows what is due today and was not shown yet. One from an earlier day is dropped: "tomorrow" would be wrong by now. */
    private static synchronized void ring(Context c) throws JSONException {
        String saved = Store.get(c).meta("plan");
        if (saved.isEmpty()) return;
        JSONArray all = new JSONArray(saved), rest = new JSONArray();
        LocalDateTime now = LocalDateTime.now();
        List<String> told = told(c);
        for (int i = 0; i < all.length(); i++) {
            JSONObject o = all.getJSONObject(i);
            LocalDateTime at = LocalDateTime.parse(o.getString("at"));
            if (at.isAfter(now)) { rest.put(o); continue; }
            if (!at.toLocalDate().equals(now.toLocalDate()) || !allowed(c)) continue;
            show(c, o.getString("title"), o.getString("text"), o.optString("open"), 100 + at.getHour());
            JSONArray keys = o.getJSONArray("keys");
            for (int k = 0; k < keys.length(); k++) told.add(keys.getString(k));
        }
        Store.get(c).meta("told", String.join("\n", told.subList(Math.max(0, told.size() - MOST_TOLD), told.size())));
        Store.get(c).meta("plan", rest.toString());
        arm(c, rest);
    }

    /** Sets the phone's alarm for the next one. This kind needs no permission and may come late while the phone saves battery. */
    private static void arm(Context c, JSONArray plan) throws JSONException {
        LocalDateTime next = null;
        for (int i = 0; i < plan.length(); i++) {
            LocalDateTime at = LocalDateTime.parse(plan.getJSONObject(i).getString("at"));
            if (next == null || at.isBefore(next)) next = at;
        }
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent me = PendingIntent.getBroadcast(c, 1, new Intent(c, Remind.class), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (next == null) am.cancel(me);
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli(), me);
    }

    static List<String> told(Context c) {
        String s = Store.get(c).meta("told");
        return s.isEmpty() ? new ArrayList<>() : new ArrayList<>(Arrays.asList(s.split("\n")));
    }

    /** False when the person, or a new phone, does not let the app show notifications. */
    static boolean allowed(Context c) {
        NotificationManager nm = manager(c);
        return nm.areNotificationsEnabled() && nm.getNotificationChannel(CHANNEL).getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    private static NotificationManager manager(Context c) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_DEFAULT));
        return nm;
    }

    /** `open`: the screen that a press opens. On a lock screen set to hide private content, only the plain version shows. */
    static void show(Context c, String title, String text, String open, int id) {
        Intent go = new Intent(c, MainActivity.class).putExtra("open", open).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent press = PendingIntent.getActivity(c, id, go, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        manager(c).notify(id, look(c, title, text).setContentIntent(press).setStyle(new Notification.BigTextStyle().bigText(text))
            .setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(look(c, "My expenses", "You have a reminder").build()).build());
    }

    private static Notification.Builder look(Context c, String title, String text) {
        return new Notification.Builder(c, CHANNEL).setSmallIcon(R.drawable.bell).setColor(0xFF0B6B5A).setContentTitle(title).setContentText(text)
            .setCategory(Notification.CATEGORY_REMINDER).setAutoCancel(true);
    }
}
