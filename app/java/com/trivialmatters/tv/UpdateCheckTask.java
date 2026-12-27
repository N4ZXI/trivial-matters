package com.trivialmatters.tv;

/** Background thread that reads version.json from GitHub. */
class UpdateCheckTask implements Runnable {
    private final UpdateManager manager;

    UpdateCheckTask(UpdateManager manager) {
        this.manager = manager;
    }

    @Override
    public void run() {
        manager.runCheck();
    }
}
