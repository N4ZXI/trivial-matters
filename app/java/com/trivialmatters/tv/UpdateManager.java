package com.trivialmatters.tv;

import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/**
 * Self-update from GitHub.
 *
 * 1. checkForUpdate(): reads version.json from the repo and compares versionCode with the installed app.
 * 2. startUpdate(): asks for the "install unknown apps" permission if needed, downloads the new APK,
 *    verifies it (package name, newer versionCode, same signing key) and hands it to PackageInstaller.
 * 3. The page gets events through window.TM.onUpdateEvent(json). After the install the system kills
 *    the app; PackageReplacedReceiver starts it again so it comes up fresh on the new version.
 */
class UpdateManager {
    static final String VERSION_URL = "https://raw.githubusercontent.com/N4ZXI/trivial-matters/main/version.json";
    static final String APK_BASE = "https://raw.githubusercontent.com/N4ZXI/trivial-matters/main/";
    static final String ACTION_INSTALL_STATUS = "com.trivialmatters.tv.INSTALL_STATUS";
    static final String DEFAULT_APK = "dist/TrivialMatters.apk";

    private final MainActivity activity;
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile boolean busy = false;
    private volatile int targetVersion = 0;
    private volatile String targetUrl = null;
    private volatile boolean waitingForPermission = false;
    private volatile boolean askedOverlay = false;
    private volatile int latestCode = 0;
    private volatile String latestUrl = null;

    UpdateManager(MainActivity activity) {
        this.activity = activity;
    }

    MainActivity getActivity() {
        return activity;
    }

