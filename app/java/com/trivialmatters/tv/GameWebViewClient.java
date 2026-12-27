package com.trivialmatters.tv;

import android.os.Build;
import android.util.Log;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** Logs page load errors so they show up in `adb logcat -s TrivialMatters`. */
class GameWebViewClient extends WebViewClient {
    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        if (Build.VERSION.SDK_INT >= 23) {
            Log.w(MainActivity.TAG, "Web error: " + error.getDescription() + " " + request.getUrl());
        }
    }
}
