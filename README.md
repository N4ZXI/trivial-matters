# Trivial Matters

A daily trivia game for Android TV boxes (Google TV Streamer, NVIDIA Shield, T95Maxx, and other
Android TV / Google TV devices). It plays like Samsung's "The Six": six questions per round,
20 seconds each, big animations, sounds and a ticking timer.

- Question bank and category list live in this GitHub repo (`data/`). The app reads them from GitHub at runtime.
- Each category has **1,000** questions. Every question has one correct answer and three close wrong answers.
- The six questions for a day are picked with a **seed based on the day of the year**, so the same six
  questions come back all day, every time you play. A new day gives a new set.
- Up to **4 players** (default 1). Every player gets their own six questions, taken from the same daily seed (player 1 uses items 0-5 of the seeded shuffle, player 2 uses 6-11, player 3 uses 12-17, player 4 uses 18-23), then a final scoreboard.
- **Self-update from GitHub:** at startup the app reads `version.json` from this repo. When a newer
  version exists, it downloads the new APK, checks it, opens the Android install dialog, and starts
  again on the new version after the install.
- **"Used on N systems!" counter:** shown on the splash screen (and under the date on the title
  screen). Each installation adds 1 once, the first time the app starts, then shows the total.
  The number lives in the free public counter `n4zxi-trivial-matters/systems` at
  `abacus.jasoncameron.dev` (no account or key). No device data is sent; the app only asks for the
  number. If the counter cannot be reached, the last known number is shown; if there is none, the
  line stays empty. A reinstall or "clear app data" counts the system again.
- Controls: **D-pad** = pick the answer shown up / down / left / right (press the arrow, it answers at once).
  **OK (center click)** on the question = pause menu (Continue / Quit to Menu). **Back** = pause.

## Categories (in `data/categories.json`)

| id | name | questions |
|----|------|-----------|
| `music-60s` | 60's Music | 1,000 |
| `music-70s` | 70's Music | 1,000 |
| `music-80s` | 80's Music | 1,000 |
| `music-90s` | 90's Music | 1,000 |
| `genx-tv` | Gen-X TV Shows | 1,000 |
| `politics` | Politics | 1,000 |
| `strange-words` | Strange English Words | 1,000 |
| `random` | Random | mixes all 7 categories above (7,000) |

## Question file format

`data/<id>.json` is a JSON array of 1,000 objects:

```json
{"question": "Which band released the 1969 album 'Abbey Road'?", "answer": "The Beatles", "wrong": ["The Rolling Stones", "The Who", "The Kinks"]}
```

The app shuffles the four answers for each question using the same daily seed.

## How the daily seed works

`seed = dayOfYear * 2654435761 + hash(categoryId)` (32-bit). A seeded random generator shuffles the
question list and the answer positions. Same day + same category = the same questions in the same
positions for each player (player 1 gets the first six, player 2 the next six, and so on), so no two
players in one game see the same question. The title screen shows the current seed ("DAY 361 OF 2026").

## Where the app gets data

1. `https://raw.githubusercontent.com/N4ZXI/trivial-matters/main/data/categories.json` and the chosen category file.
2. If GitHub cannot be reached: the copy bundled in the APK (`assets/www/data/`), then the last copy saved on the device.

To add a category: add its `<id>.json` (1,000 items), add an entry to the `CATEGORIES` list in
`scripts/build-data.mjs`, run `node scripts/build-data.mjs --validate`, rebuild, and push.

## Self-update (releasing a new version)

The repo root holds `version.json`:

```json
{"versionCode": 2, "versionName": "1.2.0", "apk": "dist/TrivialMatters.apk", "notes": "..."}
```

At startup the app reads `version.json` and compares `versionCode` with its own version code.
If the file has a higher `versionCode`, the app:

1. shows the update screen and asks for two one-time permissions (each opens the TV settings page;
   press Back when it is switched on):
   - **Install unknown apps** (always needed so the app can install its own update),
   - **Display over other apps** (lets the game come back to the screen by itself after the update;
     if it is not switched on, the update still installs and a notification "Trivial Matters updated"
     appears instead). Trivial Matters is in the list because its manifest declares
     `SYSTEM_ALERT_WINDOW` (it draws no overlay). If the list does not show it right after an
     install, close and reopen the settings screen.
2. downloads `apk` (path on GitHub) and shows the progress,
3. checks the download: same package name, higher version code, same signing key,
4. opens the Android install dialog. Accept it with the remote.
5. After the install, Android starts Trivial Matters again (`MY_PACKAGE_REPLACED`), so the new version
   comes up fresh from the title screen.

Notes: GitHub's content network can serve a cached `version.json` for up to ~5 minutes after a push;
if the app reports that the download is not newer, try again a minute later. The installation itself
always needs one confirmation with the remote (Android does not allow silent self-installs for normal apps).

To release an update:

1. Raise `versionCode` (and `versionName`) in `version.json`.
2. Run `./build.sh`: the build takes the version from `version.json`.
3. Commit the code, `version.json` and `dist/TrivialMatters.apk`, then push to GitHub.

Keep `keystore/trivialmatters.jks`: the app only accepts an update signed with the same key.

## Build

Needs: JDK 17+ (`javac`, `keytool`), an Android SDK with `platforms/android-34` and `build-tools/34.0.0`,
Python 3 with Pillow (only to regenerate the icon/banner). No Gradle.

```bash
python3 scripts/make_assets.py     # optional: regenerate icon + TV banner
./build.sh                         # -> dist/TrivialMatters.apk
adb install -r dist/TrivialMatters.apk
```

`ANDROID_SDK=/path/to/sdk ./build.sh` if the SDK is not in `/tmp/android-sdk`.
The signing key is created on first build at `keystore/trivialmatters.jks` (password `trivialmatters`).
Keep that file: Android only installs an update over an existing app when both use the same key.

## Install on a TV

```bash
adb connect 192.168.1.186:5555        # enable Developer options + USB/network debugging on the TV first
adb install -r dist/TrivialMatters.apk
adb shell am start -n com.trivialmatters.tv/.MainActivity
adb logcat -s TrivialMatters           # game logs
```

The app appears in the Android TV launcher as **Trivial Matters** (Leanback launcher icon + banner).

## Repo layout

```
app/                 Android app (Java shell + WebView game in assets/www)
data/                categories.json + 7 category files (1,000 questions each)
scripts/             build-data.mjs (merge + validate), make_assets.py (icon, banner)
build.sh             builds dist/TrivialMatters.apk with aapt2/javac/d8/apksigner
dist/                built APK
```

## Scoring

Correct answer: `100 + 10 × seconds remaining` (max 300 per question, 1,800 per round).
Wrong answer or timeout: 0 points, and the right answer is shown.

## Notes

Questions were generated by AI and checked by script (format, duplicates, distinct options).
They are not individually fact-checked against an encyclopedia; send a pull request to fix any question.
