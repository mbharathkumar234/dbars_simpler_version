import { useEffect, useRef, useState } from "react";
import { useAuth } from "../contexts/AuthContext";
import { apiFetch, loginOptions } from "../lib/apiClient";

type GoogleButton = {
  initialize(options: { client_id: string; callback: (data: { credential: string }) => void }): void;
  renderButton(node: HTMLElement, options: { text: string; size: string }): void;
};

export default function CommuterLogin() {
  const { acceptSession } = useAuth();
  const google = useRef<HTMLDivElement>(null);
  const [clientId, setClientId] = useState<string>(import.meta.env.VITE_GOOGLE_CLIENT_ID || "");
  const [message, setMessage] = useState("");

  async function submit(credential: string) {
    setMessage("Signing in...");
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
    // Warm the API and honour configuration changes without delaying Google's script.
    let active = true;
    loginOptions().then(data => {
      if (active) setClientId(data.google || "");
    }).catch(() => {});
    return () => { active = false; };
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
    script.onerror = () => setMessage("Google sign-in could not load. Try again or use your password.");
    document.head.appendChild(script);
    return () => { script.onload = script.onerror = null; script.remove(); };
  }, [clientId]);

  if (!clientId) return null;
  return <section className="auth-form">
    <div ref={google} />
    {message && <p role="alert">{message}</p>}
    <strong>Or sign in with your password</strong>
  </section>;
}
