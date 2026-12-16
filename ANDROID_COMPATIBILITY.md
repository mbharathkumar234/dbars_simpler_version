# Android compatibility

DBARS provides a web manifest and service worker. Its start URL and app ID are /vote. The primary manifest is /manifest.json because the static host returns a binary MIME type for .webmanifest. The build retains the legacy URL for existing clients. The browser decides whether to create a shortcut or request a packaged web app. [Samsung Internet can create a WebAPK on Samsung devices](https://web.dev/learn/pwa/installation). The browser controls package generation. DBARS cannot change its Android target API through web manifest fields.

## Samsung Galaxy F16

Screenshots confirm Android 16 with One UI 8.5 and a Google Play Protect block naming DBARS. The Samsung Internet version, package ID and exact installation path remain unconfirmed. A [similar Samsung Internet report](https://github.com/SamsungInternet/support/issues/123) describes the same symptom. The [reported warning](https://developers.google.com/android/play-protect/warning-dev-guidance) is consistent with an older target API.

In Samsung Internet tabs DBARS omits the manifest link and suppresses its install invitation. Existing standalone installations retain the original manifest. Choose **Continue in browser** and bookmark the page. Browser menus, embedded webviews and browsers that hide their identity can behave differently. DBARS cannot read the result of a Play Protect inspection.

## Physical device verification

1. Record the Android version under Settings > About phone > Software information and the Samsung Internet version under About Samsung Internet.
2. With Play Protect enabled, open the HTTPS /vote link directly. Confirm browser access, sign-in and the browser-only guide. No vote is needed.
3. If the OS shows a warning, cancel. Record the exact message and package source with personal details removed. Update Samsung Internet and the OS using official updates. Report a confirmed browser-generated package issue to Samsung through its support channel.
4. Until installation succeeds on the affected phone with protections enabled, keep the installation issue open. The browser-only route is a workaround.