    int currentVersionCode() {
        try {
            PackageManager pm = activity.getPackageManager();
            PackageInfo pi = pm.getPackageInfo(activity.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? (int) pi.getLongVersionCode() : pi.versionCode;
        } catch (Exception e) {
            return 0;
        }
    }

    String currentVersionName() {
        try {
            PackageManager pm = activity.getPackageManager();
            String n = pm.getPackageInfo(activity.getPackageName(), 0).versionName;
            return n == null ? "" : n;
        } catch (Exception e) {
            return "";
        }
    }

    // ---------------------------------------------------------------- events to the page
    void sendEvent(String json) {
        WebView w = activity.getWebView();
        if (w != null) {
            main.post(new JsEval(w, "window.TM && window.TM.onUpdateEvent && window.TM.onUpdateEvent(" + json + ");"));
        }
    }

    void event(String type, String message) {
        try {
            JSONObject o = new JSONObject();
            o.put("type", type);
            if (message != null) o.put("message", message);
            sendEvent(o.toString());
        } catch (Exception e) {
            Log.w(MainActivity.TAG, "update event failed: " + e);
        }
    }

    // ---------------------------------------------------------------- check version.json
    void checkForUpdate() {
        new Thread(new UpdateCheckTask(this)).start();
    }

    void runCheck() {
        try {
            // The timestamp skips the content network cache, so a fresh push is seen at once.
            String body = httpGetText(VERSION_URL + "?t=" + System.currentTimeMillis(), 15000);
            JSONObject o = new JSONObject(body);
            int code = o.optInt("versionCode", 0);
            String name = o.optString("versionName", "");
            String notes = o.optString("notes", "");
            String apk = o.optString("apk", DEFAULT_APK);
            int current = currentVersionCode();
            JSONObject ev = new JSONObject();
            if (code > current) {
                latestCode = code;
                latestUrl = APK_BASE + apk;
                ev.put("type", "available");
                ev.put("versionCode", code);
                ev.put("versionName", name);
                ev.put("notes", notes);
                ev.put("current", current);
                Log.d(MainActivity.TAG, "update available: " + current + " -> " + code);
            } else {
                ev.put("type", "uptodate");
                ev.put("current", current);
                ev.put("versionCode", code);
                Log.d(MainActivity.TAG, "up to date: versionCode " + current);
            }
            sendEvent(ev.toString());
        } catch (Exception e) {
            Log.w(MainActivity.TAG, "update check failed: " + e);
            event("error", "Could not check GitHub for updates (" + e.getMessage() + ")");
        }
    }

    // ---------------------------------------------------------------- start update
    void startUpdate(int versionCode) {
        if (busy) {
            return;
        }
        busy = true;
        targetVersion = versionCode;
        targetUrl = ((versionCode == latestCode && latestUrl != null) ? latestUrl : (APK_BASE + DEFAULT_APK)) + "?t=" + System.currentTimeMillis();
        askedOverlay = false;
        if (!ensurePermissions()) {
            return;
        }
        launchDownload();
    }

    /**
     * "Install unknown apps" is required. On Android 6+ the "display over other apps" permission
     * lets the game come back to the screen by itself after the update; it is asked once: when the
     * user returns without turning it on, the update goes on anyway (the notification is the fallback).
     */
    private boolean ensurePermissions() {
        if (!canInstall()) {
            waitingForPermission = true;
            event("permission", "install");
            openInstallPermissionSettings();
            return false;
        }
        if (!askedOverlay && Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(activity)) {
            askedOverlay = true;
            waitingForPermission = true;
            event("permission", "overlay");
            if (openOverlaySettings()) {
                return false;
            }
        }
        waitingForPermission = false;
        return true;
    }

    private boolean openOverlaySettings() {
        try {
            Intent i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + activity.getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(i);
            return true;
        } catch (Exception e) {
            Log.w(MainActivity.TAG, "overlay settings not available: " + e);
            return false;
        }
    }

    private void openInstallPermissionSettings() {
        try {
            Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(i);
        } catch (Exception e) {
            try {
                Intent i = new Intent(Settings.ACTION_SECURITY_SETTINGS);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(i);
            } catch (Exception e2) {
                waitingForPermission = false;
                busy = false;
                event("error", "Cannot open the install permission screen (" + e2.getMessage() + ")");
            }
        }
    }

    /** Called from MainActivity.onResume: continue the update after the permission screen. */
    void onResume() {
        if (waitingForPermission && ensurePermissions()) {
            launchDownload();
        }
    }

    private void launchDownload() {
        event("progress", null);
        new Thread(new UpdateDownloadTask(this, targetUrl, targetVersion)).start();
    }

    boolean canInstall() {
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                return activity.getPackageManager().canRequestPackageInstalls();
            } catch (Exception e) {
                return false;
            }
        }
        return true;
    }

    void onDownloadProgress(int percent) {
        try {
            JSONObject o = new JSONObject();
            o.put("type", "progress");
            o.put("percent", percent);
            sendEvent(o.toString());
        } catch (Exception ignored) {
        }
    }

    void onDownloadError(Exception e) {
        String msg = e.getMessage();
        if (msg == null || msg.length() == 0) {
            msg = e.getClass().getSimpleName();
        }
        busy = false;
        event("error", "Download failed: " + msg);
    }

    void onInstallResult(int status, String message) {
        busy = false;
        if (status == PackageInstaller.STATUS_SUCCESS) {
            return;
        }
        event("install_failed", (message == null || message.length() == 0) ? "The update was not installed." : message);
    }

    // ---------------------------------------------------------------- verify + install
    void verifyAndInstall(File apk) {
        try {
            event("verifying", null);
            PackageManager pm = activity.getPackageManager();
            String path = apk.getAbsolutePath();
            int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
            PackageInfo info = pm.getPackageArchiveInfo(path, flags);
            if (info == null || !activity.getPackageName().equals(info.packageName)) {
                throw new IllegalStateException("The downloaded file is not Trivial Matters.");
            }
            int vc = Build.VERSION.SDK_INT >= 28 ? (int) info.getLongVersionCode() : info.versionCode;
            if (vc <= currentVersionCode()) {
                throw new IllegalStateException("The downloaded file is not newer than the installed app.");
            }
            byte[] own = ownSignerDigest(pm);
            byte[] got = archiveSignerDigest(info);
            if (own == null || got == null || !MessageDigest.isEqual(own, got)) {
                throw new IllegalStateException("The downloaded file is not signed with the Trivial Matters key.");
            }
            install(apk);
        } catch (Exception e) {
            apk.delete();
            busy = false;
            event("error", e.getMessage() == null ? "The update could not be verified." : e.getMessage());
        }
    }

    private byte[] ownSignerDigest(PackageManager pm) throws Exception {
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo pi = pm.getPackageInfo(activity.getPackageName(), flags);
        Signature[] s = null;
        if (Build.VERSION.SDK_INT >= 28) {
            SigningInfo si = pi.signingInfo;
            if (si == null) {
                return null;
            }
            s = si.hasMultipleSigners() ? si.getApkContentsSigners() : si.getSigningCertificateHistory();
        } else {
            s = pi.signatures;
        }
        return (s != null && s.length > 0) ? sha256(s[0].toByteArray()) : null;
    }

    private static byte[] archiveSignerDigest(PackageInfo info) throws Exception {
        Signature[] s = null;
        if (Build.VERSION.SDK_INT >= 28 && info.signingInfo != null) {
            s = info.signingInfo.getApkContentsSigners();
        } else {
            s = info.signatures;
        }
        return (s != null && s.length > 0) ? sha256(s[0].toByteArray()) : null;
    }

    private static byte[] sha256(byte[] data) throws Exception {
        return MessageDigest.getInstance("SHA-256").digest(data);
    }

    private void install(File apk) throws Exception {
        PackageManager pm = activity.getPackageManager();
        PackageInstaller installer = pm.getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        int sessionId = installer.createSession(params);
        PackageInstaller.Session session = installer.openSession(sessionId);
        try {
            OutputStream out = session.openWrite("TrivialMatters.apk", 0, apk.length());
            InputStream in = new FileInputStream(apk);
            try {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                }
                out.flush();
                session.fsync(out);
            } finally {
                try {
                    in.close();
                } catch (Exception ignored) {
                }
                try {
                    out.close();
                } catch (Exception ignored) {
                }
            }
            Intent intent = new Intent(ACTION_INSTALL_STATUS);
            intent.setClass(activity, InstallResultReceiver.class);
            int pflags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 31) {
                pflags |= PendingIntent.FLAG_MUTABLE;
            }
            PendingIntent pi = PendingIntent.getBroadcast(activity, sessionId, intent, pflags);
            event("installing", null);
            session.commit(pi.getIntentSender());
        } finally {
            try {
                session.close();
            } catch (Exception ignored) {
            }
        }
    }

    // ---------------------------------------------------------------- small HTTP helper
    static String httpGetText(String url, int timeoutMs) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(timeoutMs);
            c.setReadTimeout(timeoutMs);
            c.setInstanceFollowRedirects(true);
            c.setRequestProperty("Cache-Control", "no-cache");
            int code = c.getResponseCode();
            if (code != 200) {
                throw new IllegalStateException("HTTP " + code);
            }
            InputStream in = c.getInputStream();
            try {
                ByteArrayOutputStream bo = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0 && bo.size() < 1024 * 1024) {
                    bo.write(buf, 0, n);
                }
                return new String(bo.toByteArray(), "UTF-8");
            } finally {
                in.close();
            }
        } finally {
            c.disconnect();
        }
    }
}
