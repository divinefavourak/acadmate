# Acadmate for Android

Practice and mocks without internet. The engine is `apps/core` and the screens are `apps/ui/src/own`, the same as "My own computer" in the Windows app. Here they run inside the page, with no server.

- `src/store.ts`: keeps subjects and work in the phone's private files.
- `src/net.ts`: asks the website through Android.
- `src/main.tsx`: starts the engine, and handles Android's back button.
- `check/`: uses the whole app on an emulator, with a pretend website. GitHub runs it on every pull request.

## Trying it

Download **Acadmate-Android** from a "Build Android app" run on GitHub, unzip it, and open `Acadmate-test.apk` on a phone. It uses the live website. Each build has a new test signature, so remove the last one first. That also removes its results.

In a browser here: `npm run build`, then serve `dist`.

## Rules

- No prices, payment details or links to pay. Google doesn't allow them for an app like this. Students buy on the website.
- The app's id, `ng.com.acadmate.app`, can never change once it is on the Play Store.
- The version comes from `package.json` and must go up for each release.
