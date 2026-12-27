package com.trivialmatters.tv;

import android.util.Log;
import android.webkit.JavascriptInterface;

/** Methods the game page can call: close the app, log a line, and run the self-update. */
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

    @JavascriptInterface
    public String appVersionCode() {
        return String.valueOf(activity.getUpdateManager().currentVersionCode());
    }

    @JavascriptInterface
    public String appVersionName() {
        return activity.getUpdateManager().currentVersionName();
    }

    @JavascriptInterface
    public void systemsCount() {
        activity.getSystemsCounter().start();
    }

    @JavascriptInterface
    public void checkForUpdate() {
        activity.getUpdateManager().checkForUpdate();
    }

    @JavascriptInterface
    public void downloadUpdate(String versionCode) {
        try {
            activity.getUpdateManager().startUpdate(Integer.parseInt(versionCode.trim()));
        } catch (Exception e) {
            Log.w(MainActivity.TAG, "downloadUpdate: " + e);
        }
    }
}
