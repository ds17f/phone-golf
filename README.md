# Phone Golf

Phone Golf is a game that helps you use your phone less. Each day is one hole.
Your score is the number of times that you unlocked your phone. A low score is
a good score. You play alone, or you send a link to your friends and play the
same round.

## Game rules

- **Course.** A round is played on the layout of a real golf course, with a
  parody name, for example Rock Beach or St Stephens. The names are not the
  real names, because the real names are brands. A course has 18 holes. One
  hole is one day. The 18 days are consecutive. Hole 1 is the day that the
  round starts.
- **Gross.** Gross is the number of unlocks (Android) or pickups (iPhone) on
  one day. The number is literal. The app does not convert it.
- **Normal day.** Your normal day is the number of unlocks or pickups on a
  normal day for you. The app asks for it when you start or join a round.
- **Handicap.** Your handicap is your normal day. You can type a different
  handicap in Settings. A lower handicap makes the game harder.
- **Par.** Each hole has the par of the real hole: 3, 4 or 5. The "Practice
  Course" has par 0 on each hole. The pars are in `courses/catalog.json`.
- **Target.** The target of a day is a percent of your handicap. A par 5 is
  100%. A shorter hole asks for less, as the difficulty of the round sets:

  | Difficulty | Par 3 | Par 4 | Par 5 |
  | ---------- | ----- | ----- | ----- |
  | Easy       | 90%   | 95%   | 100%  |
  | Normal     | 80%   | 90%   | 100%  |
  | Hard       | 60%   | 80%   | 100%  |

  With a handicap of 80 on "normal", the target is 64 on a par 3, 72 on a
  par 4 and 80 on a par 5. A hole with par 0 has a target of your handicap.
  The app rounds the target to the nearest whole number (a half goes up).
- **Difficulty.** Each round has a difficulty. The default is "normal". The
  player who starts the round can change it in Settings. A change starts on
  the next day, for all the players of the round. The next round of a group
  keeps the difficulty.
- **Score of a hole.** Each hole scores from −2 to +2, against your own
  target:

  | Count                        | Score | Name         | Mark          |
  | ---------------------------- | ----- | ------------ | ------------- |
  | 25% or more under the target | −2    | Eagle        | Double circle |
  | Under the target             | −1    | Birdie       | Circle        |
  | On the target                | 0     | Par          | No mark       |
  | Over the target              | +1    | Bogey        | Square        |
  | 25% or more over the target  | +2    | Double bogey | Double square |

  With a target of 9, a count of 6 or fewer is an eagle and 12 or more is a
  double bogey. The score does not depend on the size of the numbers. Thus a
  player with 10 pickups a day and a player with 80 play on equal terms.
- **To par.** To par is the total of the scores of the holes. The leaderboard
  sorts players by the total to par. The lowest total wins.
- **Missed days.** A day with no score does not count. The "Thru" column shows
  the number of holes that each player played.
- **Handicap changes.** The app can suggest a handicap. For each day that you
  scored in the last 14 days, the app divides the count by the target percent
  of that day. Thus, a count of 64 on a par 3 ("normal") is a normal day of
  80. The suggestion is the average of the best half of these numbers. It
  needs a minimum of 3 days. You can accept the suggestion or type a different
  number. A change starts on the next day. You cannot change the score of a day
  that is finished.
- **Honor system.** Players can lie. The game accepts this risk. Golf players
  also keep their own scorecards.

## Solo rounds and shared rounds

The first screen has the course, your normal day and the "Tee off" button.
"Tee off" starts a solo round of 18 days on this phone. A player plays one
round at a time.

| Round | Server | Players | Where the data is |
| ----- | ------ | ------- | ----------------- |
| Solo (default) | Not necessary | One | In one JSON file on the phone |
| Shared | Necessary | You and the friends who join | On the Phone Golf server |

A solo round uses the same rules as the server: handicap, par, the handicap
suggestion, and the change that starts on the next day. A solo round works with
no network connection.

### Invite friends

1. On the round screen, tap **Invite**.
2. For a solo round, type the name that your friends see. Tap **Get the invite
   link**. The round goes to the server. The course, the first day, the
   handicap and the counts that you typed stay the same. The solo card stays on
   the phone.
3. Tap **Share the link**. The link is `https://phonegolf.com/r/<code>`.

