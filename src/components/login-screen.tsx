import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Eye,
  EyeOff,
  Moon,
  Sun,
  Building2,
  Globe,
  UserRound,
  LockKeyhole,
  ArrowRight,
  LoaderCircle,
} from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { type Locale, type Msg, t } from "@/lib/i18n";
import { enforceMobileLogin } from "@/lib/server/device-gate";
import { resolveLoginEmail } from "@/lib/server/login-resolve";
import { BrandMark } from "./chrome";
import "./login.css";

const FACEBOOK_URL = "https://www.facebook.com/HTNTechnologies/";
const LINKEDIN_URL = "https://eg.linkedin.com/company/hitechnourtechnologies-htn";
const ABOUT_URL = "https://hitechnour.net/about/";
const PARTNERS_URL = "https://hitechnour.net/partners/";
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
  const [locale, setLocale] = useState<Locale>("en");
  const [theme, setTheme] = useState<"light" | "dark" | null>(null);
  const [tenant, setTenant] = useState<{
    name: string;
    logoUrl?: string;
    primaryColor: string;
  } | null>(null);
  const [show, setShow] = useState(false);
  const [help, setHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Msg | null>(null);
  const [hidden, setHidden] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const [missing, setMissing] = useState(false);
  const submitting = useRef(false);
  const password = useRef<HTMLInputElement>(null);
  const ar = locale === "ar",
    dark = theme === "dark";
  const hintId = useId(),
    errorId = useId();
  useEffect(() => {
    let night = false;
    try {
      night = (localStorage.getItem("htn_theme") ?? localStorage.getItem("theme")) === "dark";
      if ((localStorage.getItem("htn_locale") ?? localStorage.getItem(LOCALE_KEY)) === "ar")
        setLocale("ar");
    } catch {
      /* Use the light default. */
    }
    setTheme(night ? "dark" : "light");
    const params = new URLSearchParams(location.search);
    if (params.get("session") === "expired") setError("authExpired");
    const abort = new AbortController();
    const slug = params.get("slug");
    fetch("/api/v1/tenant/config" + (slug ? "?slug=" + encodeURIComponent(slug) : ""), {
      signal: abort.signal,
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && !data.isDefault) setTenant(data);
      })
      .catch(() => undefined);
    const viewport = window.visualViewport;
    // Wait for the viewport to recover before expanding the map. A field
    // blur can otherwise move the submit button between touch down and click.
    let height = window.innerHeight;
    let width = window.innerWidth;
    let collapsed = false;
    function resize() {
      if (viewport && viewport.scale !== 1) return;
      const field = document.activeElement;
      const available = viewport?.height ?? window.innerHeight;
      if (width !== window.innerWidth) {
        width = window.innerWidth;
        height = window.innerHeight;
        collapsed = false;
      }
      if (!collapsed && !(field instanceof HTMLInputElement)) height = window.innerHeight;
      collapsed = height - available > 110 && (collapsed || field instanceof HTMLInputElement);
      setKeyboard(collapsed);
      if (
        collapsed &&
        field instanceof HTMLInputElement &&
        field.getBoundingClientRect().bottom > available + (viewport?.offsetTop ?? 0)
      ) {
        field.scrollIntoView({ block: "center" });
      }
    }
    function visibility() {
      setHidden(document.hidden);
    }
    visibility();
    viewport?.addEventListener("resize", resize);
    window.addEventListener("resize", resize);
    document.addEventListener("focusin", resize);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      abort.abort();
      viewport?.removeEventListener("resize", resize);
      window.removeEventListener("resize", resize);
      document.removeEventListener("focusin", resize);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  useEffect(() => {
    if (!theme) return;
    const root = document.documentElement;
    root.lang = locale;
    root.dir = ar ? "rtl" : "ltr";
    root.dataset.theme = theme;
    document
      .querySelector("meta[name=theme-color]")
      ?.setAttribute("content", dark ? "#080d14" : "#ffffff");
  }, [locale, theme, ar, dark]);
  function toggle(language: boolean) {
    const next = ar ? "en" : "ar",
      mode = dark ? "light" : "dark";
    if (language) setLocale(next);
    else {
      setMissing(false);
      setTheme(mode);
    }
    try {
      if (language) {
        localStorage.setItem(LOCALE_KEY, next);
        localStorage.setItem("htn_locale", next);
      } else localStorage.setItem("htn_theme", mode);
    } catch {
      /* Session only. */
    }
  }
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting.current) return;
    const form = new FormData(e.currentTarget);
    const username = String(form.get("username") ?? "").trim(),
      value = String(form.get("password") ?? "");
    if (!username || !value || value.length < 8) {
      setError(!username || !value ? "authRequired" : "authShort");
      if (!username) document.getElementById(usernameId)?.focus();
      else password.current?.focus();
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      const resolved = await resolveLoginEmail({
        data: {
          username,
          slug: new URLSearchParams(location.search).get("slug"),
          host: location.host,
        },
      }).catch(() => ({ email: toAuthEmail(username) }));
      const res = await authClient.signIn.email({ email: resolved.email, password: value });
      if (res.error) {
        const { status, message, code } = res.error;
        setError(
          status === 429 || message?.includes("LOCKED_OUT") || code === "LOCKED_OUT"
            ? "lockedOut"
            : code === "SESSION_EXPIRED"
              ? "authExpired"
              : status >= 500
                ? "authServer"
                : !status
                  ? "authNetwork"
                  : "incorrectCreds",
        );
        return;
      }
      try {
        await enforceMobileLogin();
      } catch (err) {
        const message = err instanceof Error ? err.message : "";
        if (message.includes("PASSWORD_CHANGE_REQUIRED")) {
          await navigate({ to: "/" });
          return;
        }
        await authClient.signOut();
        setError(
          message.includes("MOBILE_ONLY")
            ? "mobileOnly"
            : message.includes("Unauthorized")
              ? "authExpired"
              : err instanceof TypeError || !navigator.onLine
                ? "authNetwork"
                : "authServer",
        );
        return;
      }
      await navigate({ to: "/" });
    } catch (err) {
      setError(
        err instanceof Error && err.message.includes("LOCKED_OUT")
          ? "lockedOut"
          : err instanceof TypeError || !navigator.onLine
            ? "authNetwork"
            : "authServer",
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  const color = tenant?.primaryColor;
  let style: CSSProperties | undefined;
  if (color && /^#[0-9a-f]{6}$/i.test(color)) {
    const rgb = [1, 3, 5]
      .map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
      .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    const luminance = rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
    // Keep the default action if the brand cannot support both link and button text.
    if (dark ? luminance > 0.25 : luminance < 0.18)
      style = { "--identity": color } as CSSProperties;
  }
  const art = dark ? "night" : "day";
  return (
    <main
      id="login-screen"
      className="auth"
      lang={locale}
      dir={ar ? "rtl" : "ltr"}
      style={style}
      data-keyboard={keyboard}
      data-paused={hidden}
      data-night={dark}
    >
      <header className="auth-bar">
        <div className="auth-brand">
          {tenant?.logoUrl ? (
            <img alt="" src={tenant.logoUrl} />
          ) : tenant ? (
            <Building2 aria-hidden />
          ) : (
            <BrandMark alt="" />
          )}
          <div>
            <strong dir="ltr">FieldOps</strong>
            <bdi>{tenant?.name ?? "HiTechNour"}</bdi>
          </div>
        </div>
        <div className="auth-tools">
          <button type="button" lang={ar ? "en" : "ar"} onClick={() => toggle(true)}>
            <Globe size={19} aria-hidden />
            {ar ? "English" : "العربية"}
          </button>
          <button
            type="button"
            aria-label={t(locale, dark ? "useLight" : "useDark")}
            onClick={() => toggle(false)}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
        </div>
      </header>
      <div className="auth-map" aria-hidden="true">
        <div className="auth-scene" dir="ltr">
          {theme && !missing && (
            <picture key={art}>
              <source media="(max-width: 899px)" srcSet={"/auth/" + art + "-phone.webp"} />
              <img
                decoding="async"
                alt=""
                src={"/auth/" + art + ".webp"}
                onError={() => setMissing(true)}
              />
            </picture>
          )}
          <svg viewBox="0 0 887 887" className="auth-signal">
            <path
              d="M26 775 L137 710 Q155 699 151 681 Q147 665 167 653 L236 614 Q249 606 265 611 L350 646 Q368 654 384 645 L454 604 Q466 598 466 568"
              fill="none"
              stroke="white"
              strokeWidth="5"
              strokeLinecap="round"
              pathLength="100"
            />
            <circle cx="466" cy="568" r="17" fill="none" stroke="#00e7f6" strokeWidth="2" />
          </svg>
        </div>
      </div>
      <section className="auth-panel" aria-labelledby="welcome">
        <form onSubmit={onSubmit} autoComplete="on" noValidate onInput={() => setError(null)}>
          <h1 id="welcome">{t(locale, "welcomeBack")}</h1>
          <p className="auth-intro">{t(locale, "workspaceSignIn")}</p>
          <label htmlFor={usernameId}>{t(locale, "username")}</label>
          <div className="auth-input">
            <UserRound aria-hidden />
            <input
              id={usernameId}
              name="username"
              dir="auto"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              enterKeyHint="next"
              aria-describedby={error ? errorId : undefined}
            />
          </div>
          <div className="auth-password">
            <label htmlFor={passwordId}>{t(locale, "password")}</label>
            <button
              type="button"
              aria-expanded={help}
              aria-controls={hintId}
              onClick={() => setHelp(!help)}
            >
              {t(locale, "forgot")}
            </button>
          </div>
          <div className="auth-input">
            <LockKeyhole aria-hidden />
            <input
              ref={password}
              id={passwordId}
              name="password"
              dir="auto"
              type={show ? "text" : "password"}
              required
              minLength={8}
              autoComplete="current-password"
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              enterKeyHint="go"
              aria-describedby={error ? errorId : undefined}
            />
            <button
              type="button"
              onClick={() => setShow(!show)}
              aria-label={t(locale, show ? "hidePassword" : "showPassword")}
            >
              {show ? <EyeOff /> : <Eye />}
            </button>
          </div>
          <p id={hintId} hidden={!help} className="auth-hint">
            {t(locale, "forgotHint")}
          </p>
          {error && (
            <p className="auth-error" id={errorId} role="alert">
              {t(locale, error)}
            </p>
          )}
          <button type="submit" disabled={busy} className="auth-submit" aria-live="polite">
            {t(locale, busy ? "signingIn" : "loginAction")}
            {busy ? (
              <LoaderCircle className="auth-spin" aria-hidden />
            ) : (
              <ArrowRight className="auth-arrow" aria-hidden />
            )}
          </button>
          <p className="auth-access">{t(locale, "accessHelp")}</p>
        </form>
        {!tenant && (
          <footer>
            <a href={ABOUT_URL} target="_blank" rel="noopener noreferrer">
              {t(locale, "about")}
            </a>
            <a href={PARTNERS_URL} target="_blank" rel="noopener noreferrer">
              {t(locale, "partners")}
            </a>
            <a
              href={FACEBOOK_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t(locale, "facebook")}
            >
              Facebook
            </a>
            <a
              href={LINKEDIN_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t(locale, "linkedin")}
            >
              LinkedIn
            </a>
          </footer>
        )}
      </section>
    </main>
  );
}
