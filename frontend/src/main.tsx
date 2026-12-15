import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import { apiFetch } from "./lib/apiClient";

// One visit-triggered request. Guest timetable search never waits for it.
if (import.meta.env.PROD) {
  if (location.pathname !== "/login") {
    void apiFetch("/auth/commuter/options").catch(() => {});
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
