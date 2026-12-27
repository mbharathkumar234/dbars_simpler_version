"""Run against the built frontend. No requests to a real account service."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


class Site(SimpleHTTPRequestHandler):
    def do_GET(self):
        if "." not in self.path:
            self.path = "/index.html"
        super().do_GET()

    def log_message(self, *_):
        pass


def serve(route):
    url = urlsplit(route.request.url)
    if url.hostname == "127.0.0.1" and route.request.method == "GET":
        return route.continue_()
    session = {
        "user": {"role": "commuter", "id": "test", "name": "Test", "email": "demo@example.org"},
        "access_token": "test",
        "refresh_token": "test",
        "otp": True,
        "votes": [],
        "items": [], "alerts": [], "routes": [], "reports": [],
    }
    route.fulfill(json=session, headers={"access-control-allow-origin": "*"})


with ThreadingHTTPServer(("127.0.0.1", 0), lambda *args: Site(*args, directory="frontend/dist")) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    with sync_playwright() as engine:
        browser = engine.chromium.launch()
        # A sleeping account service must never block the guest timetable.
        guest = browser.new_context(viewport={"width": 360, "height": 800}, is_mobile=True)
        guest.route("**/*", serve)
        guest.add_init_script("""const originalFetch = window.fetch;
          window.fetch = (url, ...args) => String(url).endsWith("/auth/commuter/options")
            ? new Promise(() => {}) : originalFetch(url, ...args);""")
        page = guest.new_page()
        page.goto(base + "/vote")
        page.locator("#auth-email").fill("test@example.org")
        page.wait_for_timeout(3200)
        assert "Connecting to sign-in services" not in page.locator("body").inner_text()
        page.locator(".guest-search").click()
        page.get_by_placeholder("Kempegowda Bus Station").fill("Kempegowda Bus Station(Majestic/KBS)")
        page.get_by_placeholder("Marathahalli", exact=True).fill("BTM Layout Water Tank")
        page.get_by_placeholder("Marathahalli", exact=True).press("Tab")
        page.locator(".predict-form button[type=submit]").click()
        page.locator(".route-preview").first.wait_for(timeout=5000)
        guest.close()
        print("Guest search passed with sign-in settings pending")
        for path in ["/login", "/register"]:
            ctx = browser.new_context(viewport={"width": 320, "height": 720}, is_mobile=True)
            ctx.route("**/*", serve)
            page = ctx.new_page()
            page.set_default_timeout(12000)
            page.goto(base + path)
            page.evaluate("navigator.serviceWorker.ready.then(() => true)")
            assert page.locator("link[rel=manifest]").get_attribute("href") == "/manifest.json"
            assert not page.locator("dialog.install-guide").is_visible()
            if path == "/register":
                page.fill("#auth-name", "Test User")
            else:
                page.evaluate("""() => {
                  const e = new Event("beforeinstallprompt");
                  e.prompt = async () => {window.clicked = true};
                  dispatchEvent(e);
                }""")
            page.fill("#auth-email", "demo@example.org")
            page.fill("#auth-password", "synthetic-test")
            page.click("form button[type=submit]")
            if path == "/register":
                page.fill("[autocomplete=one-time-code]", "123456")
                page.click("form button[type=submit]")
            guide = page.locator("dialog.install-guide")
            guide.wait_for()
            assert guide.evaluate("e=>e.scrollWidth<=e.clientWidth")
            if path == "/login":
                guide.get_by_text("Install app", exact=True).click()
                assert page.evaluate("window.clicked")
            else:
                guide.get_by_text("Continue in browser").click()
            guide.wait_for(state="hidden")
            # Native dialog close events are queued after the element becomes hidden.
            page.wait_for_function("Number(localStorage.getItem('dbars-install-after')) > Date.now()")
            page.evaluate("dispatchEvent(new Event('dbars:signed-in'))")
            assert not guide.is_visible()
            # Hold session verification open across the launch. No real account,
            # GPS access, or vote requests should be needed to start a draft.
            page.add_init_script("""
              const send = window.fetch;
              window.privateRequests = [];
              window.fetch = (input, init) => {
                const path = new URL(input, location.href).pathname;
                if (path.endsWith('/auth/me')) {
                  return new Promise(resolve => {
                    window.verify = status => resolve(new Response(
                      JSON.stringify({user: {role: 'commuter', id: 'test'}}), {status}));
                  });
                }
                if (path.includes('/votes/')) window.privateRequests.push(path);
                return send(input, init);
              };
            """)
            page.goto(base + "/vote", wait_until="domcontentloaded")
            destination = page.locator(".vote-form input[role=combobox]")
            destination.fill("Majestic", timeout=2000)
            assert page.locator(".vote-form button[type=submit]").is_disabled()
            assert page.evaluate("privateRequests") == []
            assert page.evaluate("performance.getEntriesByType('navigation')[0].workerStart") > 0
            print("Draft available in", round(page.evaluate("performance.now()")), "ms")
            page.evaluate("verify(200)")
            page.wait_for_function("privateRequests.some(path => path.includes('/votes/my'))")
            assert destination.input_value() == "Majestic"
            page.reload(wait_until="domcontentloaded")
            page.wait_for_function("typeof verify === 'function'")
            page.evaluate("verify(401)")
            page.wait_for_url("**/login")
            ctx.set_offline(True)
            page.goto(base + "/vote")
            page.get_by_text("Find Bus").wait_for()
            assert page.evaluate("""async () => (await (await caches.open((await caches.keys())[0])).keys())
              .every(r => !r.url.includes('/auth/') && !r.url.includes('/votes'))""")
            print(path, "guide, dismissal and offline launch passed")
            ctx.close()
        # Exercise DBARS's browser policy, not Samsung's native WebAPK installer.
        for width in (320, 360, 375, 390, 412, 430, 768):
            ctx = browser.new_context(
                viewport={"width": width, "height": 740}, is_mobile=True,
                user_agent="Mozilla/5.0 (Linux; Android) SamsungBrowser/28.0 Mobile",
            )
            ctx.route("**/*", serve)
            page = ctx.new_page()
            page.goto(base + "/login")
            page.locator("#auth-email").wait_for()
            suppressed = page.evaluate("""() => {
              const e = new Event("beforeinstallprompt", {cancelable: true});
              e.prompt = () => { window.prompted = true };
              const suppressed = !dispatchEvent(e);
              dispatchEvent(new Event("dbars:signed-in"));
              return suppressed;
            }""")
            guide = page.locator("dialog.install-guide")
            guide.wait_for(timeout=3000)
            assert page.locator("link[rel=manifest]").count() == 0
            assert suppressed and not page.evaluate("Boolean(window.prompted)")
            assert guide.get_by_text("Install app", exact=True).count() == 0
            link = guide.get_by_role("link", name="Open in Chrome")
            assert link.get_attribute("href") == (
                "intent://dbars-bengaluru.onrender.com/vote#Intent;scheme=https;"
                "package=com.android.chrome;S.browser_fallback_url="
                "https%3A%2F%2Fdbars-bengaluru.onrender.com%2Fvote%23chrome-help;end"
            )
            page.evaluate("""() => {
              Object.defineProperty(navigator, 'clipboard', {value: {
                writeText: async text => {
                  if (window.copied) throw new Error("Permission denied");
                  window.copied = text;
                }
              }});
            }""")
            copy = guide.get_by_role("button", name="Copy website link")
            copy.click()
            guide.get_by_text("Link copied.", exact=False).wait_for()
            assert page.evaluate("window.copied") == "https://dbars-bengaluru.onrender.com/vote"
            copy.click()
            assert guide.get_by_label("DBARS URL").input_value() == page.evaluate("window.copied")
            guide.get_by_text("Add a Samsung Internet shortcut").click()
            guide.get_by_text("Choose Home screen", exact=False).wait_for()
            guide.get_by_text("Play Protect", exact=False).wait_for()
            assert guide.evaluate("e => e.scrollWidth <= e.clientWidth")
            guide.get_by_text("Continue in browser").click()
            assert not guide.is_visible()
            menu = page.get_by_role("button", name="Navigation menu")
            if width <= 430:
                menu.click()
                page.get_by_role("button", name="Install or add a shortcut").click()
                guide.wait_for(timeout=3000)
            ctx.close()
        print("Samsung Internet policy passed at seven widths")
        for language in ("en", "kn", "hi", "te"):
            ctx = browser.new_context(
                viewport={"width": 320, "height": 600}, is_mobile=True,
                user_agent="Mozilla/5.0 (Linux; Android) SamsungBrowser/28.0 Mobile",
            )
            ctx.route("**/*", serve)
            ctx.add_init_script(f"localStorage.setItem('bmtc-lang', '{language}')")
            page = ctx.new_page()
            page.goto(base + "/vote#chrome-help")
            guide = page.locator("dialog.install-guide")
            guide.wait_for(timeout=3000)
            guide.locator("summary").click()
            assert guide.locator("li").count() == 3
            assert "install." not in guide.inner_text()
            assert guide.evaluate("e => e.scrollWidth <= e.clientWidth")
            ctx.close()
        print("Chrome fallback help passed in all four languages")
        browser.close()
    server.shutdown()
