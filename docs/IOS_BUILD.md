# The phone app on iPhone: building the .ipa on GitHub

`.github/workflows/ios-ipa.yml` builds `app/` (Manna HR) for iOS on a **hosted Mac**
and keeps the signed **.ipa** on the run. Nobody needs a Mac.

Signing goes through the **App Store Connect API**, the same way the field-sales app
next door does it (`SALES_DASHBOARD/.github/workflows/ios-testflight.yml`,
`SALES_DASHBOARD/docs/IOS_RELEASE.md`). The run registers the App ID if it is missing
and creates the distribution certificate and provisioning profile itself.

## The app on iOS

| | |
|---|---|
| Bundle ID | `com.mannagroup.mannahr`. iOS does not allow the underscores in Android's `com.mannagroup.manna_hr_app` |
| Name on the home screen | Manna HR |
| Version | `pubspec.yaml`'s (2.1.6). The build number is the workflow's run number |
| Permissions asked | Camera (the punch photo, front camera) and location while in use (the punch's place). Microphone is declared only because the camera plugin links it. The app records no sound (`enableAudio: false`) |
| Devices | iPhone only (no iPad), portrait, as on Android |
| Icon | `assets/icon/app_icon.png`, through `flutter_launcher_icons` (`ios: true`, no transparency) |

## Once, before the first run

1. **Apple Developer Program**: the paid membership the field-sales app uses. One
   account can sign both apps.
2. **An App Store Connect API key** with the **App Manager** role (App Store Connect →
   Users and Access → Integrations → App Store Connect API). If the field-sales app
   already has one, use the same key.
3. **For TestFlight / App Store only:** create the app in App Store Connect (Apps → +
   → New App), with bundle ID `com.mannagroup.mannahr` and name *Manna HR*. The bundle
   ID shows in the list after the first run has registered it, or register it yourself
   under Certificates, Identifiers & Profiles → Identifiers. An ad-hoc build does not
   need the app record.
4. **For ad-hoc only:** register each iPhone that will install the app (Certificates,
   Identifiers & Profiles → Devices, with its UDID). The profile is made with the
   devices registered at that moment. **After adding a phone, delete the ad-hoc
   profile for `com.mannagroup.mannahr`** in the portal, so the next run makes a new
   profile that includes the new phone.

## The four secrets

**GitHub → this repository → Settings → Secrets and variables → Actions → New
repository secret.** They are the same four the field-sales repository uses, with
the same values.

| Secret | What it is |
|---|---|
| `APP_STORE_CONNECT_ISSUER_ID` | The **Issuer ID** above the API key table |
| `APP_STORE_CONNECT_KEY_IDENTIFIER` | The API key's **Key ID** |
| `APP_STORE_CONNECT_PRIVATE_KEY` | The whole `AuthKey_XXXX.p8` file, `-----BEGIN PRIVATE KEY-----` line included. Apple lets you download it only once |
| `CERTIFICATE_PRIVATE_KEY` | The RSA key the tooling signs the certificate request with. **Use the same one as SALES_DASHBOARD**, so both apps share one distribution certificate: Apple allows only a few per account, and a new key would make a new certificate each time |

If the field-sales repository has none of these yet, make a new RSA key once with
`ssh-keygen -t rsa -b 2048 -m PEM -f cert_key -q -N ""`, keep `cert_key` somewhere
safe, and put it in both repositories.

## Running it

**Actions → iOS build (.ipa) → Run workflow**, choose the branch, then:

- **distribution**
  - `app-store` (default): installs only through TestFlight or the App Store.
  - `ad-hoc`: installs straight onto the registered iPhones.
- **Also upload to TestFlight**: ticks only work with `app-store`. Testers then get it
  in the TestFlight app.
- **notes**: what TestFlight testers are told.

A run takes about 15–20 minutes. Its `flutter test` step must pass first. When it
finishes, the **.ipa** is under the run's **Artifacts**, kept for 30 days, as
`manna-hr-ios-<distribution>-<version>-<build>`. The download is a zip with the .ipa
inside.

The workflow appears in the Actions list only once this file is on `main`, GitHub's
rule for manually-run workflows. After that it can be run on any branch.

## Building on a Mac instead

The same project builds in Xcode. On the Mac:

1. Xcode (latest) and Flutter **3.50.1**. Run `flutter doctor`; the iOS lines must be green.
2. `cd app && flutter pub get && flutter test`.
3. `open ios/Runner.xcworkspace` → *Runner* target → **Signing & Capabilities**: tick
   *Automatically manage signing*, pick the company's **Team**. The bundle ID is already
   `com.mannagroup.mannahr`.
4. The first `flutter build` / `flutter run` writes `ios/Podfile` (and `Podfile.lock`)
   for the plugins. **Commit both, together with the Team ID** that Xcode puts in
   `project.pbxproj`, so the next build is the same.

### Sideloading for testing (the iPhones on your desk)

- Turn on **Developer Mode** on each iPhone (Settings → Privacy & Security, iOS 16 and later).
- Plug a phone in and run `flutter run --release`, or press ▶ in Xcode with the phone selected.
- With the company's **paid** team the build keeps working for the testing days. A free
  personal team's build stops after 7 days.
- For phones you can't plug in: **Product → Archive → Distribute App → Release Testing**
  (ad-hoc). It installs only on iPhones whose UDIDs are registered in the account.

### TestFlight

1. App Store Connect → **Apps → + New App**: iOS, name *Manna HR*, bundle ID
   `com.mannagroup.mannahr`, SKU e.g. `manna-hr`.
2. In Xcode: **Product → Archive → Distribute App → App Store Connect → Upload**.
   Each upload needs a new build number: raise `version:` in `pubspec.yaml`
   (`2.1.6+9` → `2.1.6+10`).
3. **Internal testers** (people in the App Store Connect team) get it in minutes.
   **External testers** need a short beta review first, usually within a day.

### The App Store, and what review will look at

- **This is an employees-only app.** Apple often refuses a public listing for an app
  only one company's staff can use (guidelines 3.2 and 4.2). Ask for **Unlisted App
  Distribution** (an App Store Connect request form), and publish it with the link
  only. Staff install it from the App Store, but nobody can find it by search. Ask
  early: approval of the request takes a few days.
- **Sign-in for the reviewer.** Review notes must give a working email and password.
  Use a test employee on the site, never a real person's login.
- **The geofence.** The reviewer is not at a Manna site, so a punch will be refused as
  "too far". Say so in the notes, with a short screen recording of a punch at a site,
  or give the test employee a location the reviewer can punch from.
- **Privacy.** You need a **privacy policy URL**. The page is
  `client/public/privacy-policy.html`, which the HR website serves without a sign-in
  at `https://hrm.mannarubber.com/privacy-policy`. The *App Privacy* answers in App
  Store Connect must declare what the app collects for the employer:
  - name and email (the login);
  - precise location;
  - a photo (the punch selfie);
  - the device model, but no identifier.

  None of it is for tracking or advertising. The plugins carry Apple's privacy
  manifests themselves.
- **Account deletion.** Not required: accounts are made by HR, not in the app.
- **Screenshots.** You need 6.9-inch iPhone screenshots (iPhone 16/17 Pro Max size).
  The simulator can take them.
- **Export compliance.** `ITSAppUsesNonExemptEncryption = NO` is already in
  `Info.plist` (HTTPS only), so App Store Connect doesn't ask.

## What this does not cover

- **App Store review.** This makes builds and can put them in TestFlight. Publishing
  to the public App Store is a separate submission in App Store Connect.
- **Android.** That is still built on Windows with the release keystore (`app/README.md`).
