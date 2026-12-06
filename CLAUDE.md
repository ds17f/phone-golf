# CLAUDE.md

This file gives guidance to Claude Code for this repository. Read `README.md`
for the game rules and the platform limits.

## Commands

- API tests: `make api-test`. Type check: `make api-typecheck`.
- API and web on port 3100: `make api-dev`.
- Android build and unit tests: `make android-build`, `make android-test`.
- iOS: `make ios-build`, `make ios-device`, `make ios-check`. On Linux, these
  commands run on the Mac in `IOS_HOST` over ssh (the openmat method). The
  settings are in `.env` (see `.env.example`). Do not ask the user to ssh to
  the Mac.

## Decisions (do not change without a request from the user)

- Scores are literal counts on the card. Do not convert counts to golf strokes.
  The hole score (-2 to +2, below) is a result, not a count.
- Players set their own handicap. The app only suggests a number.
- The game uses an honor system. Do not add anti-cheat features.
- iPhone players type their pickups. Apple does not let an app read Screen
  Time data. Do not use private APIs or sandbox workarounds, because App Review
  will reject them.
- The server never converts time zones. The device sends local calendar days
  (`YYYY-MM-DD`) and the `X-Local-Date` header.
- A handicap change starts on the next day.
- A manual score is not replaced by an automatic score.
- The round screen is the home screen. It shows the scoreboard strip (hole and
  par, target, round to par) and the paper scorecard. Do not put lists or
  settings on the round screen. They go in Settings, behind the gear icon. The
  one exception is the "Invite" button at the top left: players must find the
  invite on the round.
- A round is played on a real golf course from `courses/catalog.json`. The
  pars are the pars of the real holes. The names are parodies (Rock Beach, St
  Stephens), not the real names: the real names are brands, and App Review can
  reject them. Do not invent pars or change them per
  hole. The "Practice Course" has par 0 on each hole.
- The player types a normal day. Handicap = normal day. The target of a hole
  is a percent of the handicap: par 5 = 100%, and each stroke under par 5
  takes away the step of the difficulty (easy 5%, normal 10%, hard 20%). Thus
  on "normal", par 4 = 90% and par 3 = 80%. Par 0 = 100%. The target is never
  above the handicap: each day pushes the player under the normal day. The
  handicap suggestion divides each day by its target percent.
- A hole scores -2, -1, 0, +1 or +2 against the target of the player
  (`holeScore`): under is -1, 25% or more under is -2, over is +1, 25% or
  more over is +2. The leaderboard adds these scores. Do not rank by raw
  pickups: a player with 40 a day would swing 4 times more than a player
  with 10. The card still shows the literal counts.
- The difficulty belongs to the round (each hole stores it), not to the
  player, so all players of a leaderboard have the same rule. Only the player
  who started the round changes it. A change starts on the next day.
- The look is a golf tournament: a green board with cream plaques, and a paper
  scorecard (Out, In, Tot). The scorecard fits the width of the phone with no
  horizontal scroll. Each cell shows the literal count. A circle means under
  the target. A square means over. Red means under par, as in
  golf. Keep the web, Android and iOS versions the same.
- A solo round (no server) is the default on Android and iOS. "Tee off" starts
  a solo round with one tap. A player plays one round at a time: joining a
  round leaves the other rounds that are not finished.
- Players see rounds, not groups or courses. A friend joins with an invite
  link (`https://phonegolf.com/r/<code>`). "Invite" on a solo round puts the
  round on the server: the course, the first day, the handicap and the typed
  counts go with it. The solo data stays on the phone. A friend can join after
  hole 1. The next round of a shared round uses the same group, so the friends
  stay. Do not add peer-to-peer or cloud-file sync without a request from the
  user.
- The server address is set by the build, not by the player: Debug uses
  `dev.phonegolf.com`, Release uses `phonegolf.com`. Do not add a server field
  to the apps. The player key is under Settings > Advanced.
