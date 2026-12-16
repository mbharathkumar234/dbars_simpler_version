import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import { blockingPlan, loginOptions } from "./lib/apiClient";

// One visit-triggered request. Guest timetable search never waits for it.
if (import.meta.env.PROD) {
  const depotToken = location.pathname === "/depot" && localStorage.getItem("bmtc-token");
  if (depotToken) {
    void blockingPlan(depotToken);
    void import("./pages/DepotDashboard").catch(() => {});
  } else if (location.pathname !== "/login") {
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
