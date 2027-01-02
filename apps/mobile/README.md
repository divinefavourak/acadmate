# Acadmate for Android

Practice and mocks without internet. The engine is `apps/core` and the screens are `apps/ui/src/own`, the same as "My own computer" in the Windows app. Here they run inside the page, with no server.

- `src/store.ts`: keeps subjects and work in the phone's private files.
- `src/net.ts`: asks the website through Android.
- `src/main.tsx`: starts the engine, and handles Android's back button.
- `check/`: uses the whole app on an emulator, with a pretend website. GitHub runs it on every pull request.

## Trying it

Download **Acadmate-Android** from a "Build Android app" run on GitHub, unzip it, and open `Acadmate-test.apk` on a phone. It uses the live website. Each build has a new test signature, so remove the last one first. That also removes its results.

In a browser here, with the pretend website. A browser can't reach the live one.

```bash
mkdir -p /tmp/check && node check/website.ts /tmp/check
```

It makes a new key each time it starts, so leave it running. Then, in another terminal:

```bash
ACADMATE_API=http://127.0.0.1:4798 ACADMATE_LICENCE_PUBLIC_KEY="$(cat /tmp/check/key.txt)" npm run build && npx vite preview
```

Press **Show my code**, then open `http://127.0.0.1:4798/type-code` to link it.

## Rules

- No prices, payment details or links to pay. Google doesn't allow them for an app like this. Students buy on the website.
- The app's id, `ng.com.acadmate.app`, can never change once it is on the Play Store.
- The version comes from `package.json` and must go up for each release.
