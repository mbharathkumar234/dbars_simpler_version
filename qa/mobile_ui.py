from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlsplit
import mimetypes

out = Path("ui-evidence")
out.mkdir(exist_ok=True)
base = "https://dbars-bengaluru.onrender.com"
A = "Kempegowda Bus Station(Majestic/KBS)"
B = "BTM Layout Water Tank"
role = "commuter"
errors = []
preview_only = False
service = "25-A"


def serve(route):
    r = route.request
    u = urlsplit(r.url)
    if u.hostname == "dbars-bengaluru.onrender.com":
        f = Path("frontend/dist") / (
            "index.html" if r.is_navigation_request() else u.path.lstrip("/")
        )
        if f.is_file():
            return route.fulfill(
                body=f.read_bytes(),
                content_type=(
                    "application/javascript"
                    if f.suffix == ".js"
                    else mimetypes.guess_type(f)[0] or "application/octet-stream"
                ),
            )
    if u.hostname != "dbars-commuter.onrender.com":
        return route.abort()
    p = u.path.split("/dbars-api")[-1]
    headers = {
        "access-control-allow-origin": base,
        "access-control-allow-headers": "authorization,content-type",
        "access-control-allow-methods": "GET, POST, PUT, DELETE",
    }
    if r.method == "OPTIONS":
        return route.fulfill(status=204, headers=headers)
    data = {
        "user": dict(
            name="Test Commuter", email="test@example.org", role=role, id="test"
        ),
        "items": [],
        "votes": [],
        "alerts": [],
        "routes": [],
        "reports": [],
        "users": [],
        "otp": True,
    }
    if p == "/votes/boarding-stop" and r.post_data_json["latitude"] == 12:
        return route.fulfill(status=422, headers=headers, json={
            "detail": "Voting is allowed, within 50 meter radius of bus stop",
            "nearby_stops": [{"name": "First stop", "distance_m": 180},
                             {"name": "Second stop", "distance_m": 1240}],
        })
    if p == "/votes/boarding-stop":
        data = {"current_stop": "Sapthagiri College", "stop_id": "fixture"}
    if p == "/depot/blocking-plan":
        data = {"network": {"trips": 10, "passenger_routes": 2, "buses_scheduled": 6,
                            "buses_interlined": 5, "buses_released": 1, "buses_floor": 4,
                            "km_per_bus": 180, "trips_per_bus": 2},
                "depots": [], "assumptions": {}}
    if p == "/depot/dispatch-recommendations":
        data = {"recommendations": [], "period_days": 14}
    if p == "/predict" and preview_only:
        return route.abort()
    if p == "/predict":
        data = dict(
            query=dict(current_stop=A, destination=B),
            best_match=dict(
                bus_number=service,
                route_name="Kempegowda Bus Station → Kuvempunagara Bus station (BTM Layout)",
                matched_current_stop=A,
                matched_destination=B,
                total_stops=18,
                distance_km=14.06,
                transfers=0,
                route_path=[],
                metro_interchange=dict(
                    station_name="Nadaprabhu Kempegowda Station Majestic",
                    lines=["Green Line", "Purple Line"],
                ),
            ),
            alternatives=[],
            recommendations=[],
            alerts=[],
        )
    return route.fulfill(json=data, headers=headers)


