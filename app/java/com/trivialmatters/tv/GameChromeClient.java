package com.trivialmatters.tv;

import android.util.Log;
import android.webkit.ConsoleMessage;
import android.webkit.WebChromeClient;

/** Copies the page's console.log lines to logcat so the game can be debugged on the TV. */
class GameChromeClient extends WebChromeClient {
    @Override
    public boolean onConsoleMessage(ConsoleMessage m) {
        Log.d(MainActivity.TAG, "console: " + m.message() + " (" + m.sourceId() + ":" + m.lineNumber() + ")");
        return true;
    }
}
