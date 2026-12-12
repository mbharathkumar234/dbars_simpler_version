import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { apiFetch } from "../lib/apiClient";

type GoogleButton = {
  initialize(options: { client_id: string; callback: (data: { credential: string }) => void }): void;
  renderButton(node: HTMLElement, options: { text: string; size: string }): void;
};

export default function CommuterLogin() {
  const { acceptSession } = useAuth();
  const navigate = useNavigate();
  const google = useRef<HTMLDivElement>(null);
  const [providers, setProviders] = useState({ google: "", otp: false });
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(action: "send" | "verify" | "google", credential?: string) {
    setBusy(true);
    setMessage("");
    try {
      const response = await apiFetch("/auth/commuter/" + action, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(credential ? { credential } : action === "send" ? { email } : { email, code }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Check your details and try again.");
      if (action === "send") {
        setSent(true);
        setCode("");
        setMessage("Check your inbox. Your code expires in 5 minutes. You can resend after 60 seconds.");
      } else {
        acceptSession(data);
        navigate("/dashboard");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    apiFetch("/auth/commuter/options").then(r => r.ok && r.json()).then(data => {
      if (data) setProviders(data);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!providers.google) return;
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.onload = () => {
      const api = (window as Window & { google?: { accounts?: { id?: GoogleButton } } }).google?.accounts?.id;
      if (!api || !google.current) return;
      api.initialize({ client_id: providers.google, callback: data => {
        if (google.current) void submit("google", data.credential);
      } });
      api.renderButton(google.current, { text: "continue_with", size: "large" });
    };
    document.head.appendChild(script);
    return () => { script.onload = null; script.remove(); };
  }, [providers.google]);

  if (!providers.google && !providers.otp) return null;
  return <section className="auth-form">
    <strong>Commuter sign-in</strong>
    <div ref={google} />
    {providers.otp && <details>
      <summary style={{cursor:"pointer"}}>Continue with an email code</summary>
      <form className="auth-form" onSubmit={e => { e.preventDefault(); void submit(sent ? "verify" : "send"); }}>
        <label className="form-group">Email address
          <input type="email" autoComplete="email" required disabled={busy} value={email}
            onChange={e => { setEmail(e.target.value); setSent(false); setCode(""); setMessage(""); }} />
        </label>
        {sent && <label className="form-group">Six-digit code
          <input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
            value={code} onChange={e => setCode(e.target.value)} />
        </label>}
        <button className="primary-button" disabled={busy}>{busy ? "Please wait…" : sent ? "Verify code" : "Send code"}</button>
        {sent && <button type="button" disabled={busy} onClick={() => submit("send")}>Resend code</button>}
      </form>
    </details>}
    {message && <p role="status">{message}</p>}
    <small>New commuters get an account on first sign-in.</small>
    <strong>Or sign in with your password</strong>
  </section>;
}
