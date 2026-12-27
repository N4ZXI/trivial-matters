package com.trivialmatters.tv;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Background thread that downloads the new APK from GitHub into the app's files folder. */
class UpdateDownloadTask implements Runnable {
    private final UpdateManager manager;
    private final String url;

    UpdateDownloadTask(UpdateManager manager, String url, int versionCode) {
        this.manager = manager;
        this.url = url;
    }

    @Override
    public void run() {
        HttpURLConnection c = null;
        try {
            File dir = new File(manager.getActivity().getFilesDir(), "update");
            if (!dir.exists() && !dir.mkdirs()) {
                throw new IllegalStateException("Cannot create the update folder.");
            }
            File apk = new File(dir, "TrivialMatters.apk");
            if (apk.exists()) {
                apk.delete();
            }
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(20000);
            c.setReadTimeout(30000);
            c.setInstanceFollowRedirects(true);
            c.setRequestProperty("Cache-Control", "no-cache");
            int code = c.getResponseCode();
            if (code != 200) {
                throw new IllegalStateException("GitHub returned HTTP " + code);
            }
            long total = c.getContentLength();
            InputStream in = c.getInputStream();
            FileOutputStream out = new FileOutputStream(apk);
            try {
                byte[] buf = new byte[32768];
                long done = 0;
                long lastTime = 0;
                int lastPercent = -1;
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    done += n;
                    if (total > 0) {
                        int pct = (int) Math.min(99, done * 100 / total);
                        if (pct != lastPercent) {
                            lastPercent = pct;
                            manager.onDownloadProgress(pct);
                        }
                    } else {
                        long now = System.currentTimeMillis();
                        if (now - lastTime > 150) {
                            lastTime = now;
                            manager.onDownloadProgress(-1);
                        }
                    }
                }
                out.flush();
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
            if (total > 0 && apk.length() != total) {
                throw new IllegalStateException("The download was incomplete.");
            }
            if (apk.length() < 50000) {
                throw new IllegalStateException("The downloaded file is too small.");
            }
            manager.verifyAndInstall(apk);
        } catch (Exception e) {
            manager.onDownloadError(e);
        } finally {
            if (c != null) {
                c.disconnect();
            }
        }
    }
}
