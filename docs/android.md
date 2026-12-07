# The Android app

The app is the same web app, packaged with [Capacitor](https://capacitorjs.com) (in `android/`).
An iOS app can be added the same way later (`npx cap add ios`, on a Mac).

## Building

Needs Java 21 and the Android SDK (Android Studio includes both).

```powershell
$env:JAVA_HOME = "$env:USERPROFILE\.jdks\jdk-21.0.13.1+2"   # or Android Studio's jbr folder
npm run android
```

This builds the site, copies it into `android/`, and makes
`android/app/build/outputs/apk/debug/app-debug.apk`.

## Installing on a phone

- **USB:** turn on Developer options › USB debugging on the phone, plug it in, and run
  `%LOCALAPPDATA%\Android\Sdk\platform-tools\adb install -r android\app\build\outputs\apk\debug\app-debug.apk`.
- **Or** copy the APK to the phone and open it (allow installing from that app when asked).

## How it differs from the web app

- Notes are kept in the app's own storage, separate from any browser.
- Cloud sign-in opens in the phone's in-app browser and returns to the hosted web app
  (`https://camrontucker.github.io/MarkdownNotes/`, already registered with each provider), which
  sends the answer back to the app at `mdnotes://signin`. So the hosted site must be up to date.
- "Copy link" gives the note's address on the hosted web app.
- Syncing to a folder isn't available (Android has no folder picker for web pages); use Git or a cloud.
