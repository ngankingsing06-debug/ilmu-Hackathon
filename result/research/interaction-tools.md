# Interaction-layer tools research (mobile-first PWA: photo-based receiving, confirmation, editing numbers, WhatsApp ordering)

Research date: 2026-11-28. Method: primary sources only (GitHub repositories' READMEs / source code / issues, npm registry metadata, MDN's browser-compat-data, the WebKit blog and Bugzilla, official docs for Next.js / shadcn / Base UI / Serwist, the official WhatsApp FAQ), with a URL after each conclusion. Anything that could not be verified from a primary source is marked **(unverified)**, and my own inferences are marked **(inference)**.
No package was installed, cloned or run, and nothing was tested on a real device. Browser support versions were read from the JSON on the main branch of https://github.com/mdn/browser-compat-data (BCD for short below); star counts and dates are what `gh` returned on 2026-11-28.
Premise: the tech stack is set as TypeScript + Next.js App Router (React 19) + Supabase + Vercel, and must support Android Chrome and iPhone Safari (including added to the Home Screen). Next.js 16's own browser floor is Safari 16.4+, Chrome 111+ (https://nextjs.org/blog/next-16 ), and the judgements below use this floor.

---

## 1. Conclusions first

| # | Need | Recommendation | One-line reason |
|---|---|---|---|
| 1 | Taking photos | **Use** the native `<input type="file" accept="image/*" capture="environment">`; **do not use** react-webcam | No camera permission needed; in an iOS Home Screen PWA, `getUserMedia` permission is not remembered |
| 2 | Shrinking images to 1600 px | **Use** compressorjs; optionally image-blob-reduce (pica) or the zero-dependency `createImageBitmap`; **do not use** browser-image-compression | compressorjs was still releasing in 2026-10 and handles EXIF orientation itself; the latter has not been updated since 2023 and has an iOS black-image issue |
| 3 | Bottom drawer | **Use** the shadcn Drawer (Base UI version); **do not use** vaul | vaul's README says it is unmaintained; shadcn's Drawer has switched to Base UI |
| 4 | Toast with Undo | **Use** sonner (via shadcn) | Zero dependencies, supports React 19, `action` button built in |
| 5 | Quantity stepper | **Use** Base UI `NumberField`, with our own large-button styling | The source code has press-and-hold repeat (every 60 ms after 400 ms); shadcn has no ready-made stepper |
| 6 | Animation | Start with CSS; **optionally** `motion` (LazyMotion) when needed; **do not use** anime.js | motion has `reducedMotion="user"`; anime.js is imperative, and no reduced-motion support can be found in its repository |
| 7 | Swipe gestures | **Do not use** @use-gesture/react; main actions use buttons, with swiping at most an optional shortcut | use-gesture has had no release since 2024-03; swiping is a hidden gesture with a high cost of accidental triggers (inference) |
| 8 | Haptic feedback | On Android, use `navigator.vibrate` directly; on iOS, **optionally** ios-haptics; the design must not rely on haptics | Safari / iOS do not support `vibrate`; iOS can only borrow a switch control to vibrate at the instant the user taps |
| 9 | PWA + offline | Use Next's built-in manifest; offline caching **optionally** with Serwist (`@serwist/turbopack`); for the offline queue, **use** idb to build our own outbox; **do not use** next-pwa | Safari has no Background Sync; both next-pwa forks have stopped updating |
| 10 | i18n | **Use** next-intl (without i18n routing, locale stored in a cookie) | 4.16.2 (2026-11-25), supports Next 16 / React 19 / Server Components / ICU plurals |
| 11 | Component base | **Use** shadcn/ui, choosing the Base UI version | Drawer, Sonner and Input OTP are all there; the Radix version's Drawer is still vaul |
| 12 | WhatsApp ordering | **Use** `https://wa.me/<number>?text=` (text only); for photos, **optionally** use Web Share, or put a link in the text | The official FAQ has only a `text` parameter; on iOS, `navigator.share` with both text and files has an unfixed bug |

