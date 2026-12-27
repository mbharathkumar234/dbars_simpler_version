import { PasswordInput } from "../components/PasswordInput";
import CommuterLogin from "../components/CommuterLogin";
import { FormEvent, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { motion } from "framer-motion";
import { Vote, Loader2, LogIn } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useLanguage } from "../contexts/LanguageContext";
import toast from "react-hot-toast";

export default function Login() {
  const { login } = useAuth();
  const { t } = useLanguage();
  const { state } = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await login(email, password);
      toast.success("Welcome back!");
    } catch (err: any) {
      toast.error(err.message || "Login failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <motion.div
        className="auth-card vote-entry"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
      >
        <div className="auth-header">
          <div className="brand-icon" style={{ margin: '0 auto' }}><Vote size={24} /></div>
          <h1>{t("nav.vote")}</h1>
          <p>{t("auth.vote_prompt")}</p>
        </div>
        <Link className="secondary-button guest-search" to="/predict">{t("auth.guest_search")}</Link>
        <nav className="entry-tabs">
          <span aria-current="page">{t("auth.login_btn")}</span>
          <Link state={state} to="/register">{t("nav.register")}</Link>
        </nav>
        <CommuterLogin />
        <form onSubmit={handleSubmit} className="auth-form">
          <div className="form-group">
            <label htmlFor="auth-email">{t("auth.email")}</label>
            <input id="auth-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@example.com" />
          </div>
          <div className="form-group">
            <label htmlFor="auth-password">{t("auth.password")}</label>
            <PasswordInput id="auth-password"  autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required placeholder="••••••••" />
            <Link className="text-accent" state={state} to="/forgot-password">{t("auth.forgot")}</Link>
          </div>

          <button type="submit" className="primary-button" disabled={loading}>
            {loading ? <Loader2 className="animate-spin" size={18} /> : <LogIn size={18} />}
            <span>{loading ? t("common.loading") : t("auth.login_btn")}</span>
          </button>
        </form>

        <small className="text-muted">{t("auth.survey")}</small>

      </motion.div>
    </div>
  );
}