def check_clock(browser, name):
    context = browser.new_context(
        viewport={"width": 320, "height": 680}, service_workers="block", has_touch=True
    )
    context.route("**/*", serve)
    context.add_init_script("""localStorage.setItem('bmtc-token','fixture');
        Object.defineProperty(navigator, 'geolocation', {value:{
          getCurrentPosition(ok){ok({coords:{latitude:13,longitude:77,accuracy:10},timestamp:Date.now()})}
        }});""")
    page = context.new_page()
    page.set_default_timeout(8000)
    page.goto(base + "/vote")
    page.get_by_text("Sapthagiri College", exact=True).first.wait_for()
    clock = page.locator(".travel-time input")
    for index, value in enumerate(["08:30", "13:30", "18:15", "21:45"]):
        page.locator(".travel-presets button").nth(index).click()
        assert clock.input_value() == value
    for exact, period in [
        ("00:00", "Night"),
        ("06:00", "Morning"),
        ("10:59", "Morning"),
        ("11:00", "Afternoon"),
        ("15:59", "Afternoon"),
        ("16:00", "Evening"),
        ("21:00", "Night"),
        ("23:59", "Night"),
        ("08:17", "Morning"),
    ]:
        clock.fill(exact)
        assert period in page.locator(".travel-time [role=status]").inner_text()
    for width in [320, 360, 390, 430, 768]:
        page.set_viewport_size({"width": width, "height": 780})
        assert page.locator(".travel-time").evaluate(
            "e=>[e,...e.querySelectorAll('*')].every(n=>n.scrollWidth<=n.clientWidth+1 || !n.clientWidth)"
        )
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        if width == 390:
            page.locator(".travel-time").evaluate(
                "e=>e.scrollIntoView({block:'center',behavior:'instant'})"
            )
            page.wait_for_timeout(350)
            page.screenshot(path=out / ("time-" + name + ".png"))
    sent = []

    def accept(route):
        if route.request.method == "OPTIONS":
            return serve(route)
        sent.append(route.request.post_data_json)
        route.fulfill(
            json={"is_flagged": False}, headers={"access-control-allow-origin": base}
        )

    page.route("**/dbars-api/votes", accept)
    page.locator(".vote-form .smart-input").fill(B)
    page.locator(".vote-form .smart-input").press("Tab")
    with page.expect_response(
        lambda r: r.request.method == "POST" and r.url.endswith("/votes")
    ):
        page.locator(".vote-form button[type=submit]").click()
    assert len(sent) == 1 and sent[0]["time_preference"] == "morning_peak"
    print(name, "clock and intercepted vote passed", flush=True)
    context.close()