---

## 2. Notes on each need

### 2.1 Taking photos: `<input capture>` vs. `getUserMedia`

- **Native input**: the `capture` attribute specifies which camera to use to take a new photo, with values `user` / `environment` (https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/capture ). BCD: Chrome Android 25+, iOS Safari 10+; desktop Chrome / Safari do not support it and fall back to the ordinary file picker (`html/elements/input.json` → `capture`).
  - It opens the system camera UI; flash, focus and zoom are provided by the system, and the page needs no camera permission (inference: MDN only says the system shows a capture UI, without listing these one by one).
  - With `capture`, the user cannot choose from the photo library. To allow "add one from the library", add a second input without `capture` (inference).
  - Whether it can open the camera properly inside an iOS Home Screen PWA: no positive statement from WebKit was found **(unverified, test on a real device on day 1)**.
- **getUserMedia**: BCD records support from Safari 11+. Known problems:
  - Camera permission in an iOS Home Screen PWA does not persist. WebKit bug 215884 is titled "getUserMedia recurring permissions prompts in standalone when hash changes", status RESOLVED / CONFIGURATION CHANGED, but comments continued until 2026-10: in 2025-06 (iOS 18.5) someone reported that after granting permission in Safari, opening the installed PWA still asked again; in 2026-02 WebKit engineer youenn replied that this is a different issue ("having persistent permission in PWA when persistent permission is set in Safari"); on 2026-10-12 someone said a new bug had been opened: the Home Screen app does not keep permission after a cold start (https://bugs.webkit.org/show_bug.cgi?id=215884 ). The new bug's number was not found.
  - In the same bug, youenn explained in 2020-09 that hash navigation stops all capture tracks and resets the permission. So when using `getUserMedia`, the camera page must not have route changes.
  - Torch: in WebKit bug 243075, engineer Eric Carlson confirmed on 2024-08-07 that `torch` support had been added, and someone reported it working on iOS 17.5.1; there is no official statement of which version it starts from (https://bugs.webkit.org/show_bug.cgi?id=243075 ). `ImageCapture` only arrived in Safari 18.4 (BCD `api/ImageCapture.json`).

| Candidate | Repository | License | Last push / latest version | Stars | Conclusion |
|---|---|---|---|---|---|
| react-webcam | https://github.com/mozmorris/react-webcam | MIT | Push 2026-03-10, but the last code commit was 2024-01; npm 7.2.0 (2023-10-25) | 1,753 | **Do not use** |

- What react-webcam actually does: wraps `<video>` + `getUserMedia`, and `getScreenshot()` draws the current frame to a canvas and returns base64 (README). 67 open issues, including #416 (updated 2026-09, open): "iOS and Android report a landscape track while the browser draws a portrait frame, so capture is sideways or wrongly cropped". Screenshot resolution depends on the video stream, not the camera's full resolution (inference).
- **Conclusion**: for all three kinds of receiving photos (invoices, ingredients, expiry labels), use the native input. `getUserMedia` is only needed if we later do "continuous barcode scanning / live framing guide", which is not done within the week.

### 2.2 Shrink to about 1600 px on the long side before upload, with correct orientation

| Candidate | Repository | License | Latest version | Stars | What it does | Conclusion |
|---|---|---|---|---|---|---|
| compressorjs | https://github.com/fengyuanchen/compressorjs | MIT | v1.4.0 (2026-10-01) | 5,785 | Scales and re-encodes with canvas; `maxWidth` / `maxHeight` / `quality`; `checkOrientation` reads JPEG EXIF orientation and rotates automatically. Depends on 2 small packages | **Use** |
| image-blob-reduce + pica | https://github.com/nodeca/image-blob-reduce , https://github.com/nodeca/pica | MIT | 5.0.1 (2026-07-06) / pica 10.0.3 (2026-08-15) | 316 / 4,162 | pica does high-quality scaling with web worker / wasm / `createImageBitmap`; image-blob-reduce sits on top, handles JPEG orientation and keeps metadata, `toBlob(blob, { max: 1600 })` | **Optional** (switch to it if small text on labels is unclear) |
| browser-image-compression | https://github.com/Donaldcwl/browser-image-compression | MIT | v2.0.2 (2023-03-06), last push 2024-03 | 1,721 | `maxWidthOrHeight` + `maxSizeMB`, can use a web worker | **Do not use** |

- compressorjs caveats (README): EXIF information is stripped after compression; for very large images ("greater than 10 MB") it recommends turning off `checkOrientation` to avoid running out of memory; Safari does not support converting to `image/webp`, so output JPEG. A source comment explains that it first resets the EXIF orientation to 1 and then rotates itself, because "some iOS browsers will render image with its orientation" (`src/index.js`), i.e. to prevent rotating twice.
- Why not browser-image-compression: 65 open issues, including #190 "Black image after compression on iOS" and #205 black images over 10 MB on iPad Safari, neither closed; the web worker loads the library file from `cdn.jsdelivr.net` by default (the `libURL` note in the README), which breaks both offline use and CSP.
- **Zero-dependency approach (optional)**: `createImageBitmap(file, { imageOrientation: 'from-image', resizeWidth, resizeQuality: 'high' })` → draw to canvas → `canvas.toBlob(cb, 'image/jpeg', 0.85)`. BCD: the resize options of `createImageBitmap` are Safari 15+; the value `imageOrientation: 'from-image'` is Safari 16+, Chrome 112+; webp output from `toBlob` is not supported in Safari. All within Next 16's floor, but not verified on a real device **(unverified)**.
- iOS canvas limit: MDN says "iOS devices limit the canvas size to only 4,096 x 4,096 pixels", beyond which drawing commands fail (https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/canvas ). The target canvas is only 1600 px, so this will not be hit (inference).
- Whether HEIC from the iPhone photo library is already converted to JPEG when picked via `accept="image/*"`: no primary source found **(unverified)**.

### 2.3 Bottom drawer / confirmation panel

| Candidate | Repository | License | Latest version | Stars | Conclusion |
|---|---|---|---|---|---|
| vaul | https://github.com/emilkowalski/vaul | MIT | v1.1.2 (2024-12-14); last commit 2025-10-03, with the commit message "Explain maintenance" | 8,802 | **Do not use** |
| Base UI Drawer | https://github.com/mui/base-ui | MIT | `@base-ui/react` 1.9.0 (2026-10-09), still pushed to today | 11,516 | **Use** (via shadcn) |

- The whole of vaul's README is one paragraph: "This repo is unmaintained. I might come back to it at some point, but not in the near future.". 163 open issues, 32 of which mention iOS, e.g. #652 "Buttons inside Drawer not clickable when tapping directly on text (iOS Safari)" (2026-06), #641 "Background Scroll Bleed When Drawer Is Open on iOS" (2026-02). A confirmation button that cannot be tapped is exactly the problem we fear most.
- Base UI Drawer (https://base-ui.com/react/components/drawer ): supports swipe-down to close (`swipeDirection` defaults to `"down"`), `snapPoints` and nested drawers; when the drawer has an input, `<Drawer.VirtualKeyboardProvider>` handles the soft keyboard. The docs have no specific iOS notes.
- shadcn's Drawer docs state "The drawer component now uses Base UI instead of Vaul", and require adding the global style `body { position: relative; }` to fix the overlay behaviour on iOS Safari (https://ui.shadcn.com/docs/components/drawer ). Checked in the source: `apps/v4/registry/bases/base/ui/drawer.tsx` imports `@base-ui/react/drawer`, while `bases/radix/ui/drawer.tsx` still imports `from "vaul"`.
- Design note (inference): for confirmation panels, turn off "tap overlay to close" and "swipe down to close", or make closing equivalent to "Cancel", so that a floury hand's accidental swipe does not confirm a verdict.

### 2.4 Toast with Undo

| Candidate | Repository | License | Latest version | Stars | Conclusion |
|---|---|---|---|---|---|
| sonner | https://github.com/emilkowalski/sonner | MIT | v2.0.8 (2026-08-09) | 13,319 | **Use** |

- npm metadata: zero runtime dependencies, peer `react ^18 || ^19`. Same author as vaul, but sonner is still releasing; there are 0 open issues mentioning iOS.
- Docs (https://sonner.emilkowal.ski/toast ): `action` renders a primary button which, when tapped, closes the toast and runs `onClick`; default `duration` 4000 ms, default position `bottom-right`; there are `onDismiss` / `onAutoClose` callbacks.
- Both shadcn bases have `sonner.tsx`. The Base UI base also has a `toast.tsx` built on `@base-ui/react/toast`, which uses `actionProps` for the Undo button (fetching https://ui.shadcn.com/docs/components/sonner returned the content of the Toast page; both source files were checked under `apps/v4/registry/bases/base/ui/`). Either one will do; sonner has more documentation.
- Design note (inference): on phones, change the position to `top-center` or `bottom-center`, and raise the Undo `duration` to 6–8 seconds. The business logic for Undo (delayed commit or compensating action) has to be written by us; the library only provides the button.

### 2.5 Quantity stepper

- **Base UI NumberField** (https://base-ui.com/react/components/number-field ): parts are `Root` / `Group` / `Decrement` / `Input` / `Increment` / `ScrubArea`; props include `step`, `min`, `max`, `format` (`Intl.NumberFormatOptions`), `snapOnStep`.
  - Press-and-hold repeat: not in the docs, but in the source. `packages/react/src/number-field/utils/constants.ts` defines `START_AUTO_CHANGE_DELAY = 400` and `CHANGE_VALUE_TICK_DELAY = 60`, and `useNumberFieldStepperButton.ts` uses `usePressAndHold` and distinguishes touch-type pointers (https://github.com/mui/base-ui/tree/master/packages/react/src/number-field ).
- shadcn's component list has no number-field (the `apps/v4/registry/bases/base/ui/` directory), so use the Base UI primitive directly with our own styles. Having chosen shadcn's Base UI version, `@base-ui/react` is already a dependency, so no extra package is installed.
- `minwork/use-long-press`: the repository is archived, last release 2021; **do not use**.
- Design note (inference): plus/minus buttons at least 56 px square, on either side of the number; the middle number can be tapped to type directly (kg uses `inputMode="decimal"`); repeating every 60 ms is on the fast side, and with a step of 0.1 kg it is easy to overshoot, so try it on a real device.

### 2.6 Animation

| Candidate | Repository | License | Latest version | Stars | Conclusion |
|---|---|---|---|---|---|
| motion (formerly framer-motion) | https://github.com/motiondivision/motion | MIT | npm 14.14.0 (2026-11-13) | 35,709 | **Optional** |
| anime.js v4 | https://github.com/juliangarnier/anime | MIT | v4.5.0 (2026-06-22) | 75,194 | **Do not use** |

- motion: peer `react ^18 || ^19`, only 8 open issues. Reduced motion: `<MotionConfig reducedMotion="user">` follows the system setting, automatically turning off transform and layout animations while keeping opacity and colour; there is also `useReducedMotion()` (https://motion.dev/docs/react-accessibility ). Size: the full `motion` component is at least 43 kb; `LazyMotion` + `m` is about 5 kb on first load, `domAnimation` adds another 24 kb, `domMax` adds 38 kb (drag and layout animations need `domMax`; this point is from memory, unverified) (https://motion.dev/docs/react-reduce-bundle-size ).
- anime.js: the official React usage is `useEffect` + `createScope()`, with `scope.revert()` on unmount, an imperative style (https://animejs.com/documentation/getting-started/using-with-react ); this page does not mention React 19 or reduced motion, and searching the repository for `prefers-reduced-motion` returns 0 results. Suited to showcase animations, not to state-driven UI.
- **Conclusion**: within the week, start with CSS transitions plus the enter/exit animations built into the components, and add one global `@media (prefers-reduced-motion: reduce)`. Install motion only when doing card dragging or list reordering, and use `LazyMotion`.

### 2.7 Touch gestures (swipe to accept / reject)

| Candidate | Repository | License | Latest version | Stars | Conclusion |
|---|---|---|---|---|---|
| @use-gesture/react | https://github.com/pmndrs/use-gesture | MIT | 10.3.1 (2024-03-21), no commits since | 9,625 | **Do not use** |

- The peer says `react >= 16.8.0`, so it installs under React 19, but there has been no release for two and a half years, with 57 open issues; the README also requires setting `touch-action` on draggable elements, otherwise it conflicts with native scrolling.
- If we really want swiping, motion has it built in: `drag="x"`, `dragConstraints`, `dragDirectionLock`, and `info.offset` / `info.velocity` in `onDragEnd` to judge whether the threshold was passed (https://motion.dev/docs/react-drag ).
- **Is swiping worth it (inference, no source)**: not recommended as the main action. Reasons: swiping is an invisible gesture that new Staff will not know about; with wet or floury hands it is easy to fail to swipe or to swipe wrongly; "Reject" is an action with consequences; horizontal swipes compete with vertical page scrolling and the browser's edge back-gesture. Recommendation: the main actions are two large buttons (Accept / Reject) plus an Undo toast; swiping is at most a shortcut for experienced users, and the same button path must always exist.

### 2.8 Haptic feedback

- `navigator.vibrate` (BCD `api/Navigator.json` → `vibrate`): Chrome Android 32+, requiring a user gesture since Chrome 60, otherwise it returns `false`; **not supported in Safari / iOS Safari**; Firefox Android returns `true` but does not vibrate. MDN also says it needs sticky user activation, and may not vibrate in silent or Do Not Disturb mode (https://developer.mozilla.org/en-US/docs/Web/API/Navigator/vibrate ).
- The only route on iOS: the official WebKit blog says "WebKit for Safari on iOS 18 adds haptic feedback for `<input type=checkbox switch>`" (https://webkit.org/blog/15865/webkit-features-in-safari-18-0/ ). The `switch` attribute itself exists from Safari 17.4 (BCD).

| Candidate | Repository | License | Latest version | Stars | What it does | Conclusion |
|---|---|---|---|---|---|---|
| ios-haptics | https://github.com/tijnjh/ios-haptics | MIT | 3.3.0 (2026-10-25) | 146 | Overlays a transparent `<label>` on the target element, linked to a hidden switch; the user's own tap triggers the switch's native haptic. Returns immediately on non-iOS | **Optional** |
| web-haptics | https://github.com/lochie/web-haptics | MIT | 0.0.6 (2026-03-02), last push 2026-09 | 2,858 | Uses `navigator.vibrate` if available, otherwise calls `.click()` on the hidden switch's label; comes with presets such as success / error | **Optional** (version number still 0.0.x) |

- The two libraries work differently on iOS: web-haptics has a script call `label.click()`, with a source comment saying "Fire first click synchronously to stay within user gesture context"; ios-haptics instead makes the user's real tap land on the label, and its commit history has an `ios-26-5` branch merged in 2026-06. From this I infer that script-triggered haptics are unreliable on newer iOS **(inference, unverified)**.
- **Impact on design**: on Android, we can vibrate when the verdict comes back (about 8 seconds after the photo), because only sticky activation is needed. On iOS, we can only vibrate at the moment the finger taps, so **we cannot vibrate when the verdict comes back** (inference, based on the mechanism above). So "results are in / there is a problem" must be shown on screen, optionally with sound, and haptics are only a bonus. On Android, one line `navigator.vibrate?.(30)` is enough; no library needed.

### 2.9 PWA + offline

- **Official Next.js PWA guide** (lastUpdated 2026-07-30, https://nextjs.org/docs/app/guides/progressive-web-apps ): the manifest uses the built-in `app/manifest.ts`; being installable needs only a valid manifest plus HTTPS; it advises against using `beforeinstallprompt` for a custom install button (not supported in iOS Safari), and on iOS the user should be prompted to use "Share → Add to Home Screen"; for offline caching, the exact words are "one option is Serwist", with examples for both Turbopack and webpack; there is also an experimental `useOffline` hook.
- From Next.js 16, Turbopack is the default bundler; to go back to webpack, add `--webpack` (https://nextjs.org/blog/next-16 ).

| Candidate | Repository | License | Latest version | Stars | Conclusion |
|---|---|---|---|---|---|
| Serwist | https://github.com/serwist/serwist | MIT | 9.6.0 (2026-11-25), 5 open issues | 1,509 | **Optional** (for when the app shell must open offline) |
| next-pwa (shadowwalker) | https://github.com/shadowwalker/next-pwa | MIT | 5.6.1 (2022-12-18), 139 open issues | 4,076 | **Do not use** |
| @ducanh2912/next-pwa | https://github.com/DuCanhGH/next-pwa | MIT | 10.2.9 (2024-09-18) | 678 | **Do not use**: its own README says "consider migrating to `@serwist/next`" |
| idb | https://github.com/jakearchibald/idb | ISC | 8.0.4 (2026-10-06) | 7,443 | **Use** (outbox) |
| Dexie | https://github.com/dexie/Dexie.js | Apache-2.0 | v4.4.7 (2026-10-19) | 14,692 | **Optional** (when queries, indexes or live queries are needed) |

- How to wire up Serwist: the `@serwist/next` quick guide states "This quick guide is meant for webpack" (https://serwist.pages.dev/docs/next/getting-started ). Turbopack needs `@serwist/turbopack`: wrap `next.config` in `withSerwist`, add the route handler `app/serwist/[path]/route.ts` and `app/sw.ts`, put `SerwistProvider` in the layout, and also install `esbuild` (https://serwist.pages.dev/docs/next/turbo ). On npm, the peer of `@serwist/turbopack` 9.6.0 is `next >= 14`.
- **iOS has no Background Sync**: in BCD `api/SyncManager.json`, Safari is `false`; Chrome supports it from 49+. The Workbox docs say that unsupported browsers replay when the service worker starts, and that this "requires the page controlling the service worker to be running, so it won't be quite as effective" (https://developer.chrome.com/docs/workbox/modules/workbox-background-sync ). Serwist's `BackgroundSyncQueue` has a matching `forceSyncFallback` option (https://serwist.pages.dev/docs/serwist/core/background-sync-queue ).
- **So build the offline queue ourselves (proposed approach, inference)**: write the compressed photo Blobs and the pending actions into IndexedDB (idb is about 1.19 kB brotli, per its README), and show "N photos waiting to upload" in the UI; retry at three moments: the `online` event, the page returning to the foreground, and app start; each record carries a client-generated id, and the server deduplicates by id. Nothing uploads automatically while the app is closed; this cannot be changed on iOS.
- iOS storage: WebKit's storage policy (Safari 17+) gives Home Screen web apps the same quota as when opened in the browser (browser-type apps may use up to 60% of the disk per origin); when storage is tight or there has been no user interaction for a long time, data is evicted in least-recently-used order; whether `navigator.storage.persist()` is granted depends on heuristics, one of which is "whether the website is opened as a Home Screen Web App" (https://webkit.org/blog/14403/updates-to-storage-policy/ ). Recommendation: call `persist()` once at start-up.
- **Trade-offs within the week (inference)**: on day 1, only the manifest, so it can be installed to the Home Screen; the outbox on days 2–3, because poor signal in the back-door receiving area is a real scenario; Serwist comes later, and is dropped if time runs out.

### 2.10 i18n (English / Chinese / Malay)

| Candidate | Repository | License | Latest version | Stars | Conclusion |
|---|---|---|---|---|---|
| next-intl | https://github.com/amannn/next-intl | MIT | 4.16.2 (2026-11-25) | 4,396 | **Use** |

- npm metadata: peer `next ^12 … ^16`, `react … ^19`. Its dependencies include packages with native binaries such as `@swc/core` and `@parcel/watcher`, so the install size will be fairly large.
- How to wire it up with the App Router (https://next-intl.dev/docs/getting-started/app-router ): `messages/en.json`, `src/i18n/request.ts` (`getRequestConfig`), `createNextIntlPlugin()` in `next.config.ts`, and `NextIntlClientProvider` wrapping the root layout. **i18n routing can be skipped**; in its own words, "the simplest option is to use a cookie"; Server Components use `getTranslations`, Client Components use `useTranslations`.
- The message format is ICU: `plural`, `select` and `t.rich` rich text are all there (https://next-intl.dev/docs/usage/translations ).
- Recommendation (inference): the app is behind login and needs no SEO, so use cookie mode with three files `en.json` / `zh.json` / `ms.json`. Leave interpolation variables (item name, quantity, unit) in the copy for AI verdicts, and do not concatenate strings.

### 2.11 Component base: shadcn/ui

| Candidate | Repository | License | Latest version | Stars | Conclusion |
|---|---|---|---|---|---|
| shadcn/ui | https://github.com/shadcn-ui/ui | MIT | CLI `shadcn@4.23.1` (2026-11-25) | 129,326 | **Use**, choosing the Base UI version |
| Base UI | https://github.com/mui/base-ui | MIT | 1.9.0 (2026-10-09) | 11,516 | As shadcn's underlying layer |
| Radix Primitives | https://github.com/radix-ui/primitives | MIT | `radix-ui` 1.8.1 (2026-10-12); the description says "Maintained by @workos" | 19,631 | Still maintained, but not chosen this time |
| input-otp | https://github.com/guilhermerodz/input-otp | MIT | v1.5.0 (2026-08-18) | 3,278 | **Use** (via shadcn) |

- Current state: every component page in the shadcn docs has three tabs, Base UI / React Aria / Radix UI, showing Base UI by default; the changelog has an entry "Base UI as the Default" in 2026-07 (https://ui.shadcn.com/docs/changelog ; only the title was seen, the body was not read). shadcn's approach is to copy component source into the project rather than being a runtime dependency, so button sizes can be changed freely.
- Whether needs 3, 4 and the PIN are covered:
  - **Drawer**: yes. The Base UI version uses `@base-ui/react/drawer`, while the Radix version uses the unmaintained vaul; this is the main reason for choosing the Base UI version (see 2.3).
  - **Sonner**: yes; both versions are thin wrappers around sonner.
  - **Input OTP**: yes, "built on top of input-otp" (https://ui.shadcn.com/docs/components/input-otp ). A 4-digit PIN uses `maxLength={4}` plus `pattern={REGEXP_ONLY_DIGITS}`. The input-otp README says `inputMode` defaults to `'numeric'`, there is `onComplete`, and it specifically handles the iOS paste problem.
  - Note: Input OTP is **a real input box + the system number keyboard**, not an on-screen keypad. For larger keys, write our own 3×4 button grid to drive its controlled `value`, a few dozen lines of code (inference).
  - There is no ready-made quantity stepper component; see 2.5.

### 2.12 Opening WhatsApp with a pre-filled message

- **Official FAQ** (https://faq.whatsapp.com/5913398998672934 ; the Malay version was what got fetched):
  - Format: `https://wa.me/<number>`, where the number is the full number in international format, without a leading 0, brackets or dashes. The official correct example is `https://wa.me/1XXXXXXXXXX`, and the incorrect example is `https://wa.me/+001-(XXX)XXXXXXX` (the incorrect example includes a plus sign). From this I infer Malaysian numbers are written in the form `60123456789` (inference).
  - Pre-fill: `https://wa.me/<number>?text=urlencodedtext`, with the text URL-encoded. `https://wa.me/?text=...` without a number lets the user choose the contact.
  - This page **has no parameter at all for attachments or images, and gives no length limit**. So the official interface is text-only, and the judgement "text only" holds; there is no official figure for the length limit **(unverified)**.
- Recommendation (inference): encode with `encodeURIComponent` (newlines become `%0A`); keep the purchase order within a few hundred characters, and when there are many items, put a link to an order page in the text; use a real `<a href target="_blank">` rather than `window.open` after an `await`, to avoid being blocked as a pop-up. The user still has to press send in WhatsApp themselves; that is inherent to click-to-chat.
- **Sending photos with Web Share**: `navigator.share({ files })`; BCD records `files` support in Chrome Android 76+ and Safari 14+; it must be triggered by a UI event such as a tap (transient activation), and should be checked first with `navigator.canShare({ files })`; cancelling throws `AbortError` (https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share ).
  - It opens the system share sheet: the user has to pick WhatsApp and then the contact themselves, and the page has no way to specify the recipient (inference: MDN's parameters have no target field).
  - The iOS pitfall: WebKit bug 251500 "Navigator.share not capable of sharing image AND text", filed 2023-02, status still NEW, with no engineer reply; the reporter says that if text is given, the attached files are ignored (https://bugs.webkit.org/show_bug.cgi?id=251500 ). So when sharing images on iOS, pass only `files`.
  - Whether WhatsApp on Android accepts both the image and the caption text: no primary source **(unverified)**.
- **Conclusion**: the main path is `wa.me` + text, with the number pre-filled, done in one step. To show a Supplier photos of problem ingredients, there are two ways: (a) put photo links in the text (e.g. Supabase signed URLs), recommended; (b) add a separate "Share photos" button using Web Share, with the files prepared before the tap rather than generated after it.

---

## 3. Not found / uncertain

- No real-device testing was done. The following must be confirmed on day 1 with one Android phone and one iPhone (once in a Safari tab and once as a Home Screen PWA): whether `<input capture>` opens the camera and returns the photo; whether the page state survives returning from the camera (a low-memory Android may reclaim the page while the photo is being taken; this is inference, with no source); whether a `wa.me` link tapped from the Home Screen PWA goes straight into WhatsApp or first passes through an in-app browser page; whether `navigator.share` works in the Home Screen PWA.
- The number of the new bug about iOS Home Screen PWA camera permission not persisting was not found; there is no official statement of which iOS version `torch` is available from.
- Whether HEIC from the iPhone photo library is automatically converted to JPEG through a file input, and whether decoding a 48 MP original on iOS runs out of memory: no primary sources for either.
- WhatsApp's length limit for pre-filled text, and how WhatsApp on Android handles an "image + text" share: no official documentation for either.
- Whether web-haptics' script-triggered approach still vibrates on current iOS was not verified; both haptics libraries are very new and have no official backing.
- The exact type of sonner's `action` object, and the body of shadcn's "Base UI as the Default" changelog entry, were not read; only the behaviour description and the title were seen.
- motion's size figures come from its own docs and were not measured independently.
- Browser support versions were read from BCD's JSON and not checked item by item against the tables on MDN pages; in BCD, `safari_ios` is mostly `mirror` (following desktop Safari's version numbers).
- Whether the plural rules for Malay and Chinese both have only the `other` category (in which case no plural branches would be needed) was not checked in CLDR.
- The button size suggestions for the stepper and PIN keypad, and the trade-off on swipe gestures, are design judgements, without citing specs or user testing.
