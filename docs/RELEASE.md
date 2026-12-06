# Release guide

This guide tells you how to send Phone Golf to Google Play, F-Droid, the
website and the App Store. The release workflows are in `.github/workflows`.

## How to make a release

1. Add a section for the version to `androidApp/CHANGELOG.md` or
   `iosApp/CHANGELOG.md`. Use the heading `## [1.2.3]`.
2. Android only: in `androidApp/version.properties`, set `versionName` to the
   new version. Increase `versionCode` by 1.
3. Commit the change and push it to `main`.
4. Make a tag and push it:
   - Android: `git tag android/v1.2.3 && git push origin android/v1.2.3`
   - iOS: `git tag ios/v1.2.3 && git push origin ios/v1.2.3`

The Android workflow builds the signed bundle and the signed APK. It makes a
GitHub release with the APK. Then it sends the bundle to the internal test
track of Google Play. The iOS workflow builds the store app, sends it to
TestFlight and makes a GitHub release.

The Android version is in `androidApp/version.properties`. The workflow stops
if the tag and `versionName` are different. Google Play and F-Droid accept a
build only if its `versionCode` is larger than the last `versionCode`.

The iOS version name comes from the tag. The iOS build number is the run
number of the workflow plus 100.

## App Review (iOS)

The tag `ios/v*` sends the build only to TestFlight. To submit a version for
App Review:

1. Set the repository variable: `gh variable set IOS_SUBMIT_VERSION --body 1.2.3`.
2. The workflow `ios-submit.yml` runs each 4 hours. While an older version is
   in review, it waits. Then it makes the App Store version, attaches the
   newest valid build of the version, sets "What's New" from
   `iosApp/CHANGELOG.md` and submits it. The version releases automatically
   after the approval.
3. A run fails if an older version is rejected. Fix it in App Store Connect.
4. After the approval, remove the variable: `gh variable delete IOS_SUBMIT_VERSION`.

To see the state of the app, run `gh workflow run ios-store.yml`.

## Android flavors

The Android app has two flavors. Only the QR scanner of the invites is
different.

| Flavor | Where it goes                     | QR scanner              | Camera permission |
| ------ | --------------------------------- | ----------------------- | ----------------- |
| `play` | Google Play (the bundle)          | Google Play services    | No                |
| `foss` | F-Droid, and the APK on the website | ZXing (free software) | Yes               |

The scanner code is in `androidApp/app/src/<flavor>/.../QrScanner.kt`. The two
flavors have the same application ID. A phone cannot change from one flavor to
the other without a new install, because the signatures are different.

## APK on the website

`https://phonegolf.com/android.apk` sends the browser to the APK of the newest
`android/v*` release on GitHub. The homepage shows the link under the store
buttons. The server variable `APK_GITHUB_REPO` sets the repository. An empty
value removes the link.

## F-Droid

F-Droid builds the `foss` flavor from the source of each `android/v*` tag. The
build is reproducible: F-Droid compares its APK with the APK of the GitHub
release (`Binaries` in the recipe). If the two are the same, F-Droid
publishes our signed APK. Thus the F-Droid APK and the website APK are the same
file, with the same key. If they are different, F-Droid does not publish the
version. Make sure that the release workflow made the APK of the tag. The recipe is in
`fdroid/com.phonegolf.app.yml`. The store text and the pictures come from
`androidApp/fastlane/metadata` (the `fastlane` link in the root of the
repository).

To add the app to F-Droid:

1. Push a tag that has the `foss` flavor. Make sure that the `Builds` entry of
   the recipe has the values of this tag.
2. Use the fork <https://gitlab.com/ds17f/fdroiddata> (local copy:
   `~/Developer/fdroiddata`). Make a new branch from `upstream/master`. The
   name of the branch is the application ID. The fork must be public, and the
   branch must not be protected.
3. Copy the recipe to `metadata/com.phonegolf.app.yml` in the fork.
4. Set `commit` to the full 40-character hash of the tag
   (`git rev-parse 'android/v1.2.0^{commit}'`). F-Droid rejects a tag name or
   a branch name in this field.
5. Do not add `Description`, `Summary`, a changelog or pictures to the recipe.
   F-Droid reads them from `androidApp/fastlane/metadata` in this repository.
   Put the changelog of a version in `changelogs/<versionCode>.txt`.
6. Use only the categories of `config/categories.yml` in fdroiddata. For
   example, `Games` is not a category now.
7. In the fork, run `fdroid lint com.phonegolf.app` and
   `fdroid build -v -l com.phonegolf.app`.
8. Open a merge request to `fdroid/fdroiddata` with the title
   `New app: Phone Golf`. Use the `Default` merge request template (the new
   app template) and mark each item of the checklist. Do not replace it with
   free text: the reviewers close a merge request that does not use the
   template. Answer the questions of the reviewers.

After F-Droid publishes the app, F-Droid builds each new tag automatically.
Then do these steps:

1. Set the server variable `FDROID_URL` to
   `https://f-droid.org/packages/com.phonegolf.app/`.
2. Add the SHA-256 fingerprint of the F-Droid key to `ANDROID_CERT_SHA256`.
   Also add the fingerprint of the website APK key. Without them, the invite
   links do not open these two builds.

## Store entry files for Google Play

The text and the pictures for the Main store listing are in
`androidApp/fastlane/metadata/android/en-US`:

