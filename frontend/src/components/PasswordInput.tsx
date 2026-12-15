import { useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { useLanguage } from "../contexts/LanguageContext";

export function PasswordInput(props: ComponentProps<"input">) {
  const [visible, setVisible] = useState(false);
  const { t } = useLanguage();
  return <span className="password-field">
    <input {...props} type={visible ? "text" : "password"} />
    <button type="button" aria-label={t(visible ? "ui.hide" : "ui.show")} onClick={() => setVisible(!visible)}>
      {visible ? <EyeOff size={18} /> : <Eye size={18} />}
    </button>
  </span>;
}
