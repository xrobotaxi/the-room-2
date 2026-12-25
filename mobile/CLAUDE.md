# 2Bot2 iPhone app

Handoff notes for Claude Code. The repository is public: never put keys, passwords, personal details or private connector links in it.

## What this is

The iPhone app for 2bot2.com. Expo SDK 58, expo-router, React Native 0.88, plain JavaScript. Bundle id `com.twobot2.app`. iPhone only (`supportsTablet: false`), portrait, dark.

- **This folder (`mobile/`)** is the app. Work on branch `app-plus` (pull request #274, into `ios-app-v1`).
- **The rest of the repository** is the website and server. It is on `main`, and merging to `main` deploys to the live site at once. App work and server work go on separate branches.
- The app talks to the live server (`lib/api.js`, `SITE`). A test address can be given with `EXPO_PUBLIC_API_BASE`.

## Working with the owner

- Not a programmer. Keep replies short and in plain words.
- Terminal steps: a short "Type:" line, then the command alone in a code block. One method, no extra steps, and do not switch methods midway.
- Do not ask again about things already done.
- New features go to testing accounts first, and to everyone only after approval.
- Ask before: merging to `main`, submitting to the App Store, changing production, spending money, sending messages, creating accounts. Never type or ask for passwords.
- Do not copy other apps' names or wording, and do not draw other companies' logos. Do not list Cursor, Hugging Face or Lovable among the AIs. Say "20+ AIs", not an exact number.

## Run it on the phone

1. `npm install` (or `npx expo install <package>` to add one)
2. `npx expo prebuild --platform ios` after adding a package with native code or changing `app.json`. For JavaScript-only changes, skip it.
3. Open `ios/*.xcworkspace` in Xcode, pick the signing team, set the scheme to **Release**, choose the phone, press Play.

`ios/` is made by prebuild and is not in Git: never edit it by hand. `npm run check` bundles the app without Xcode; run it after every change.

Expected noise: hundreds of Xcode warnings from React Native, Expo and Hermes (`Promise` / `fetch` "not declared"), and console lines such as `nw_connection_...`, `topHeaderHeightChange ... dropped` and `cannot add handler to 0 from 0`.

Do not run `npm audit fix --force`: it downgrades Expo. The four `overrides` in `package.json` already fix the known advisories.

## How the app is organised

Two views of one account:

- **Plus**: one AI at a time, `app/(app)/plus.js`
- **Pro**: rooms with several AIs, `app/(app)/index.js` and `app/(app)/room/[id].js`

Navigation rule: the menu button is always top left; the button top right (your picture) switches between Plus and Pro. In Plus without Pro it opens the upgrade screen.

| File | What it is |
|---|---|
| `app/_layout.js` | Session, theme, notification taps, quiet purchase restore on open |
| `app/(app)/plus.js` | Plus chat: model picker, image, video, photo edit, photo to video, web search, link summary, files, listen |
| `app/(app)/chats.js` | Chat history: search, delete |
| `app/(app)/bots.js`, `bot-edit.js` | Ready-made bots, and building your own |
| `app/(app)/welcome.js` | Welcome steps and the plans screen (`/welcome?plans=1` opens the plans directly, `?plans=pro` opens them on Pro) |
| `app/(app)/settings.js` | One Settings screen for both plans: plan, privacy, help, sign out, delete account |
| `components/SideMenu.js` | The one full-screen menu, shared by both views. Navigation, Pro, themes, Settings. No account items here |
| `components/VideoScreen.js` | Plays a clip after saving it to the phone; iPhone cannot stream it from the file link |
| `components/ui.js` | Icons, buttons, avatar |
| `lib/api.js` | Server calls, uploads, sign-in cookie |
| `lib/purchases.js` | App Store subscriptions (expo-iap) |
| `lib/plus.js`, `lib/theme.js` | Plan wording and Plus/Pro mode; theme colours |

Changing the theme redraws the whole app; `menuStaysOpen` in `SideMenu.js` keeps the menu open through it.

`user.plus_preview` from `/api/me` decides who sees the new layout: testing accounts, and people with an App Store plan. Everyone else keeps the old screens, so both must keep working.

## Server side of Plus

In `src/core.js` (search for `plus`), `src/apiai.js` (requests to the AI companies), `src/iap.js` (checks Apple's signed purchase records) and `src/http.js` (routes: `/api/plus...`, `/api/iap/apple`). API keys are settings on the host, never in the code. Run the server tests from the repository root with `node --test test/*.test.js`.

- Images, photo edits, search and voice typing use OpenAI. Video uses xAI. YouTube links are watched by Gemini. The chosen chat model only writes the text, or asks for one of these with a line such as `IMAGE:`, `VIDEO:`, `EDIT:`, `ANIMATE:` or `SEARCH:`.
- Daily limits per person: 20 images, 3 videos, 40 searches, 100 voice notes, 10 YouTube videos.

## Where things stand (24 December 2026)

Done and on the live server for testing accounts: Plus chat, model picker, images, video, search, files, voice, bots, chat history, photo edit, photo to video, link and YouTube summaries, purchase checking.

Still to check on a real phone: photo edit, photo to video, link and YouTube summaries, the merged menu and Settings, Back from the plans screen.

Not done:

- The three subscriptions do not exist in App Store Connect yet: `com.twobot2.app.plus.weekly`, `com.twobot2.app.plus.yearly`, `com.twobot2.app.pro.weekly`, in one group with Pro at level 1. Until then nobody can buy; testing accounts get in without paying.
- Renewals and refunds are only noticed when the app opens (no App Store Server Notifications).
- Plus has no limits of its own yet, and expensive models count the same as cheap ones.
- App Store release of this version, planned together with moving the developer account to the company.
- Pro rooms still open videos through the share sheet instead of `VideoScreen`.
- Ideas not started: prompt library, deep thinking mode, live voice chat, iPad and web, AI keyboard.
