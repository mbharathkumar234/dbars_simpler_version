# Android compatibility

DBARS provides a web manifest and service worker. Its start URL and app ID are /vote. The browser decides whether to create a shortcut or request a packaged web app. [Samsung Internet can create a WebAPK on Samsung devices](https://web.dev/learn/pwa/installation). The browser controls package generation. DBARS cannot change its Android target API through web manifest fields.

## Samsung Galaxy F16

A commuter reported an Android warning about older privacy protections in Samsung Internet. The device version, browser version, package identity and exact installation path remain unconfirmed. The screenshot provided shows a priority list. The [reported warning](https://developers.google.com/android/play-protect/warning-dev-guidance) is consistent with an older target API.

DBARS suppresses its install invitation when the user agent identifies Samsung Internet. Choose **Continue in browser** and bookmark the page. Browser menus, embedded webviews and browsers that hide their identity can behave differently. DBARS cannot read the result of a Play Protect inspection.

## Physical device verification

1. Record the Android version under Settings > About phone > Software information and the Samsung Internet version under About Samsung Internet.
2. With Play Protect enabled, open the HTTPS /vote link directly. Confirm browser access, sign-in and the browser-only guide. No vote is needed.
3. If the OS shows a warning, cancel. Record the exact message and package source with personal details removed. Update Samsung Internet and the OS using official updates. Report a confirmed browser-generated package issue to Samsung through its support channel.
4. Until installation succeeds on the affected phone with protections enabled, keep the installation issue open. The browser-only route is a workaround.
