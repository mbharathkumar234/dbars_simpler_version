import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../contexts/LanguageContext";

interface InstallEvent extends Event {
  prompt(): Promise<void>;
}

// Samsung Internet can mint a WebAPK whose Android target DBARS cannot control.
export const browserOnly = /SamsungBrowser/i.test(navigator.userAgent) &&
  !matchMedia("(display-mode: standalone)").matches;
// Capture this before the guest redirect from /vote to /login clears the hash.
const chromeFallback = location.hash === "#chrome-help";
const installed = () => matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone;

// Never forward the current page, query string, account or draft to Chrome.
const voteUrl = "https://dbars-bengaluru.onrender.com/vote";
const chromeIntent = voteUrl.replace("https:", "intent:") +
  "#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=" +
  encodeURIComponent(voteUrl + "#chrome-help") + ";end";

function SamsungOptions() {
  const { t } = useLanguage();
  const [copyState, setCopyState] = useState<"copied" | "manual">();

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(voteUrl);
      setCopyState("copied");
    } catch {
      setCopyState("manual");
    }
  }

  return (
    <>
      <p>{t("install.chromeSteps")}</p>
      <a className="bento-btn" href={chromeIntent} rel="noreferrer">{t("install.chrome")}</a>
      <button className="bento-btn secondary" onClick={copyLink}>{t("install.copy")}</button>
      <div role="status">
        {copyState && <p>{t("install." + copyState)}</p>}
        {copyState === "manual" && <input readOnly aria-label="DBARS URL" value={voteUrl}
          onFocus={event => event.currentTarget.select()} />}
      </div>
      <details>
        <summary>{t("install.shortcut")}</summary>
        <ol>
          <li>{t("install.samsungMenu")}</li>
          <li>{t("install.homeScreen")}</li>
          <li>{t("install.shortcutWarning")}</li>
        </ol>
      </details>
    </>
  );
}

export default function InstallGuide() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [invite, setInvite] = useState<InstallEvent>();
  const { t } = useLanguage();
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  useEffect(() => {
    const ready = (event: Event) => {
      event.preventDefault();
      if (!browserOnly) setInvite(event as InstallEvent);
    };
    const openHelp = () => {
      if (browserOnly && !installed()) dialog.current?.showModal();
    };
    if (chromeFallback) openHelp();
    const show = () => {
      if (!installed() && !localStorage.getItem("dbars-installed") &&
          Number(localStorage.getItem("dbars-install-after")) <= Date.now()) {
        dialog.current?.showModal();
      }
    };
    const done = () => {
      dialog.current?.close();
      localStorage.setItem("dbars-installed", "yes");
      setInvite(undefined);
    };
    window.addEventListener("beforeinstallprompt", ready);
    window.addEventListener("dbars:signed-in", show);
    window.addEventListener("dbars:install-help", openHelp);
    window.addEventListener("appinstalled", done);
    return () => {
      window.removeEventListener("beforeinstallprompt", ready);
      window.removeEventListener("dbars:signed-in", show);
      window.removeEventListener("dbars:install-help", openHelp);
      window.removeEventListener("appinstalled", done);
    };
  }, []);

  async function install() {
    if (browserOnly || !invite || installed()) return;
    setInvite(undefined);
    try {
      await invite.prompt();
      dialog.current?.close();
    } catch {
      // Leave the browser-specific manual steps visible.
    }
  }

  return (
    <dialog ref={dialog} className="install-guide" aria-labelledby="install-title"
      onClose={() => localStorage.setItem("dbars-install-after", String(Date.now() + 7 * 86400000))}>
      <img src="/bus-192.png" alt="" width="52" height="52" />
      <h2 id="install-title">{t(browserOnly ? "install.browser" : "install.title")}</h2>
      {browserOnly ? <SamsungOptions /> : (
        <>
          <p>{t("install.benefit")}</p>
          {invite && <button className="bento-btn" onClick={install}>{t("install.action")}</button>}
          <details>
            <summary>{t("install.help")}</summary>
            <p>{t(apple ? "install.apple" : "install.menu")}</p>
            {!apple && <p>{t("install.warning")}</p>}
          </details>
        </>
      )}
      <button className="bento-btn secondary" onClick={() => dialog.current?.close()}>
        {t("install.continue")}
      </button>
    </dialog>
  );
}
