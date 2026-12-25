# Release signing — what's needed

No Borofirst release keystore exists in this project or environment, and
none was invented. The build is configured so that:

- **Without a keystore**, `./gradlew assembleRelease` / `bundleRelease`
  produce a genuinely **unsigned** release APK/AAB — correct and expected,
  never silently substituted with a debug key.
- **With one** (see below), the exact same commands produce a properly
  signed release, no build script changes needed.

## To enable real signing

1. Generate a release keystore (once, keep it forever — losing it means
   every future update must ship under a new `applicationId`, which Google
   Play treats as a different app):

   ```
   keytool -genkeypair -v -keystore borofirst-release.jks \
     -alias borofirst -keyalg RSA -keysize 2048 -validity 10000
   ```

   Run this **outside** the repository, or immediately outside `android/`
   and never `git add` it. Store the resulting `.jks` file and its two
   passwords (store password, key password) somewhere durable and private —
   a password manager or your organisation's secrets vault, not chat, not
   a ticket, not a commit.

2. Copy `android/app/keystore.properties.example` to
   `android/app/keystore.properties` and fill in the real `storeFile` path,
   `storePassword`, `keyAlias`, and `keyPassword`. This file is gitignored.

3. Re-run the release build. `build.gradle` picks up `keystore.properties`
   automatically and signs the output.

## Alternative: Google Play App Signing

If distributing through the Play Console, Play App Signing lets Google hold
the signing key instead of you — upload the **unsigned** AAB this project
already produces, and Play signs it. You still need an **upload key**
(a separate, lower-stakes keystore) for that path; the same `keytool`
command above works for it too.

## Never do this

- Never commit a `.jks`/`.keystore` file or `keystore.properties`.
- Never sign a release build with the Android SDK's debug key and label it
  a release — that key is public (identical across every Android
  installation) and offers no integrity guarantee at all.
