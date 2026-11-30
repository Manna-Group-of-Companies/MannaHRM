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
| Orientation | Portrait, as on Android |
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

## What this does not cover

- **App Store review.** This makes builds and can put them in TestFlight. Publishing
  to the public App Store is a separate submission in App Store Connect.
- **Android.** That is still built on Windows with the release keystore (`app/README.md`).
