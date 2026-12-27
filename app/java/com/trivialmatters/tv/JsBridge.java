package com.trivialmatters.tv;

import android.util.Log;
import android.webkit.JavascriptInterface;

/** Methods the game page can call: close the app, write a line to logcat. */
class JsBridge {
    private final MainActivity activity;

    JsBridge(MainActivity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public void exitApp() {
        activity.runOnUiThread(activity);
    }

    @JavascriptInterface
    public void log(String msg) {
        Log.d(MainActivity.TAG, "js: " + msg);
    }
}
