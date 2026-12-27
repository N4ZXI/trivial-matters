package com.trivialmatters.tv;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Log;

/**
 * After a self-update the system sends MY_PACKAGE_REPLACED to the new version.
 * Android 10+ blocks a plain startActivity from the background, so this receiver tries three ways
 * to bring the game back:
 *  1. a direct start (works on Android 9 and older, or when an overlay is allowed),
 *  2. an alarm 1.5 s ahead whose PendingIntent opens the game (alarms may start activities from
 *     the background),
 *  3. a notification with a full-screen intent and a tap action as a visible fallback.
 * MainActivity cancels the notification when it comes to the foreground.
 */
public class PackageReplacedReceiver extends BroadcastReceiver {
    static final int NOTIFICATION_ID = 999;
    static final String CHANNEL_ID = "tm_relaunch";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) {
            return;
        }
        Log.d(MainActivity.TAG, "package replaced: bringing the new version up");
        Intent launch = new Intent(context, MainActivity.class);
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);

        int pflags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) {
            pflags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getActivity(context, 4242, launch, pflags);

        // 1. direct start
        try {
            context.startActivity(launch);
        } catch (Exception e) {
            Log.w(MainActivity.TAG, "direct relaunch failed: " + e);
        }

        // 2. alarm clock launch
        try {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            long at = System.currentTimeMillis() + 1500;
            if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
                Log.d(MainActivity.TAG, "relaunch alarm set (inexact)");
            } else {
                am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, pi), pi);
                Log.d(MainActivity.TAG, "relaunch alarm clock set");
            }
        } catch (Exception e) {
            Log.w(MainActivity.TAG, "relaunch alarm failed: " + e);
        }

        // 3. notification fallback
        postNotification(context, pi);
    }

    private void postNotification(Context context, PendingIntent pi) {
        try {
            if (Build.VERSION.SDK_INT >= 33
                    && context.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                Log.d(MainActivity.TAG, "notification skipped: no notification permission");
                return;
            }
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            Notification.Builder b;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "Update", NotificationManager.IMPORTANCE_HIGH);
                ch.setDescription("Shown when Trivial Matters restarts after an update");
                nm.createNotificationChannel(ch);
                b = new Notification.Builder(context, CHANNEL_ID);
            } else {
                b = new Notification.Builder(context);
                b.setPriority(Notification.PRIORITY_HIGH);
            }
            b.setSmallIcon(android.R.drawable.ic_media_play)
                    .setContentTitle("Trivial Matters updated")
                    .setContentText("Open Trivial Matters")
                    .setContentIntent(pi)
                    .setAutoCancel(true)
                    .setCategory(Notification.CATEGORY_ALARM)
                    .setFullScreenIntent(pi, true)
                    .setOngoing(false);
            nm.notify(NOTIFICATION_ID, b.build());
            Log.d(MainActivity.TAG, "relaunch notification posted");
        } catch (Exception e) {
            Log.w(MainActivity.TAG, "relaunch notification failed: " + e);
        }
    }
}