A friend taps the link. If the app is on the phone of the friend, the app
opens the "Join a round" sheet. If not, the website opens the invite page. The
friend types a name and a normal day, and then joins the round. A friend can
join after hole 1. The holes before that day stay empty.

A player plays one round at a time. When a player joins a round, the player
leaves each other round that is not finished. The app shows this before the
player joins.

When a shared round is finished, "Play the next round" starts a new round in
the same group on the server. The players of the last round are in it.

"Leave this round" in Settings removes you from the leaderboard of the round.
"Start over" deletes the solo data. "Delete my player" deletes the player and
all the data of the player from the server.

### The website

The website shows the round: the hole, the par and the target of today, the
scorecard and the leaderboard. Use it on a computer each day, so that you do
not pick up the phone to see the target.

1. In the app, open Settings. Tap **Use on your computer**. A solo round goes
   to the server first.
2. On the computer, open `phonegolf.com/link`.
3. Type the code from the app. The code works one time, for 10 minutes.

On the website, you can also sign your card. On a Mac, System Settings >
Screen Time shows the pickups of your iPhone.

## The screens

The phone apps have three primary screens:

- **Welcome.** The course, the normal day, the "Tee off" button, and "Join a
  friend's round". The player sees this screen only one time.
- **Round.** This is the home screen. It shows a scoreboard strip (the hole
  and its par, the target for today, the round to par) and the paper
  scorecard. The scorecard fits the width of the phone. In a shared round, the
  leaderboard is below the scorecard. The **Invite** button is at the top left.
- **Settings.** The handicap, this round and its players, "Use on your
  computer", the name, the past rounds, and "Start over". The gear icon opens
  this screen.

The home page of the website shows the same scoreboard strip, scorecard and
leaderboard. The website has no solo rounds.

## How each platform gets the score

| Platform | Number   | How the app gets it                                                    |
| -------- | -------- | ---------------------------------------------------------------------- |
| Android  | Unlocks  | Automatic. The app reads `KEYGUARD_HIDDEN` usage events about each hour. |
| iPhone   | Pickups  | iOS shows it on the card. For a shared round, the player types it (signs the card). |
| Web      | Either   | The player types it.                                                   |

### Android

Android records an event each time the lock screen closes. This is the same
count that Digital Wellbeing shows. A look at a notification on the lock screen
is not an unlock. The app needs the "Usage access" permission. The user gives
this permission in Settings.

The app sends the last 7 days each time that it runs. Thus, a missed run
corrects itself. If Android has no usage data for a day, the app does not send
a score for that day. A score that the player typed is not replaced by an
automatic score.

### iPhone

iOS does not count unlocks. The nearest number is "pickups". Apple does not
let an app read Screen Time data. A `DeviceActivityReport` extension can read
the data and show it on the screen. The extension runs in a sandbox. It cannot
send the data to the app or to the network.

Thus, the extension draws the round screen of the iPhone app: the scoreboard
strip, the scorecard and the leaderboard. The scorecard shows the pickups of
each day of the round. The player types nothing to see the card. In solo mode,
this is the full game.

A shared round needs the scores on the server, and the app cannot read them. Thus, in
a shared round, the player signs the card. The "Sign your card" button is between the
strip and the scorecard. It opens a table with one row for each hole that has
no signature. Each row shows the pickups, and the player types the number.
The player can also sign for today before the day is finished.
A count that the player did not sign for shows in grey, as a pencil mark. The
leaderboard uses signed scores only.

A notification each morning tells the player to sign the card for yesterday.
The app has a "Why do I type it?" screen that explains this limit to the
player.

## Project layout

```
api/          TypeScript API (Fastify, built-in node:sqlite). Also serves web/.
web/          Web leaderboard and score entry. Plain HTML, CSS and JS. No build step.
androidApp/   Android app (Kotlin, Jetpack Compose, WorkManager).
iosApp/       iOS app (SwiftUI) and the PickupsReport extension. XcodeGen project.yml.
Dockerfile    One image for the API and the web leaderboard.
```

## Sign-in (shared rounds)

The game does not use accounts. When a player goes online, the API makes a
secret player key. The app keeps the key. A browser signs in with a code from
the app (see "The website"). The browser gets its own key. "Sign out" on the
website deletes only the key of that browser.

To use the same player on a different phone, copy the key from Settings >
Advanced and paste it on the other phone. If a player loses the key, the
player loses that identity.

