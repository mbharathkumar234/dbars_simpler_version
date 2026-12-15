import { useEffect, useRef, useState } from "react";
import { useAuth } from "../contexts/AuthContext";
import { apiFetch } from "../lib/apiClient";

type GoogleButton = {
  initialize(options: { client_id: string; callback: (data: { credential: string }) => void }): void;
  renderButton(node: HTMLElement, options: { text: string; size: string }): void;
};

export default function CommuterLogin() {
  const { acceptSession } = useAuth();
  const google = useRef<HTMLDivElement>(null);
  const [waiting, setWaiting] = useState(false);
  const [clientId, setClientId] = useState("");
  const [message, setMessage] = useState("");

  async function submit(credential: string) {
    setMessage("");
    try {
      const response = await apiFetch("/auth/commuter/google", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credential }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Google sign-in failed.");
      acceptSession(data);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Sign-in failed.");
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => setWaiting(true), 3000);
    apiFetch("/auth/commuter/options").then(r => r.ok && r.json()).then(data => {
      if (data?.google) setClientId(data.google);
    }).catch(() => {}).finally(() => {
      clearTimeout(timer);
      setWaiting(false);
    });
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!clientId) return;
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.onload = () => {
      const api = (window as Window & { google?: { accounts?: { id?: GoogleButton } } }).google?.accounts?.id;
      if (!api || !google.current) return;
      api.initialize({ client_id: clientId, callback: data => {
        if (google.current) void submit(data.credential);
      } });
      api.renderButton(google.current, { text: "continue_with", size: "large" });
    };
    document.head.appendChild(script);
    return () => { script.onload = null; script.remove(); };
  }, [clientId]);

  if (waiting) return <p role="status">Connecting to sign-in services. You can find a bus while you wait.</p>;
  if (!clientId) return null;
  return <section className="auth-form">
    <div ref={google} />
    {message && <p role="alert">{message}</p>}
    <strong>Or sign in with your password</strong>
  </section>;
}
