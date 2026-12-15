package org.fnsvault.fns;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** One OS alarm for the next due reminder, even if the workspace is large.
 * This registry contains only IDs and times, not notes or filenames. */
public final class ReminderReceiver extends BroadcastReceiver {
    static final String ACTION_FIRE = "org.fnsvault.fns.REMINDER_FIRE";
    static final String CHANNEL = "fns_reminders";
    private static final String PREFS = "fns_alarms_v1";
    private static final String SYNC = "snapshot";
    private static final long GRACE_MS = 60 * 60 * 1000;

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static PendingIntent alarm(Context c) {
        Intent i = new Intent(c, ReminderReceiver.class).setAction(ACTION_FIRE);
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static boolean permitted(Context c) {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) return false;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null || !nm.areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = nm.getNotificationChannel(CHANNEL);
            if (channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
        }
        return true;
    }

    static boolean exact(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        return am != null && (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms());
    }

    static synchronized JSONObject sync(Context c, JSONArray input) throws JSONException {
        long now = System.currentTimeMillis();
        if (input.length() > 2048) throw new JSONException("Слишком много напоминаний");
        JSONArray alarms = new JSONArray();
        java.util.HashSet<String> ids = new java.util.HashSet<>();
        for (int i = 0; i < input.length(); i++) {
            JSONObject source = input.getJSONObject(i);
            String id = source.getString("id");
            long due = source.getLong("dueAt");
            if (!id.matches("[A-Za-z0-9_-]{1,128}") || !ids.add(id) ||
                    due <= 0 || due > 253402300799999L) {
                throw new JSONException("Недопустимое напоминание");
            }
            if (due > now) alarms.put(new JSONObject().put("id", id).put("dueAt", due));
        }
        // Persist before arming so Android can recreate the schedule.
        boolean saved = prefs(c).edit().putString(SYNC, alarms.toString()).commit();
        boolean exact = saved && arm(c, alarms, now);
        return new JSONObject().put("available", saved && permitted(c))
                .put("exact", exact && permitted(c)).put("canRequestExact", Build.VERSION.SDK_INT >= 31);
    }

    private static JSONArray snapshot(Context c) {
        try {
            return new JSONArray(prefs(c).getString(SYNC, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private static boolean arm(Context c, JSONArray alarms, long now) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am == null) return false;
        PendingIntent op = alarm(c);
        am.cancel(op);
        if (!permitted(c)) return false;
        long next = Long.MAX_VALUE;
        for (int i = 0; i < alarms.length(); i++) {
            JSONObject a = alarms.optJSONObject(i);
            if (a != null) {
                long time = a.optLong("dueAt", Long.MAX_VALUE);
                if (time > now - GRACE_MS) next = Math.min(next, time);
            }
        }
        if (next == Long.MAX_VALUE) return exact(c);
        next = Math.max(next, now + 250);
        // API 31+ may deny precision. Only the user's separate Settings
        // action can grant access. Scheduling always has an inexact fallback.
        if (exact(c)) {
            try {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, op);
                return true;
            } catch (SecurityException changed) { /* permission changed; fall back */ }
        }
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, op);
        return false;
    }

    static synchronized void restore(Context c) {
        arm(c, snapshot(c), System.currentTimeMillis());
    }

    private static void notify(Context c, int total) {
        if (!permitted(c)) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        Intent launch = new Intent(c, MainActivity.class).setAction(Intent.ACTION_MAIN)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent touch = PendingIntent.getActivity(c, 1, launch,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL,
                    c.getString(R.string.reminder_channel), NotificationManager.IMPORTANCE_HIGH));
            b = new Notification.Builder(c, CHANNEL);
        } else {
            b = new Notification.Builder(c).setPriority(Notification.PRIORITY_HIGH)
                    .setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE);
        }
        b.setSmallIcon(R.drawable.ic_reminder).setContentTitle(c.getApplicationInfo().loadLabel(c.getPackageManager()))
                .setContentText(c.getResources().getQuantityString(R.plurals.reminders_due, total, total))
                .setCategory(Notification.CATEGORY_REMINDER).setVisibility(Notification.VISIBILITY_PRIVATE)
                .setAutoCancel(true).setContentIntent(touch);
        try {
            nm.notify(10, b.build());
        } catch (SecurityException changed) { /* notification permission changed */ }
    }

    private static synchronized void deliver(Context c) {
        long now = System.currentTimeMillis();
        JSONArray current = snapshot(c), future = new JSONArray();
        int due = 0;
        for (int n = 0; n < current.length(); n++) {
            JSONObject a = current.optJSONObject(n);
            if (a == null) continue;
            long time = a.optLong("dueAt", 0);
            if (time > now) future.put(a);
            else if (time > now - GRACE_MS) due++;
        }
        if (prefs(c).edit().putString(SYNC, future.toString()).commit()) {
            if (due > 0) notify(c, due);
            arm(c, future, now);
        } else {
            arm(c, current, now + 60_000);
        }
    }

    @Override public void onReceive(Context c, Intent i) {
        String action = i.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action) ||
                Intent.ACTION_MY_PACKAGE_REPLACED.equals(action) ||
                Intent.ACTION_TIME_CHANGED.equals(action) ||
                AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(action)) {
            restore(c);
        } else if (ACTION_FIRE.equals(action)) {
            deliver(c);
        }
    }
}
