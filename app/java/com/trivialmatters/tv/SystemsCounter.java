package com.trivialmatters.tv;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.WebView;

import org.json.JSONObject;

/**
 * "Used on N systems!" counter.
 *
 * Every installation adds 1 to a public counter the first time it asks (a flag in SharedPreferences
 * survives app updates), then reads the total. The counter is the free public Abacus service
 * (abacus.jasoncameron.dev, no account, no key). The page gets the number through
 * window.TM.onSystemsCount(n); the last known number is kept so it also shows when offline.
 */
class SystemsCounter implements Runnable {
    private static final String BASE = "https://abacus.jasoncameron.dev/";
    private static final String COUNTER = "n4zxi-trivial-matters/systems";
    private static final String PREFS = "tm_systems_counter";
    private static final String KEY_COUNTED = "counted";
    private static final String KEY_LAST = "last";

    private final MainActivity activity;
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile boolean started = false;

    SystemsCounter(MainActivity activity) {
        this.activity = activity;
    }

    /** Called once from the page (AndroidBridge.systemsCount). */
    void start() {
        if (started) {
            return;
        }
        started = true;
        int last = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt(KEY_LAST, 0);
        if (last > 0) {
            send(last);
        }
        new Thread(this).start();
    }

    @Override
    public void run() {
        try {
            SharedPreferences prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            boolean counted = prefs.getBoolean(KEY_COUNTED, false);
            String body = UpdateManager.httpGetText(BASE + (counted ? "get/" : "hit/") + COUNTER, 8000);
            int n = new JSONObject(body).optInt("value", 0);
            if (n <= 0) {
                return;
            }
            SharedPreferences.Editor e = prefs.edit();
            e.putInt(KEY_LAST, n);
            if (!counted) {
                e.putBoolean(KEY_COUNTED, true);
            }
            e.apply();
            Log.d(MainActivity.TAG, (counted ? "systems count: " : "systems count (new system): ") + n);
            send(n);
        } catch (Exception e) {
            Log.w(MainActivity.TAG, "systems count failed: " + e);
        }
    }

    private void send(int n) {
        WebView w = activity.getWebView();
        if (w != null) {
            main.post(new JsEval(w, "window.TM && window.TM.onSystemsCount && window.TM.onSystemsCount(" + n + ");"));
        }
    }
}