with sync_playwright() as engine:
    for kind in ["chromium", "firefox", "webkit"]:
        browser_type = getattr(engine, kind)
        if Path(browser_type.executable_path).exists():
            test_browser = browser_type.launch()
            check_clock(test_browser, kind)
            test_browser.close()
    browser = engine.chromium.launch(channel="msedge")
    ctx = browser.new_context(
        viewport=dict(width=390, height=844),
        service_workers="block",
        has_touch=True,
        is_mobile=True,
    )
    ctx.route("**/*", serve)
    ctx.add_init_script("localStorage.setItem('bmtc-token','test')")
    page = ctx.new_page()
    page.set_default_timeout(5000)
    page.on("pageerror", lambda e: errors.append(str(e)[:140]))
    page.goto(base + "/predict")
    page.get_by_placeholder("Kempegowda Bus Station").fill(A)
    page.get_by_placeholder("Marathahalli", exact=True).fill(B)
    page.get_by_placeholder("Marathahalli", exact=True).press("Tab")
    page.locator(".predict-form button[type=submit]").click()
    page.wait_for_timeout(700)
    print(page.locator("body").inner_text()[:290], errors, flush=True)
    page.evaluate(
        "window.scrollTo({top:document.querySelector('form').getBoundingClientRect().top+scrollY-82,behavior:'instant'})"
    )
    page.screenshot(path=out / ("after" + ".png"))
    print(
        page.locator(".bus-badge").first.evaluate(
            "e=>[e.offsetWidth,e.offsetHeight,getComputedStyle(e).lineHeight]"
        )
        if page.locator(".bus-badge").count()
        else "no badge"
    )

    sizes = [
        (320, 568),
        (360, 800),
        (375, 812),
        (390, 844),
        (393, 873),
        (412, 915),
        (430, 932),
        (768, 1024),
        (820, 1180),
        (1024, 1366),
        (1280, 720),
        (1366, 768),
        (1440, 900),
        (1920, 1080),
        (844, 390),
    ]

    def check(label):
        delta = page.evaluate("document.documentElement.scrollWidth-innerWidth")
        if delta > 0:
            errors.append(
                [
                    label,
                    delta,
                    page.evaluate(
                        '[...document.querySelectorAll("body *")].filter(e=>e.getBoundingClientRect().right>innerWidth+1).slice(0,3).map(e=>e.className)'
                    ),
                ]
            )

    def size(w, h):
        page.set_viewport_size(dict(width=w, height=h))
        page.wait_for_timeout(85)

    def snap(name):
        page.screenshot(path=out / (name + ".png"))

    for w, h in sizes:
        size(w, h)
        check("search" + str(w))
        if not page.locator(".bus-badge").first.evaluate(
            "e=>e.scrollWidth<=e.clientWidth && e.offsetHeight<parseFloat(getComputedStyle(e).lineHeight)*2"
        ):
            errors.append("badge " + str(w))
        if w == 320:
            snap("compact")
            for service in [
                "500-D",
                "258-VA",
                "253-B",
                "410-FA",
                "KIA-8",
                "V-500-D",
                "254-D DSP-KMBRH-KMP",
                "144 KRMTTMC-KPWD-VNR-VSD-KBS",
                "25-A",
            ]:
                page.locator(".predict-form button[type=submit]").click()
                badge = page.locator(".journey-buses .bus-badge").first
                badge.get_by_text(service.split()[0], exact=True).wait_for()
                assert badge.inner_text().split() == service.split()
                if not badge.evaluate(
                    "e=>e.scrollWidth<=e.clientWidth+1 && [...e.children].every(s=>s.getClientRects().length===1)"
                ):
                    errors.append(service)
                check(service)
                if service.startswith(("254-D", "144 ")):
                    page.wait_for_timeout(400)
                    badge.evaluate(
                        "e=>window.scrollTo({top:scrollY+e.getBoundingClientRect().top-150,behavior:'instant'})"
                    )
                    snap("extended" if service.startswith("254-D") else "longest")
    size(390, 844)
    page.locator(".mobile-menu-btn").click()
    snap("menu")

    def measure(q):
        return page.locator(q).evaluate(
            "e=>new Promise(resolve=>{const t=performance.now();e.click();requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now()-t)))})"
        )

    print(
        "theme",
        measure(".preferences .theme-toggle"),
        page.evaluate("document.documentElement.className"),
        flush=True,
    )
    print("language", measure(".preferences button:first-child"), flush=True)
    snap("languages")
    for lang in ["kn", "hi", "te", "en"]:
        page.locator(".language-panel button[lang=" + lang + "]").click()
        page.wait_for_timeout(120)
        assert page.evaluate("document.documentElement.lang") == lang
        check(lang)
        if lang == "kn":
            snap("kannada")
        if lang != "en":
            page.locator(".mobile-menu-btn").click()
            page.locator(".preferences button:first-child").click()
    snap("dark")
    size(1280, 720)
    page.locator(".desktop-nav [aria-haspopup=dialog]").click()
    assert page.locator(".language-panel button[lang]").count() == 4
    page.keyboard.press("Escape")
    size(390, 844)
    page.reload()
    assert page.evaluate("document.documentElement.classList.contains('dark')")
    page.locator(".mobile-menu-btn").click()
    page.locator(".preferences .theme-toggle").click()
    page.keyboard.press("Escape")
    for path in ["dashboard", "vote", "requests"]:
        size(390, 844)
        page.goto(base + "/" + path)
        page.wait_for_timeout(650)
        print(path, page.locator("body").inner_text()[:88], flush=True)
        snap(path)
        if path == "dashboard":
            for slot in [1, 2]:
                page.get_by_role("button", name=f"Add commute {slot}").click()
                assert page.locator("input[type=time]").count() == 1
                page.get_by_role("button", name="Cancel", exact=True).click()
        if path == "vote":
            help_box = page.locator("dialog.location-help")
            help_box.wait_for()
            tip = help_box.locator(".location-tip")
            assert "notification panel" in tip.inner_text()
            assert tip.evaluate("e => Number(getComputedStyle(e).fontWeight) >= 700")
            assert bool(help_box.locator("geolocation").count()) == page.evaluate("'HTMLGeolocationElement' in window")
            help_box.locator("summary").click()
            assert "dbars-bengaluru.onrender.com" in help_box.locator("details p").inner_text()
            assert help_box.evaluate("e => e.scrollWidth <= e.clientWidth")
            help_box.locator("summary").click()
            help_box.get_by_text("Not now").click()
            page.locator(".permission-link").click()
            help_box.wait_for()
            help_box.get_by_text("Not now").click()
            page.locator('.commuter-tabs a[href="/vote"]').click()
            help_box.wait_for()
            page.evaluate("""Object.defineProperty(navigator, 'geolocation', {value:{
              getCurrentPosition(ok, fail) {
                if (!window.testLat) return fail({code:2});
                ok({coords:{latitude:window.testLat,longitude:77,accuracy:4},timestamp:Date.now()})
              }
            }})""")
            help_box.get_by_text("Refresh location").click()
            help_box.wait_for()
            page.evaluate("window.testLat = 12")
            help_box.get_by_text("Refresh location").click()
            page.locator(".stop-guidance li").first.wait_for()
            assert page.locator(".stop-guidance li").all_inner_texts() == [
                "First stop " + chr(183) + " 180 m", "Second stop " + chr(183) + " 1.2 km"]
            assert page.locator(".vote-form button[type=submit]").is_disabled()
            page.evaluate("window.testLat = 13")
            page.locator(".vote-form").get_by_role("button", name="Refresh location").click()
            page.locator(".vote-form").get_by_text("Sapthagiri College", exact=True).wait_for()
            assert not help_box.is_visible() and not page.locator(".stop-guidance").count()
        for w, h in sizes:
            size(w, h)
            check(path + str(w))
    for role, path in [("admin", "admin"), ("depot_manager", "depot")]:
        size(360, 800)
        page.goto(base + "/" + path)
        page.wait_for_timeout(700)
        print(path, page.locator("body").inner_text()[:80], flush=True)
        snap(path)
        if path == "depot":
            headings = page.locator("h3").all_inner_texts()
            assert headings.index("Route Dispatch Recommendations") < headings.index("Fleet Blocking Plan")
        for w, h in sizes:
            size(w, h)
            check(path + str(w))
    ctx = browser.new_context(
        viewport=dict(width=360, height=800),
        service_workers="block",
        is_mobile=True,
        has_touch=True,
    )
    ctx.route("**/*", serve)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)[:130]))
    for path in ["vote", "register", "forgot-password"]:
        size(360, 800)
        page.goto(base + "/" + path)
        page.wait_for_timeout(650)
        snap("guest-" + path)
        if path in ["vote", "register"]:
            assert page.locator(".guest-search[href='/predict']").is_visible()
            page.get_by_role("button", name="Show password").click()
            page.get_by_role("button", name="Hide password").click()
        if path == "vote":
            assert page.url.endswith("/login")
            assert page.locator(".entry-tabs a").is_visible()
        print(path, page.url, flush=True)
        for w, h in sizes:
            size(w, h)
            check(path + str(w))
    # Do not let the fixed Majestic test response overwrite the spoken stops.
    preview_only = True
    page.add_init_script("""window.SpeechRecognition = class {
      start() {
        if (!window.voiceWorks) throw new Error("unavailable");
        window.rec = this;
        this.onresult({results:[Object.assign([{transcript:window.voiceWorks}], {isFinal:false})]})
      }
      abort() {}
    }""")
    page.goto(base + "/predict")
    mics = page.locator(".predict-form .voice-btn")
    mics.first.wait_for()
    assert mics.count() == 2
    mic = mics.first
    mic.click()
    page.locator(".voice-dialog[open]").get_by_text("Use on-device speech").wait_for()
    page.locator(".voice-dialog[open]").get_by_text("Cancel").click()
    for i, (phrase, expected) in enumerate([("Silk Board", "Central Silk Board"), ("ಮಾರತಹಳ್ಳಿ", "Marathahalli")]):
        page.evaluate("phrase => window.voiceWorks = phrase", phrase)
        mics.nth(i).click()
        assert not page.locator(".predict-form input[role=combobox]").nth(i).input_value()
        matches = page.locator(".voice-dialog[open] .voice-match")
        assert matches.first.text_content() == expected
        matches.first.click()
    mics.first.click()
    dialog = page.locator(".voice-dialog[open]")
    assert page.evaluate("rec.interimResults")
    page.evaluate("rec.onresult({results:[[{transcript:'Majestic'}]]})")
    assert dialog.locator(".voice-match").first.text_content() == "Kempegowda Bus Station"
    dialog.locator("input").fill("ಮಾರತಹಳ್ಳಿ")
    assert dialog.locator(".voice-match").first.text_content() == "Marathahalli"
    dialog.get_by_text("Cancel").click()
    for i, phrase, expected in [(0, "Hebel.", "Hebbala"), (1, "ಸಪ್ತಗಿರಿ ಕಾಲೇಜು", "Sapthagiri College")]:
        page.evaluate("phrase => window.voiceWorks = phrase", phrase)
        mics.nth(i).click()
        dialog = page.locator(".voice-dialog[open]")
        assert dialog.locator(".voice-match").first.text_content() == expected
        dialog.get_by_text("Cancel").click()
    assert page.get_by_placeholder("Kempegowda Bus Station").input_value() == "Central Silk Board"
    assert page.get_by_placeholder("Marathahalli", exact=True).input_value() == "Marathahalli"
    for start, end in [
        (A, B),
        ("Chikkabanavara Railway Station", "Manjunathanagara Metro Station"),
        ("Sapthagiri College", "Brundavana Peenya"),
        ("Brundavana Peenya", "Sapthagiri College"),
        (A, "Electronic City"),
        ("Silk Board", "Marathahalli"),
    ]:
        c = browser.new_context(
            viewport=dict(width=360, height=800),
            is_mobile=True,
            has_touch=True,
            service_workers="block",
        )
        c.route("**/*", serve)
        page = c.new_page()
        page.goto(base + "/predict")
        src = page.get_by_placeholder("Kempegowda Bus Station")
        if start == A:
            src.fill("Kempegowda")
            page.locator(".suggestion-item").first.wait_for()
            src.press("ArrowDown")
            assert src.get_attribute("aria-activedescendant")
            src.press("Enter")
            page.locator(".predict-form button[aria-label^=Clear]").first.click()
            assert src.input_value() == ""
        src.fill(start)
        page.get_by_placeholder("Marathahalli", exact=True).fill(end)
        page.get_by_placeholder("Marathahalli", exact=True).press("Tab")
        started = page.evaluate("performance.now()")
        page.locator(".predict-form button[type=submit]").click()
        preview = page.locator(".route-preview")
        preview.wait_for(timeout=1000)
        ms = page.evaluate("performance.now()") - started
        print(
            start,
            end,
            round(ms),
            preview.inner_text()[:65] if preview.count() else "no local match",
            flush=True,
        )
        if preview.count() and preview.locator("li").count():
            preview.scroll_into_view_if_needed()
            snap("transfer")
        assert preview.count() and ms < 1000
        check("preview")
        c.close()
    print("errors", str(errors)[:900], flush=True)
    browser.close()
    assert not errors, str(errors)[:200]
