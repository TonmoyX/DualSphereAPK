# DualSphere — Android & iOS app (DSAPK)

This is the React Native (Expo SDK 58 + Expo Router) app for DualSphere. It uses the same backend as the website
(`https://backend-dualsphere-2.onrender.com`), and its screens follow the website's phone layout.

## Run it on your phone (development)

```bash
npm install
npx expo start          # scan the QR code with the Expo Go app (Android) or the Camera app (iOS)
```

To use a backend running on your Mac, create `.env.local` (gitignored) with your Mac's Wi-Fi IP:

```
EXPO_PUBLIC_API_URL=http://192.168.x.x:4000
```

Checks: `npx tsc --noEmit` · `npx expo lint` · `npx expo-doctor`

## Build for the stores (EAS cloud: no Android Studio or Xcode needed)

1. Create a free account at https://expo.dev, then run `npx eas-cli@latest login`.
2. Link the project once: `npx eas-cli@latest init`. This adds `extra.eas.projectId` to `app.json`.
3. Build:
   - **APK for testing** (install directly on a phone): `npm run build:apk`
   - **AAB for Google Play**: `npm run build:aab`
   - **iOS (App Store)**: `npm run build:ios` (needs an Apple Developer account, $99/year)

   EAS creates and stores the Android signing key for you. Keep the same Expo account for all builds. Every Play
   Store update must be signed with the same key.

## Publish on Google Play

1. Open a Google Play Console developer account ($25 one-time): https://play.google.com/console
2. Create the app: name **DualSphere**, package **com.dualsphere.app**.
3. Upload the `.aab` from `npm run build:aab` to **Testing → Internal testing**, then to Production. You can also
   use `npx eas-cli@latest submit -p android` after you add a Google service-account key.
4. Fill in the store listing:
   - App icon 512×512 (`assets/icon.png` resized), feature graphic 1024×500, and at least 2 phone screenshots.
   - **Privacy policy URL:** https://dualsphere.onrender.com/privacy
   - **Delete account URL:** https://dualsphere.onrender.com/settings?tab=security. Accounts can also be deleted
     in the app under Menu → Settings & privacy → Delete account.
   - **Data safety:** declare that the app collects:
     - email, name, date of birth and gender (account)
     - photos and videos (user content)
     - messages
     - app interactions

     Data is encrypted in transit (HTTPS). Users can request deletion.
   - **Content rating:** social / user-generated content, with reporting and blocking available.
   - **Target audience:** 13+ (the sign-up form asks for a date of birth).

## Versioning

`eas.json` uses `appVersionSource: remote` and `autoIncrement` on production builds, so the Android `versionCode`
and iOS `buildNumber` go up automatically. Change `version` in `app.json` (for example 1.0.0 → 1.1.0) when you
ship a feature release.

## What's in the app

- **Sign-in:** log in (with 2FA), sign up, email-verification banner, suspension screen with appeal.
- **Bottom bar:** Home · Reels · Friends · Communities · Notifications · You. Top bar: logo · search · messages.
- **Feed:**
  - Filter pill: Everything / Identity / Anonymous / Communities.
  - Stories (view, reply, add), composer, ranked feed, and views.
- **Posts:**
  - Like, comment (replies; reply as "Anonymous · Author"), share or repost, and save.
  - Owner tools: edit, hide likes, who can share, delete.
  - Feed tools: hide post, snooze author, report, remove tag.
  - Instagram-style likes list.
- **People and groups:**
  - Profiles: cover and avatar upload, edit profile, friend / follow / message, block, report.
  - Friends: requests, suggestions, list. Communities: discover, join, post.
- **Messages:**
  - Inbox and message requests, live chat, typing and read status.
  - Photos and videos, animated hearts and emoji (Noto), reactions, emoji picker, replies, unsend, anonymous messages in groups.
  - Voice and video calls, 1:1 and group (WebRTC mesh): mute, camera, flip, speaker, minimize, join banner.
- **Account:** settings (privacy, delete account), saved posts, my anonymous posts.

**Calls need a real build.** Expo Go doesn't include WebRTC, so calls only work in an EAS build
(`npm run build:apk`, or `npx eas-cli@latest build --profile development` for a dev client) and in the web preview.

**Not in the app yet:** push notifications (`expo-notifications`).

## Rules for this project

See [AGENTS.md](AGENTS.md):
- Install packages with `npx expo install`.
- Routes live in `src/app/`.
- Never edit `ios/` or `android/` by hand.