## Servers

| Server | Address | Used by |
| ------ | ------- | ------- |
| Prod | `https://phonegolf.com` | The store apps and the website |
| Dev | `https://dev.phonegolf.com` | Debug builds (`make ios-device`, `make ios-sim`) |
| Local | `http://localhost:3100` | `make api-dev`, the Android emulator |

Prod and dev have different databases. `phonegolf.makersundays.com` is the old
address of prod. It stays on, because installed builds use it.

## Links into the apps

Invite links (`/r/<code>`) open the app (Universal Links on iOS, App Links on
Android). The server gives the link files only when these variables are set:

| Variable | Example | File |
| -------- | ------- | ---- |
| `APPLE_APP_IDS` | `TEAMID.com.phonegolf.app` | `/.well-known/apple-app-site-association` |
| `ANDROID_CERT_SHA256` | `AB:CD:…` (the signing certificate) | `/.well-known/assetlinks.json` |

Set them as repository variables. `deploy.yml` writes them on the box. To test
an invite in the iOS simulator, open `phonegolf://r/<code>`.

## Homepage and store links

A visitor with no player sees the homepage at `/`. A player sees it at
`#/about`. The homepage tells what the game is and how it works. It has a
"Tee off" button:

- On a phone, the button opens the store for that phone.
- On a computer, the button shows a QR code. The code is the address
  `<site>/get`. `/get` sends an iPhone to the App Store and an Android phone
  to Google Play. If a store has no link, `/get` opens the homepage.

The store links come from these variables. Without them, the homepage shows
"Soon" for each store.

| Variable | Example |
| -------- | ------- |
| `APP_STORE_URL` | `https://apps.apple.com/app/id<number>` |
| `PLAY_STORE_URL` | `https://play.google.com/store/apps/details?id=com.phonegolf.app` |
| `FDROID_URL` | `https://f-droid.org/packages/com.phonegolf.app/` |

The homepage also links to `/android.apk`, the APK of the newest Android
release on GitHub. The variable `APK_GITHUB_REPO` (default
`ds17f/phone-golf`) sets the repository. See `docs/RELEASE.md`.

Set them as repository variables. `deploy.yml` writes them on the box.

## Local development

You need Node.js 22.13 or later, because the API uses `node:sqlite`.

1. Install the API packages: `make api-install`.
2. Start the API and the web leaderboard: `make api-dev`.
3. Open <http://localhost:3100>.
4. Run all tests: `make test`.

The dev port is 3100, because other local apps often use port 3000.

### Android

1. Start the emulator: `make android-emulator`. The command uses `-gpu host`,
   because SwiftShader crashes on this machine.
2. Install the debug app: `make android-install`. The debug app connects to
   `http://10.0.2.2:3100`, which is the host as the emulator sees it.
3. Give usage access from the app, or use this command:
   `adb shell appops set com.phonegolf.app.debug GET_USAGE_STATS allow`.
   The debug app has the ID `com.phonegolf.app.debug` and the name
   "Phone Golf Debug", thus it can be on the same phone as the Play app.

On the emulator, the lock screen is off by default. With no lock screen there
are no unlock events. Turn the lock screen on with
`adb shell locksettings set-disabled false`.

### iOS

You must build the iOS app on a Mac with Xcode 15 or later. On Linux, the
`make ios-*` commands copy the code to the Mac and run there over ssh. This is
the same method as the openmat monorepo.

1. Copy `.env.example` to `.env`. Set `IOS_HOST` to the Mac (`user@host`).
   Passwordless ssh (a key) to the Mac must work.
2. Set `IOS_KEYCHAIN_PASSWORD` in `.env` to the login password of the Mac
   user. `make ios-device` uses it to unlock the keychain of the Mac, so that
   the build can sign the app over ssh.
3. Copy `iosApp/Config/Local.xcconfig.example` to
   `iosApp/Config/Local.xcconfig`. Set `DEVELOPMENT_TEAM`.
4. Run `make ios-check`. It lists each problem and its fix.

| Command            | What it does                                              |
| ------------------ | --------------------------------------------------------- |
| `make ios-build`   | Builds the app for the iOS simulator.                     |
| `make ios-sim`     | Builds the app and starts it in the iOS simulator.        |
| `make ios-device`  | Builds, installs and starts the app on the connected iPhone. |
| `make ios-check`   | Checks the Mac and the `.env` settings.                   |

