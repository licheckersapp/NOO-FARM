# Android app

The Android app is the website itself, opened full screen by Chrome (a "Trusted Web Activity").
Updates to the website reach the Android app at once; the app file only needs building again when
this folder changes (name, colours, icon, version).

- `twa-manifest.json`: the app's name, colours, icon and package id (`ug.oonfarm.app`).
- `oon-farm.keystore.enc`: the signing key, locked with the password in the repository secret
  `ANDROID_KEY_PASSWORD`. The first build makes it. Keep a copy of that password somewhere safe:
  Android only accepts updates signed with the same key, and GitHub never shows a secret again.
- `../.well-known/assetlinks.json`: made by the first build. It proves to Android that this app and the
  website belong together, so the app opens without an address bar.

Build: GitHub → Actions → "Build the Android app" → Run workflow. The finished `oon-farm.apk` is attached
to a new release, and the latest one is always at
https://github.com/licheckersapp/NOO-FARM/releases/latest/download/oon-farm.apk
