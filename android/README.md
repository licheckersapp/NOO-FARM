# Android app

The Android app is the website itself, opened full screen by Chrome (a "Trusted Web Activity").
Updates to the website reach the Android app at once; the app file only needs building again when
this folder changes (name, colours, icon, version).

- `twa-manifest.json`: the app's name, colours, icon and package id (`ug.oonfarm.app`).
- `oon-farm.keystore.enc`: the signing key, locked with a password. The password is the
  repository secret `ANDROID_KEY_PASSWORD`. Never lose it: Android only accepts updates signed with the same key.
- `../.well-known/assetlinks.json`: proves to Android that this app and the website belong together,
  so the app opens without an address bar. It holds the key's SHA-256 fingerprint.

Build: GitHub → Actions → "Build the Android app" → Run workflow. The finished `oon-farm.apk` is attached
to a new release, and the latest one is always at
https://github.com/licheckersapp/NOO-FARM/releases/latest/download/oon-farm.apk
