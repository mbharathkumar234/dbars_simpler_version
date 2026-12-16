# PWA security review

Scope covers the browser installation flow, manifest, public cache and release dependencies. No API, database, GPS rules, credentials or native package changes are required.

| Concern | Control | Remaining limitation |
| --- | --- | --- |
| Browser offers an incompatible Android package | Omit manifest discovery and suppress install invitations in Samsung Internet tabs. Other browsers require a user gesture and a browser-provided prompt. | Browser menus and package signing remain outside the site. User agent matching is a UI hint only. |
| Stale or mixed releases | The worker fills a versioned public cache during installation and looks up assets in its own cache. Activation retires old DBARS caches. | Existing windows can delay activation. |
| Account data in offline storage | Only allowlisted static files and the public shell enter the worker cache. No authenticated API responses or offline vote queue. | Existing session storage remains unchanged. |
| Build dependency advisory | Update the locked Babel dependency semver from 6.3.1 to 6.3.2. | Repeat npm audit at release time. |

Keep location checks and signed-in voting online. The site cannot override Android security decisions. See [device verification](ANDROID_COMPATIBILITY.md).
