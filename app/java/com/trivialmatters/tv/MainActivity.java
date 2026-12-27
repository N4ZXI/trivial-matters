package com.trivialmatters.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.NotificationManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;

/**
 * Trivial Matters - Android TV shell.
 *
 * The game itself lives in assets/www (HTML/CSS/JS) and is drawn by the WebView.
 * All remote-control / gamepad keys are captured here and forwarded to the page
 * as simple logical keys: up, down, left, right, ok, back.
 */
public class MainActivity extends Activity implements Runnable {
    static final String TAG = "TrivialMatters";
    private static final String START_URL = "file:///android_asset/www/index.html";
    private WebView web;
    private UpdateManager update;
    private SystemsCounter counter;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface", "JavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        update = new UpdateManager(this);
        counter = new SystemsCounter(this);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#070b1f"));
        if (Build.VERSION.SDK_INT >= 19) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setBuiltInZoomControls(false);
        s.setSupportZoom(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (Build.VERSION.SDK_INT >= 21) {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        }

        web.addJavascriptInterface(new JsBridge(this), "AndroidBridge");
        web.setWebViewClient(new GameWebViewClient());
        web.setWebChromeClient(new GameChromeClient());

        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        setContentView(web);
        web.loadUrl(START_URL);
        web.requestFocus();
        goImmersive();
    }

    private void goImmersive() {
        View d = getWindow().getDecorView();
        d.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            goImmersive();
        }
    }

    private void sendKey(String key) {
        if (web == null) {
            return;
        }
        web.evaluateJavascript("window.TM && window.TM.key('" + key + "');", null);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        String k = null;
        switch (e.getKeyCode()) {
            case KeyEvent.KEYCODE_DPAD_UP:
                k = "up";
                break;
            case KeyEvent.KEYCODE_DPAD_DOWN:
                k = "down";
                break;
            case KeyEvent.KEYCODE_DPAD_LEFT:
                k = "left";
                break;
            case KeyEvent.KEYCODE_DPAD_RIGHT:
                k = "right";
                break;
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
            case KeyEvent.KEYCODE_BUTTON_A:
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_MENU:
                k = "ok";
                break;
            case KeyEvent.KEYCODE_BACK:
            case KeyEvent.KEYCODE_BUTTON_B:
            case KeyEvent.KEYCODE_ESCAPE:
                k = "back";
                break;
            default:
                break;
        }
        if (k != null) {
            if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) {
                sendKey(k);
            }
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) {
            web.onPause();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) {
            web.onResume();
        }
        goImmersive();
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(PackageReplacedReceiver.NOTIFICATION_ID);
            }
        } catch (Exception ignored) {
        }
        if (update != null) {
            String[] res = InstallResultReceiver.consume(this);
            if (res != null) {
                update.onInstallResult(Integer.parseInt(res[0]), res[1]);
            }
            update.onResume();
        }
    }

    WebView getWebView() {
        return web;
    }

    UpdateManager getUpdateManager() {
        return update;
    }

    SystemsCounter getSystemsCounter() {
        return counter;
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    /** Runs on the UI thread when the page asks the app to close. */
    @Override
    public void run() {
        finish();
    }

}
