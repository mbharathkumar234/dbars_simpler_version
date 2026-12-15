import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../contexts/LanguageContext";

interface InstallEvent extends Event {
  prompt(): Promise<void>;
}

const installed = () => matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone;

export default function InstallGuide() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [invite, setInvite] = useState<InstallEvent>();
  const { t } = useLanguage();
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  useEffect(() => {
    const ready = (event: Event) => {
      event.preventDefault();
      setInvite(event as InstallEvent);
    };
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
    window.addEventListener("appinstalled", done);
    return () => {
      window.removeEventListener("beforeinstallprompt", ready);
      window.removeEventListener("dbars:signed-in", show);
      window.removeEventListener("appinstalled", done);
    };
  }, []);

  async function install() {
    if (!invite) return;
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
      <h2 id="install-title">{t("install.title")}</h2>
      <p>{t("install.benefit")}</p>
      {invite ? <button className="bento-btn" onClick={install}>{t("install.action")}</button>
        : <p>{t(apple ? "install.apple" : "install.menu")}</p>}
      <button className="bento-btn secondary" onClick={() => dialog.current?.close()}>{t("install.later")}</button>
    </dialog>
  );
}