| File                         | Field in the Play Console               |
| ---------------------------- | --------------------------------------- |
| `title.txt`                  | App name                                |
| `short_description.txt`      | Short description (maximum 80 characters) |
| `full_description.txt`       | Full description (maximum 4000 characters) |
| `images/icon.png`            | App icon (512 x 512)                    |
| `images/featureGraphic.png`  | Feature graphic (1024 x 500)            |
| `images/phoneScreenshots/`   | Phone screenshots (1080 x 2160)         |

The release workflow does not send these files. Paste the text and upload the
pictures in the Play Console.

The screenshots are from the emulator `Pixel_API_36` with demo data. Google
Play does not accept a screenshot that is longer than two times its width.
Thus, set the display before you make a screenshot:
`adb shell wm size 1080x2160`. After the screenshots, use
`adb shell wm size reset`.

## Repository variables

| Variable              | Use                                                        |
| --------------------- | ---------------------------------------------------------- |
| `IOS_TEAM_ID`         | The Apple team ID. The iOS release needs it.                |
| `API_BASE_URL`        | Optional. The server address in the store apps. The default is `https://phonegolf.com`. |
| `PLAY_RELEASE_STATUS` | Optional. The default is `draft`. Set it to `completed` after the app is public in Google Play. |
| `LINUX_RUNNER`        | Optional. The label of your own Linux runner.               |
| `MACOS_RUNNER`        | Optional. The label of your own Mac runner.                 |

## Android secrets

| Secret                      | Content                                             |
| --------------------------- | --------------------------------------------------- |
| `ANDROID_KEYSTORE_BASE64`   | The upload keystore, in base64.                     |
| `ANDROID_KEYSTORE_PASSWORD` | The password of the keystore.                       |
| `ANDROID_KEY_ALIAS`         | The alias of the key.                               |
| `ANDROID_KEY_PASSWORD`      | The password of the key.                            |
| `PLAY_STORE_JSON_BASE64`    | The key of the Google Play service account, in base64. |

On your computer, the same data is in `.secrets/` (not in git):
`.secrets/release.jks`, `.secrets/keystore.properties` and
`.secrets/play-store.json`. With these files, `./gradlew bundleRelease` makes a
signed bundle.

CAUTION: KEEP A COPY OF `.secrets/release.jks` AND ITS PASSWORD IN A SAFE
PLACE. IF YOU LOSE THE KEY, YOU MUST ASK GOOGLE FOR A NEW UPLOAD KEY.

### Google Play: steps to do one time

1. In the Play Console, make the app. The package name is `com.phonegolf.app`.
2. Accept Play App Signing.
3. In "Users and permissions", give the service account access to the app.
4. Complete the store entry: the description, the screenshots, the data safety
   form and the content rating. The privacy policy address is
   <https://phonegolf.com/privacy>.
5. Complete the declaration for the permission `PACKAGE_USAGE_STATS`. The app
   uses it only to count the unlocks of each day.
6. Push the first tag. The first upload of a new app can fail through the API.
   If it fails, upload the bundle from the GitHub release in the Play Console
   one time.

## iOS secrets

| Secret                         | Content                                          |
| ------------------------------ | ------------------------------------------------ |
| `IOS_CERTIFICATE_BASE64`       | The Apple Distribution certificate (`.p12`), in base64. |
| `IOS_CERTIFICATE_PASSWORD`     | The password of the `.p12` file.                 |
| `IOS_PROFILE_APP_BASE64`       | The App Store profile `PhoneGolf AppStore`, in base64. |
| `IOS_PROFILE_REPORT_BASE64`    | The App Store profile `PhoneGolf PickupsReport AppStore`, in base64. |
| `APP_STORE_CONNECT_KEY_ID`     | The ID of the App Store Connect API key.         |
| `APP_STORE_CONNECT_ISSUER_ID`  | The issuer ID of the API key.                    |
| `APP_STORE_CONNECT_KEY_BASE64` | The API key (`.p8`), in base64.                  |

### Apple: steps to do one time

1. Ask Apple for the Family Controls (Distribution) entitlement for the two
   bundle IDs. Do this first, because the approval can take days or weeks.
   The form is at <https://developer.apple.com/contact/request/family-controls-distribution>.
2. On the Apple Developer site, make the App Group `group.com.phonegolf.app`.
3. Make two App IDs: `com.phonegolf.app` and
   `com.phonegolf.app.PickupsReport`. For each one, set the capabilities
   Family Controls and App Groups, and select the App Group.
4. After the approval, make two App Store profiles with these names:
   `PhoneGolf AppStore` and `PhoneGolf PickupsReport AppStore`. Use the Apple
   Distribution certificate of the team.
5. Put the two profiles in the secrets `IOS_PROFILE_APP_BASE64` and
   `IOS_PROFILE_REPORT_BASE64`: `base64 -w0 file.mobileprovision | gh secret set NAME`.
6. In App Store Connect, make the app with the bundle ID `com.phonegolf.app`.
7. Complete the store entry: the description, the screenshots, the privacy
   answers and the age rating. The privacy policy address is
   <https://phonegolf.com/privacy>.
8. Push the first tag.

## Checks

`.github/workflows/ci.yml` runs for each pull request and each push to `main`.
It runs the API tests, the Android tests and build, and the iOS simulator
build.
