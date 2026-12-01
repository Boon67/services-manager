# Services Manager — Mobile (Technician "My Day")

Real Flutter app (scaffolded via `flutter create`, not hand-rolled) that talks
to the **same backend** the web console uses — there is no separate mobile
API. Screens: My Day (job list) → Job Detail (status transitions) → Price Book
(read-only lookup). Invoicing/payment capture is intentionally left to the web
console (dispatcher/office role), not duplicated here.

## Running locally (against `npm run dev`)

```bash
cd mobile
flutter run   # pick iOS Simulator or a connected device
```

Local dev is the default (no flags needed) — matches the web app's local-dev
no-auth fallback. No `SM_PAT` needed.

## Running against the deployed SPCS app

The deployed app URL is already baked into `lib/api_client.dart`
(`deployedBaseUrl`). Run with `SM_USE_DEPLOYED=true` and the demo
technician's Programmatic Access Token:

```bash
flutter run --dart-define=SM_USE_DEPLOYED=true --dart-define=SM_PAT="$(cat /tmp/sm_mobile_pat.txt)"
```

The token is never committed to source — it's read at build/run time only.
The deployed endpoint and this exact flow (PAT header → caller's-rights OAuth
resolution → real Postgres query) have already been validated end-to-end via
curl against the live app.

## iOS Simulator prerequisite

Building/running for iOS Simulator requires the **full Xcode app** (not just
Xcode Command Line Tools). Install Xcode from the App Store, then run:

```bash
sudo xcode-select --switch /Applications/Xcode.app/Contents/Developer
sudo xcodebuild -runFirstLaunch
open -a Simulator
flutter run
```

`flutter analyze` and `flutter create` do **not** require Xcode — only the
actual simulator/device build step does. This is a one-time manual step for
whoever runs the demo; it's not something that can be scripted headlessly.
