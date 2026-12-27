package com.trivialmatters.tv;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.util.Log;

/**
 * Receives the PackageInstaller session status.
 * STATUS_PENDING_USER_ACTION carries the system install dialog Intent: we start it so the user
 * only has to confirm with the remote. Any other result is saved for MainActivity.onResume.
 */
public class InstallResultReceiver extends BroadcastReceiver {
    static final String PREFS = "tm_update";
    static final String KEY_STATUS = "install_status";
    static final String KEY_MESSAGE = "install_message";
    static final int NO_RESULT = Integer.MIN_VALUE;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) {
            return;
        }
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        String message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
        Log.d(MainActivity.TAG, "install status " + status + ": " + message);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = null;
            if (Build.VERSION.SDK_INT >= 33) {
                confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class);
            } else {
                confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            }
            if (confirm != null) {
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try {
                    context.startActivity(confirm);
                } catch (Exception e) {
                    Log.w(MainActivity.TAG, "cannot show the install dialog: " + e);
                }
            }
            return;
        }
        SharedPreferences sp = context.getSharedPreferences(PREFS, 0);
        sp.edit()
                .putInt(KEY_STATUS, status)
                .putString(KEY_MESSAGE, message == null ? "" : message)
                .apply();
    }

    /** Returns {status, message} once, or null when there is no new result. */
    static String[] consume(Context context) {
        SharedPreferences sp = context.getSharedPreferences(PREFS, 0);
        int status = sp.getInt(KEY_STATUS, NO_RESULT);
        if (status == NO_RESULT) {
            return null;
        }
        String msg = sp.getString(KEY_MESSAGE, "");
        sp.edit().remove(KEY_STATUS).remove(KEY_MESSAGE).apply();
        return new String[] { String.valueOf(status), msg == null ? "" : msg };
    }
}