- A browser signs in with a one-time code from the app ("Use on your
  computer", `phonegolf.com/link`). The website shows today's hole, par and
  target so that the player does not pick up the phone.
- On iPhone with Screen Time access, iOS draws the round screen: the report
  extension draws the strip, the scorecard and the leaderboard, with the
  pickups of each day. The player types nothing to see the card. The app gives
  the round to the extension through the App Group (`CardSpec`). The app cannot
  read the pickups.
- For a group, the player signs the card ("Sign your card"): the player types
  each count, and then the server has it. A count that is not signed shows in
  grey (pencil). Do not use red for this: red means under par. The leaderboard
  uses signed scores only. Solo needs no signature.
- The "Sign your card" button is between the strip and the scorecard. It opens
  a table of the holes with no signature, and the hole of today.
- The iOS app is for iPhone only (`TARGETED_DEVICE_FAMILY: "1"` on both
  targets in `iosApp/project.yml`). The game is about the phone. Do not add
  iPad support: Apple does not let an app stop iPad support after a release.
- The bottom of the round screen must be from the app, not from the report. A
  report in a scroll area of the app stops the swipe up that closes the app.

## Scoring rules are in three places

The course pars are in one file, `courses/catalog.json`. The server, the iOS
app and the Android app read it. The scoring rules exist in three files. If
you change a rule, change all three files and their tests:

- `api/src/scoring.ts` (server)
- `androidApp/.../Scoring.kt` and `LocalBackend.kt` (Android solo mode). The
  app reads `courses/catalog.json` from its assets (`Catalog.kt`). Invite and
  join are in `Rounds.kt` and `ui/Share.kt`. The invite link opens the app
  (`<server>/r/<code>`). Android needs no "Sign your card": it counts the
  unlocks.
- `iosApp/PhoneGolf/Scoring.swift` and `LocalBackend.swift` (iOS solo mode)

## Code map

- `api/src/scoring.ts`: the scoring rules. Pure functions with tests.
- `api/src/app.ts`: all routes. `/api/*` needs `Authorization: Bearer <player key>`,
  except `POST /api/players` and `GET /api/health`.
- `api/src/db.ts`: the SQLite schema.
- `web/app.js`: the web client. Paths: `/r/<code>` (invite), `/link` (sign in
  with a code). Hash routes: `#/` (the current round), `#/course/<id>`,
  `#/settings`, `#/about` (the homepage). A visitor with no player sees the
  homepage. `/get` (server) sends a phone to its store; the QR code of the
  homepage is `/get/qr.svg`. The QR code of an invite is `/r/<code>/qr.svg`
  (web) or `/r/<code>/qr.png` (apps).
- `courses/catalog.json`: the real courses and their pars. `api/src/catalog.ts`
  reads it on the server, `iosApp/PhoneGolf/Catalog.swift` in the app.
- `androidApp/.../UnlockCounter.kt`: counts `KEYGUARD_HIDDEN` events.
- `androidApp/.../SyncWorker.kt`: sends the last 7 days about each hour.
- `iosApp/Shared/`: code for the app and the report extension. `GolfViews.swift`
  has the strip, the paper scorecard and the leaderboard. `CardSpec.swift` is
  the round that the app gives to the extension (`card.json` in the App
  Group). The extension reads it in `makeConfiguration`, not in the view:
  iOS draws a report again only when its data changes.
- `iosApp/PickupsReport/`: the report extension. It draws the round
  (`ScorecardReportView`) and the pickups of one day (`PickupsView`).
- `iosApp/PhoneGolf/Views/RoundView.swift`: the home screen. It shows the
  report, or the app-drawn round when there is no Screen Time access.
- `iosApp/PhoneGolf/Views/SignCardSheet.swift`: the sign table. Each row has
  the pickups of one day and a field.
- `iosApp/PhoneGolf/Views/RoundSheets.swift`: invite friends, join a round,
  use on a computer, and the course picker. `AppModel.sheet` shows them over
  the whole app, so a change of mode does not close them.
- `.github/workflows/ci.yml`: the checks. The repository variables
  `LINUX_RUNNER` and `MACOS_RUNNER` select your own runners.
- `.github/workflows/android-release.yml`, `ios-release.yml`: the store
  releases. A tag `android/v*` or `ios/v*` starts one. See `docs/RELEASE.md`.
- Android flavors: `play` (Google Play, QR scanner of Google Play services, no
  camera permission) and `foss` (F-Droid and `/android.apk`, ZXing scanner).
  Only `src/<flavor>/.../QrScanner.kt` and the flavor manifests are different.
  Do not put Google Play services in `main`: F-Droid rejects it. The version
  is in `androidApp/version.properties`. The F-Droid recipe is
  `fdroid/com.phonegolf.app.yml`.
- `.github/workflows/build-images.yml`, `deploy.yml`, `deploy/`: the public
  servers. `make publish` deploys `phonegolf.com`, `make publish-dev` deploys
  `dev.phonegolf.com`. The Caddy routes are in the deadly repo. See the
  README, "Servers" and "Public deployment".
- `web/privacy.html`, `web/terms.html`: the privacy policy and the terms of
  use, at `/privacy` and `/terms`. The store pages and the Settings of the apps
  link to them. `docs/` (GitHub Pages) only sends the old addresses there.
- `Backend` (Kotlin interface, Swift protocol): the screens use it. `Api` is
  the server. `LocalBackend` is solo mode.

## Android emulator

Always start the emulator with `-gpu host`. The emulator lock screen is off by
default. Turn it on with `adb shell locksettings set-disabled false`, or the
app counts no unlocks.
