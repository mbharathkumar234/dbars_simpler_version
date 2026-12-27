import { PasswordInput } from "../components/PasswordInput";
import { FormEvent, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { motion } from "framer-motion";
import { BusFront, Loader2, UserPlus } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useLanguage, LANGUAGE_LABELS, type Language } from "../contexts/LanguageContext";
import { apiFetch } from "../lib/apiClient";
import toast from "react-hot-toast";

export default function Register() {
  const { register } = useAuth();
  const { t } = useLanguage();
  const { state } = useLocation();
  const [form, setForm] = useState<{
    name: string; email: string; password: string; phone: string;
    preferred_lang: string; role: string;
  }>({
    name: "", email: "", password: "", phone: "",
    preferred_lang: "en", role: "commuter",
  });
  const [loading, setLoading] = useState(false);

  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");

  const update = (field: string, value: string) => setForm({ ...form, [field]: value });

  async function sendCode() {
    setLoading(true);
    setError("");
    try {
      const response = await apiFetch("/auth/commuter/send", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: form.email }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Check your email address.");
      setCode("");
      setSent(true);
      toast.success("Verification code sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send code.");
    } finally {
      setLoading(false);
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!sent) return sendCode();
    setError("");
    setLoading(true);
    try {
      await register({ ...form, code });
      toast.success("Email verified!");
    } catch (err: any) {
      setError(err.message || "Registration failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <motion.div
        className="auth-card"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
      >
        <div className="auth-header">
          <div className="brand-icon"><BusFront size={24} /></div>
          <h1>{t("auth.register_title")}</h1>
          <p>{sent ? "Enter the code sent to " + form.email : "Verify your email once to use a password. Already registered? Use your existing password here to verify."}</p>
        </div>

        <Link className="secondary-button guest-search" to="/predict">{t("auth.guest_search")}</Link>
        <form onSubmit={handleSubmit} className="auth-form">
          <fieldset hidden={sent} disabled={loading || sent} className={sent ? "hidden" : "grid gap-3 min-w-0"}>
          <div className="form-group">
            <label htmlFor="auth-name">{t("auth.name")}</label>
            <input id="auth-name" type="text" value={form.name} onChange={(e) => update("name", e.target.value)} required minLength={2} maxLength={100} placeholder="Bharath Kumar" />
          </div>
          <div className="form-group">
            <label htmlFor="auth-email">{t("auth.email")}</label>
            <input id="auth-email" type="email" value={form.email} onChange={(e) => update("email", e.target.value)} required placeholder="you@example.com" />
          </div>
          <div className="form-group">
            <label htmlFor="auth-password">{t("auth.password")}</label>
            <PasswordInput id="auth-password"  value={form.password} onChange={(e) => update("password", e.target.value)} required minLength={6} maxLength={100} autoComplete="new-password" placeholder="Minimum 6 characters" />
          </div>
          <div className="form-group">
            <label htmlFor="auth-phone">{t("auth.phone")}</label>
            <input id="auth-phone" type="tel" value={form.phone} onChange={(e) => update("phone", e.target.value)} placeholder="+91 98765 43210" />
          </div>
          <div className="form-group">
            <label htmlFor="auth-language">{t("auth.language")}</label>
            <select id="auth-language" value={form.preferred_lang} onChange={(e) => update("preferred_lang", e.target.value)}>
              {(Object.keys(LANGUAGE_LABELS) as Language[]).map((l) => (
                <option key={l} value={l}>{LANGUAGE_LABELS[l]}</option>
              ))}
            </select>
          </div>

          </fieldset>
          {sent && <>
            <label className="form-group">Six-digit verification code
              <input autoFocus required inputMode="numeric" autoComplete="one-time-code"
                pattern="[0-9]{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value)} />
            </label>
            <small>Expires in 5 minutes. You can resend after 60 seconds.</small>
          </>}
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="primary-button auth-submit" disabled={loading}>
            {loading ? <Loader2 className="animate-spin" size={18} /> : <UserPlus size={18} />}
            <span>{loading ? t("common.loading") : sent ? "Verify and continue" : "Send verification code"}</span>
          </button>
          {sent && <div className="flex justify-between gap-3">
            <button type="button" disabled={loading} onClick={() => { setSent(false); setCode(""); setError(""); }}>Edit details</button>
            <button type="button" disabled={loading} onClick={sendCode}>Resend code</button>
          </div>}
        </form>

        <div className="auth-footer">
          <p>{t("auth.has_account")} <Link state={state} to="/login">{t("nav.login")}</Link></p>
        </div>
      </motion.div>
    </div>
  );
}
