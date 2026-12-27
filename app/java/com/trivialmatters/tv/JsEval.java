package com.trivialmatters.tv;

import android.webkit.WebView;

/** Runs one JavaScript call on the WebView's UI thread. */
class JsEval implements Runnable {
    private final WebView web;
    private final String js;

    JsEval(WebView web, String js) {
        this.web = web;
        this.js = js;
    }

    @Override
    public void run() {
        try {
            web.evaluateJavascript(js, null);
        } catch (Exception ignored) {
        }
    }
}
