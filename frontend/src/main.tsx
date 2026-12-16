import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import { blockingPlan, loginOptions } from "./lib/apiClient";

import { browserOnly } from "./components/InstallGuide";

// Avoid advertising a WebAPK to Samsung Internet tabs. Existing standalone
// installations keep the same manifest, app ID and service worker.
if (!browserOnly) {
  const manifest = document.createElement("link");
  manifest.rel = "manifest";
  manifest.href = "/manifest.webmanifest";
  document.head.appendChild(manifest);
}

// One visit-triggered request. Guest timetable search never waits for it.
if (import.meta.env.PROD) {
  const savedToken = localStorage.getItem("bmtc-token");
  if (location.pathname === "/depot" && savedToken) {
    void blockingPlan(savedToken);
    void import("./pages/DepotDashboard").catch(() => {});
  } else if (location.pathname === "/vote" && savedToken) {
    void import("./pages/VotePage").catch(() => {});
  } else if (location.pathname !== "/login" && !savedToken) {
    void loginOptions().catch(() => {});
  }
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
