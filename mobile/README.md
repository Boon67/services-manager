# Services Manager — Mobile (Technician "My Day")

Real Flutter app (scaffolded via `flutter create`, not hand-rolled) that talks
to the **same backend** the web console uses — there is no separate mobile
API. Screens: My Day (job list) → Job Detail (status transitions) → Price Book
(read-only lookup). Invoicing/payment capture is intentionally left to the web
console (dispatcher/office role), not duplicated here.

## Running against the Raspberry Pi server

The app talks to the Next.js server on the Pi (see the root README). Technicians
sign in with the username/password the owner created for them on the web
console's **Users** page; the session token is stored in the iOS Keychain /
Android Keystore and sent as `Authorization: Bearer <token>`.

```bash
cd mobile
flutter pub get
flutter run --dart-define=SM_BASE_URL=http://<pi-ip>:3000
```

`SM_BASE_URL` only sets the default — the server address can also be edited on
the sign-in screen. The phone must be on the same network as the Pi (plain HTTP
is allowed for local-network addresses only; iOS will ask for Local Network
permission on first use).

Accounts with a temporary password (new users, or after an owner reset) are
asked to choose a new password right after signing in.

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
