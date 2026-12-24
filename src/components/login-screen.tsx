import { useEffect, useId, useState, type CSSProperties, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff, X, Moon, Sun, Building2, ClipboardCheck, UsersRound } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { type Locale, t } from "@/lib/i18n";
import { enforceMobileLogin } from "@/lib/server/device-gate";
import { BrandMark } from "./chrome";

const FACEBOOK_URL = "https://www.facebook.com/HTNTechnologies/";
const LINKEDIN_URL = "https://eg.linkedin.com/company/hitechnourtechnologies-htn";
const ABOUT_URL = "https://hitechnour.net/about/";
const PARTNERS_URL = "https://hitechnour.net/partners/";
const SITE_URL = "https://hitechnour.net/";
const LOCALE_KEY = "htn-locale";

function toAuthEmail(username: string) {
  const value = username.trim().toLowerCase();
  if (value.includes("@")) return value;
  return `${value}@hitechnour.local`;
}

export function LoginScreen() {
  const navigate = useNavigate();
  const usernameId = useId();
  const passwordId = useId();
  const aboutTitleId = useId();
  const [locale, setLocale] = useState<Locale>("en");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [branding, setBranding] = useState<{
    name: string;
    logoUrl: string | null;
    primaryColor: string;
    isDefault: boolean;
  } | null>(null);
  const [mode, setMode] = useState<"in" | "up">("in");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [forgotHint, setForgotHint] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(LOCALE_KEY) ?? localStorage.getItem("htn_locale");
      if (stored === "ar" || stored === "en") setLocale(stored);
      if ((localStorage.getItem("htn_theme") ?? localStorage.getItem("theme")) === "dark")
        setTheme("dark");
    } catch {
      /* Use defaults if storage is unavailable. */
    }
    const controller = new AbortController();
    fetch("/api/v1/tenant/config" + window.location.search, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && !data.isDefault) setBranding(data);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!aboutOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAboutOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [aboutOpen]);

  function setAndStoreLocale(next: Locale) {
    setLocale(next);
    try {
      window.localStorage.setItem(LOCALE_KEY, next);
      window.localStorage.setItem("htn_locale", next);
    } catch {
      /* Keep the selection for this session. */
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const email = toAuthEmail(username);
    const name = username.trim().split("@")[0] || email.split("@")[0];
    try {
      if (mode === "up") {
        const res = await authClient.signUp.email({ email, password, name });
        if (res.error) throw new Error(t(locale, "couldNotCreate"));
      } else {
        const res = await authClient.signIn.email({ email, password });
        if (res.error) {
          const msg = String(res.error.message ?? "");
          if (msg.includes("LOCKED_OUT")) throw new Error(t(locale, "lockedOut"));
          throw new Error(t(locale, "incorrectCreds"));
        }
        try {
          await enforceMobileLogin();
        } catch {
          await authClient.signOut();
          throw new Error(t(locale, "mobileOnly"));
        }
      }
      await navigate({ to: "/" });
    } catch (err) {
      const raw = err instanceof Error ? err.message : "";
      setError(
        raw.includes("LOCKED_OUT") ? t(locale, "lockedOut") : raw || t(locale, "incorrectCreds"),
      );
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
    document.documentElement.dataset.theme = theme;
  }, [locale, theme]);
  const rtl = locale === "ar";
  const brandName = branding?.name || "HiTechNour";
  const brandColor =
    branding && /^#[0-9a-f]{6}$/i.test(branding.primaryColor) ? branding.primaryColor : "#2563eb";
  const logo = branding?.logoUrl ? (
    <img src={branding.logoUrl} alt="" className="login-logo-mark" />
  ) : branding ? (
    <Building2 aria-hidden="true" className="login-logo-mark login-generic-mark" />
  ) : (
    <BrandMark alt="" className="login-logo-mark" />
  );

  return (
    <main
      id="login-screen"
      lang={locale}
      dir={rtl ? "rtl" : "ltr"}
      style={{ "--login-brand": brandColor } as CSSProperties}
    >
      <div className="login-shell">
        <aside className="login-visual" aria-hidden="true">
          <div className="login-brand-lockup">
            {logo}
            <span>
              {brandName}
              <small>FieldOps</small>
            </span>
          </div>
          <div className="login-visual-copy">
            <span className="eyebrow">{rtl ? "إدارة العمليات الميدانية" : "FIELD OPERATIONS"}</span>
            <h2>{rtl ? "مواقعك وفريقك في مساحة واحدة." : "Your sites and teams, together."}</h2>
            <p>
              {rtl
                ? "تابع أعمال الموقع والحضور والتقارير اليومية بوضوح من أي مكان."
                : "Stay connected to your sites, people and daily work in one clear workspace."}
            </p>
            <ul className="login-features">
              <li>
                <Building2 size={18} />
                {rtl ? "متابعة المواقع" : "Site visibility"}
              </li>
              <li>
                <UsersRound size={18} />
                {rtl ? "إدارة فرق العمل" : "Workforce coordination"}
              </li>
              <li>
                <ClipboardCheck size={18} />
                {rtl ? "التقارير اليومية" : "Daily reporting"}
              </li>
            </ul>
          </div>
        </aside>

        <section className="login-panel">
          <div className="login-panel-top">
            <div className="login-mobile-brand">
              {logo}
              <span className="login-brand-name">
                {brandName}
                <small>FieldOps</small>
              </span>
            </div>
            <div className="login-controls">
              <button
                type="button"
                className="theme-toggle"
                aria-label={rtl ? "تغيير المظهر" : "Toggle theme"}
                onClick={() => {
                  const next = theme === "light" ? "dark" : "light";
                  setTheme(next);
                  try {
                    localStorage.setItem("htn_theme", next);
                  } catch {
                    /* Session theme remains active. */
                  }
                }}
              >
                {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
              </button>
              <div className="lang-toggle" role="group" aria-label={t(locale, "switchLang")}>
                <button
                  type="button"
                  className={locale === "ar" ? "is-active" : undefined}
                  aria-pressed={locale === "ar"}
                  onClick={() => setAndStoreLocale("ar")}
                >
                  ع
                </button>
                <button
                  type="button"
                  className={locale === "en" ? "is-active" : undefined}
                  aria-pressed={locale === "en"}
                  onClick={() => setAndStoreLocale("en")}
                >
                  EN
                </button>
              </div>
            </div>
          </div>

          <div className="login-heading">
            <h1>{mode === "in" ? t(locale, "signIn") : t(locale, "signUp")}</h1>
            <p>{mode === "in" ? t(locale, "secureSignIn") : t(locale, "firstAdminHint")}</p>
          </div>

          <form className="login-form" onSubmit={onSubmit} autoComplete="on">
            <label htmlFor={usernameId}>
              {t(locale, "username")}
              <input
                id={usernameId}
                type="text"
                name="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                suppressHydrationWarning
              />
            </label>
            <label htmlFor={passwordId}>
              {t(locale, "password")}
              <span className="password-wrap">
                <input
                  id={passwordId}
                  type={showPassword ? "text" : "password"}
                  name="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === "up" ? "new-password" : "current-password"}
                  suppressHydrationWarning
                />
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={t(locale, showPassword ? "hidePassword" : "showPassword")}
                  title={t(locale, showPassword ? "hidePassword" : "showPassword")}
                >
                  <span className="icon-swap">
                    <Eye
                      className={showPassword ? "icon-off" : "icon-on"}
                      size={16}
                      strokeWidth={1.75}
                    />
                    <EyeOff
                      className={showPassword ? "icon-on" : "icon-off"}
                      size={16}
                      strokeWidth={1.75}
                    />
                  </span>
                </button>
              </span>
            </label>

            {mode === "in" ? (
              <div className="login-meta-row">
                <button type="button" className="forgot-link" onClick={() => setForgotHint(true)}>
                  {t(locale, "forgot")}
                </button>
              </div>
            ) : null}

            {forgotHint ? <p className="login-hint">{t(locale, "forgotHint")}</p> : null}
            {error ? (
              <p className="login-error" role="alert">
                {error}
              </p>
            ) : null}

            <button type="submit" className="primary-button" disabled={busy}>
              {busy ? "…" : mode === "in" ? t(locale, "signInCta") : t(locale, "signUp")}
            </button>
          </form>

          {!branding && (
            <>
              <div className="login-social-links" aria-label="HiTechNour social media">
                <a
                  className="social-link"
                  href={FACEBOOK_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t(locale, "facebook")}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M13.5 21v-8h2.7l.4-3h-3.1V8.1c0-.9.3-1.6 1.7-1.6h1.7V3.8c-.3 0-1.3-.1-2.4-.1-2.4 0-4.1 1.5-4.1 4.2V10H7.7v3h2.7v8h3.1Z" />
                  </svg>
                </a>
                <a
                  className="social-link"
                  href={LINKEDIN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t(locale, "linkedin")}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6.1 8.1H3V21h3.1V8.1ZM4.5 3A1.9 1.9 0 1 0 4.5 6.8 1.9 1.9 0 0 0 4.5 3ZM21 13.6c0-3.9-2.1-5.7-4.9-5.7-2.3 0-3.3 1.3-3.9 2.1V8.1H9.1V21h3.1v-6.4c0-1.7.3-3.3 2.4-3.3 2 0 2 1.9 2 3.4V21H21v-7.4Z" />
                  </svg>
                </a>
              </div>

              <div className="login-company-links" aria-label="HiTechNour company links">
                <button type="button" className="company-link" onClick={() => setAboutOpen(true)}>
                  {t(locale, "about")}
                </button>
                <span className="company-link-separator" aria-hidden="true" />
                <a
                  className="company-link"
                  href={PARTNERS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t(locale, "partners")}
                </a>
              </div>
            </>
          )}

          <button
            type="button"
            className="login-switch"
            onClick={() => {
              setMode(mode === "in" ? "up" : "in");
              setError("");
              setForgotHint(false);
            }}
          >
            {mode === "in" ? t(locale, "needAccount") : t(locale, "haveAccount")}
          </button>

          <div className="login-footer">
            <span>{branding ? brandName + " · FieldOps" : "HiTechNour · FieldOps"}</span>
            <span>{t(locale, "secureAccess")}</span>
          </div>
        </section>
      </div>

      {aboutOpen ? (
        <div
          className="company-about-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby={aboutTitleId}
        >
          <button
            type="button"
            className="company-about-backdrop"
            aria-label={t(locale, "close")}
            onClick={() => setAboutOpen(false)}
          />
          <section className="company-about-card">
            <button
              type="button"
              className="company-about-close"
              onClick={() => setAboutOpen(false)}
              aria-label={t(locale, "close")}
            >
              <X size={16} strokeWidth={1.75} />
            </button>
            <div className="company-about-brand">
              <BrandMark />
              <div>
                <strong>HiTechNour Technologies</strong>
                <span>{t(locale, "aboutEstablished")}</span>
              </div>
            </div>
            <span className="company-about-kicker">{t(locale, "aboutKicker")}</span>
            <h2 id={aboutTitleId}>{t(locale, "aboutTitle")}</h2>
            <p>{t(locale, "aboutBody")}</p>
            <div className="company-about-actions">
              <a
                className="primary-button"
                href={SITE_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t(locale, "visitSite")}
              </a>
              <a className="text-link" href={ABOUT_URL} target="_blank" rel="noopener noreferrer">
                {t(locale, "about")}
              </a>
            </div>
          </section>
        </div>
      ) : null}
    </main>
  );
}
