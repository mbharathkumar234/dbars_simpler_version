import { PasswordInput } from "../components/PasswordInput";
import { FormEvent, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { apiFetch } from "../lib/apiClient";
import { useLanguage } from "../contexts/LanguageContext";

export default function ResetPassword() {
  const { t } = useLanguage();
  const { state } = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(password?: string) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await apiFetch(password ? "/auth/password-reset" : "/auth/password-reset/send", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(password ? { email, code, password } : { email }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(typeof result.detail === "string" ? result.detail : "Check your details and try again.");
      if (password) {
        toast.success("Password updated. Sign in with your new password.");
        navigate("/login", { replace: true, state });
      } else {
        setCode("");
        setSent(true);
        setMessage(result.message);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (sent && form.get("password") !== form.get("confirm")) {
      setMessage("Passwords do not match.");
      return;
    }
    void submit(sent ? String(form.get("password")) : undefined);
  }

  return <div className="auth-page">
    <section className="auth-card vote-entry">
      <div className="auth-header">
        <h1>Reset password</h1>
        <p>{sent ? "The code expires in 5 minutes. You can resend after 60 seconds." :
          "Enter your registered email to get a six-digit code. If you only use Google, continue with Google on the sign-in page."}</p>
      </div>
      <form className="auth-form" onSubmit={onSubmit}>
        <label className="form-group">{t("auth.email")}
          <input required type="email" autoComplete="username" value={email} readOnly={sent || busy}
            onChange={event => setEmail(event.target.value)} />
        </label>
        {message && <p role="alert">{message}</p>}
        {sent && <>
          <label className="form-group">Email verification code
            <input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
              value={code} onChange={event => setCode(event.target.value)} />
          </label>
          <label className="form-group">New password
            <PasswordInput name="password" required  autoComplete="new-password" minLength={8} maxLength={100} placeholder="At least 8 characters" />
          </label>
          <label className="form-group">Confirm new password
            <PasswordInput name="confirm" required  autoComplete="new-password" minLength={8} maxLength={100} />
          </label>
        </>}
        <button className="primary-button" type="submit" disabled={busy}>
          {busy ? t("common.loading") : sent ? "Update password" : "Send reset code"}
        </button>
        {sent && <div className="flex justify-between">
          <button type="button" disabled={busy} onClick={() => { setSent(false); setMessage(""); setCode(""); }}>Change email</button>
          <button type="button" disabled={busy} onClick={() => void submit()}>Resend code</button>
        </div>}
      </form>
      <Link className="text-accent" to="/login" state={state}>Back to sign in</Link>
    </section>
  </div>;
}