Debug builds use `https://dev.phonegolf.com` (`iosApp/Config/Debug.xcconfig`).
Release builds use `https://phonegolf.com` (`iosApp/Config/Release.xcconfig`).
To use the API on your computer, set `PG_API_BASE_URL` in
`iosApp/Config/Local.xcconfig` (see `Local.xcconfig.example`).

The App ID needs the Associated Domains capability. Automatic signing adds it
to debug builds. For the store build, make the "PhoneGolf AppStore" profile
again after you add the capability on the Apple Developer site.

The Family Controls entitlement works in development builds without approval.
For TestFlight and the App Store, Apple must approve the entitlement. Send the
request early, because the approval can take days or weeks. Use the "Family
Controls (Distribution)" request form on the Apple Developer site.

The Screen Time report does not work in the iOS Simulator. Use a real iPhone to
test the pickups report.

## Home server

You can run the API on a home server. Set `HOMELAB_HOST` and `GOLF_URL` in
`.env` (see `.env.example`).

- Deploy the current code: `make homelab-deploy`.
- Build and install the Android app for the home server:
  `make android-install-home ADB_DEVICE=<serial>`.

## Public deployment

The server runs at <https://phonegolf.com>, on the same box as deadly,
emma-shop, the Starlight Loft and Overhead. The deadly Caddy server is the only
process that uses ports 80 and 443. It sends the requests for `phonegolf.com`
to the container `phone-golf:3000`, and the requests for `dev.phonegolf.com`
to the container `phone-golf-dev:3000`, on the shared `web` network. The
routes are in the deadly repo (`docs/docs/developer/hosting-phone-golf.md`).

1. Merge a change to `api/` or `web/` into `main`. The workflow
   `build-images.yml` pushes the image `ghcr.io/ds17f/phone-golf/app`, with the
   short SHA as the tag.
2. Run `make publish` (or `make publish REF=<sha>`) for prod. Run
   `make publish-dev` for dev. The workflow `deploy.yml` copies
   `deploy/docker-compose.yml` to `/opt/phone-golf` (prod) or
   `/opt/phone-golf-dev` (dev) on the box and starts the container. Then it
   does a health check.

The SQLite databases are in `/opt/phone-golf/data` and
`/opt/phone-golf-dev/data` on the box.

The workflow needs the repository variable `PROD_HOST` (the IP address of the
box) and the secret `SSH_PRIVATE_KEY` (the key of the `deploy` user).

The release apps use `https://phonegolf.com`. To use a different address, set
the repository variable `API_BASE_URL` (Android) or change
`iosApp/Config/Release.xcconfig` (iOS), and release the apps again.

## Releases and the stores

`docs/RELEASE.md` tells you how to make a release, and lists the secrets and
the store steps. A tag `android/v1.2.3` or `ios/v1.2.3` starts a release.

The privacy policy is `web/privacy.html`, and the terms of use are
`web/terms.html`. The server gives them at <https://phonegolf.com/privacy> and
<https://phonegolf.com/terms>. The Settings of the apps link to them. The old
GitHub Pages addresses (`docs/`) send the browser to the new addresses.

## License

MIT. See `LICENSE`.

The SQLite database is in the `phone_golf_data` volume.

## Status

| Part          | Status                                                                 |
| ------------- | ---------------------------------------------------------------------- |
| API           | Done. 12 tests pass.                                                   |
| Web           | Done. Tested in a browser at desktop and phone width, light and dark.  |
| Android       | Done. Tested on an emulator: unlock count, sync, group, course, leaderboard, solo mode. |
| iOS           | Done. Tested on an iPhone. The store build needs the Family Controls approval from Apple. |
| Docker        | Done. The image builds and runs.                                       |
| Deployment    | The server runs at `phonegolf.makersundays.com`. `phonegolf.com` and `dev.phonegolf.com` need DNS and the deadly route. See "Public deployment". |
| Stores        | Not done. The release workflows are ready. See `docs/RELEASE.md`.      |

## Ideas for later

- Other formats: match play, skins, and a tournament across groups.
- Other numbers: screen time, notifications.
- A recovery method for a lost player key.
- A screenshot reader (OCR) on iPhone, to remove the step where the player
  types the number.
