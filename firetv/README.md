# Lineup Guide for Fire TV

A small Android app for Fire TV (Fire OS 6, 7, 8 and 14). It shows the guide straight from your
Lineup server, so guide changes arrive with the server and not with a new APK. Full-screen video
plays in a native player (Media3 ExoPlayer), which handles more formats than the built-in browser.

Fire TVs that run **Vega OS** can't install APKs. Check Settings → My Fire TV → About: the version
starts with "Fire OS" on a device that works.

## Install

1. Update the Lineup server first (`docker compose pull && docker compose up -d`). It serves the app at
   `/firetv.apk`.
2. On the Fire TV, install **Downloader** from the Appstore.
3. Settings → My Fire TV → Developer options → Install unknown apps → turn on Downloader. If there is no
   Developer options, open About and press OK on the device name seven times.
4. In Downloader, open `http://<server-ip>:8788/firetv.apk` and choose Install.
5. Open Lineup Guide and enter `<server-ip>:8788`.

## Remote

| Button | What it does |
| --- | --- |
| D-pad, OK, Back | Same as arrows, Enter and Esc in the browser. Back on the guide leaves the app |
| Rewind / Fast forward | Page up / down in the guide |
| Play/Pause | Watch the selected show; pause while watching |
| OK, on a live channel | Open the info banner: Info, CC, Last 4, Favorites, Audio |
| Menu (☰) | Change the server address |

## Build

Needs JDK 21 and the Android SDK (platform 36), with `ANDROID_HOME` set.

```sh
cd firetv
./gradlew testReleaseUnitTest assembleRelease   # app/build/outputs/apk/release/
```

A release build is signed if `signing.properties` (storeFile, storePassword, keyAlias, keyPassword)
is here. Keep that file and the keystore out of git, and keep using the same key: Fire TV only
installs an update over an app signed with the same one. Raise `versionCode` for each release, and
copy the APK to `public/firetv.apk` so the server hands out the new one.

## How the page and the app talk

The app adds `window.LineupNative.play(url, kind, title)` to the page (`src/native.ts`), and fires
`lineup-player-closed` on `window` when its player closes. Its `detail` has the `channel` that was picked in the
info banner, if any, and the `item` to open when More Info was chosen. The banner itself (`InfoBanner.kt`) is
native, asks the server's `/api/now` what is on, and keeps the last channels and the favorites on the device.

Back is sent to the page as Escape; if the page doesn't call `preventDefault()`, the app closes.
