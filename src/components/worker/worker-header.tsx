import { useEffect, useRef, useState } from "react";
import { Languages, LogOut, Moon, Sun, Users } from "lucide-react";
import { AlertsBell } from "@/components/alerts-bell";
import { BrandMark } from "@/components/chrome";
import { type Locale, t } from "@/lib/i18n";

export type WorkerBranding = {
  name: string;
  logoUrl: string | null;
  primaryColor: string;
} | null;

function workerInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

export function WorkerHeader({
  locale,
  theme,
  branding,
  fullName,
  roleLabel,
  unread,
  onToggleTheme,
  onToggleLocale,
  onSignOut,
}: {
  locale: Locale;
  theme: "light" | "dark";
  branding?: WorkerBranding;
  fullName: string;
  roleLabel?: string | null;
  unread: number;
  onToggleTheme: () => void;
  onToggleLocale: () => void;
  onSignOut: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(ev.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const brandName = branding?.name || t(locale, "brand");
  const initials = workerInitials(fullName);

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex h-14 max-w-lg items-center justify-between gap-2 px-3.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          {branding?.logoUrl ? (
            <img
              src={branding.logoUrl}
              alt=""
              className="size-8 shrink-0 rounded-md object-contain"
            />
          ) : (
            <BrandMark className="h-8 w-auto shrink-0" />
          )}
          <div className="min-w-0 leading-tight">
            <p className="truncate font-display text-sm font-bold tracking-tight text-fg">
              {brandName}
            </p>
            <p className="truncate text-[11px] font-medium text-muted">
              {t(locale, "tagline")}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <AlertsBell locale={locale} unread={unread} />

          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label={t(locale, "accountMenu")}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="flex size-11 items-center justify-center rounded-full border border-line bg-elevated text-xs font-bold tracking-tight text-fg transition-colors hover:border-line-strong"
            >
              {initials}
            </button>

            {menuOpen ? (
              <div
                role="menu"
                className="absolute end-0 z-50 mt-2 w-60 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-line bg-surface p-2 shadow-xl"
              >
                <div className="border-b border-line px-3 py-2.5">
                  <p className="truncate text-sm font-semibold text-fg">{fullName}</p>
                  {roleLabel ? (
                    <p className="truncate text-xs text-muted">{roleLabel}</p>
                  ) : null}
                </div>

                <div className="grid gap-0.5 py-1.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onToggleTheme();
                      setMenuOpen(false);
                    }}
                    className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 text-start text-sm text-fg hover:bg-elevated"
                  >
                    <span className="flex items-center gap-2.5">
                      {theme === "dark" ? (
                        <Sun className="size-4 text-muted" />
                      ) : (
                        <Moon className="size-4 text-muted" />
                      )}
                      <span>{t(locale, "themeLabel")}</span>
                    </span>
                    <span className="text-xs font-medium text-muted">
                      {theme === "dark" ? t(locale, "lightMode") : t(locale, "darkMode")}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onToggleLocale();
                      setMenuOpen(false);
                    }}
                    className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 text-start text-sm text-fg hover:bg-elevated"
                  >
                    <span className="flex items-center gap-2.5">
                      <Languages className="size-4 text-muted" />
                      <span>{t(locale, "language")}</span>
                    </span>
                    <span className="text-xs font-semibold text-accent">
                      {locale === "en" ? "العربية" : "English"}
                    </span>
                  </button>
                </div>

                <div className="border-t border-line pt-1.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onSignOut();
                    }}
                    className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 text-start text-sm font-medium text-bad hover:bg-elevated"
                  >
                    <LogOut className="size-4" />
                    <span>{t(locale, "signOut")}</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}

function cairoHour(): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hour12: false,
      timeZone: "Africa/Cairo",
    }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === "hour")?.value);
    return Number.isFinite(h) ? h : new Date().getHours();
  } catch {
    return new Date().getHours();
  }
}

function formatLocalizedDate(todayIso: string, locale: Locale): string {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(todayIso)
    ? new Date(`${todayIso}T12:00:00Z`)
    : new Date();
  if (Number.isNaN(parsed.getTime())) return todayIso;
  try {
    return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "Africa/Cairo",
    }).format(parsed);
  } catch {
    return todayIso;
  }
}

export function WorkerGreeting({
  locale,
  fullName,
  today,
  onOperations,
}: {
  locale: Locale;
  fullName: string;
  today: string;
  onOperations?: () => void;
}) {
  const hour = cairoHour();
  const greetingKey =
    hour < 12 ? "goodMorning" : hour < 17 ? "goodAfternoon" : "goodEvening";
  const firstName = fullName.trim().split(/\s+/)[0] || fullName;
  const dateLabel = formatLocalizedDate(today, locale);

  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-medium text-muted"><bdi>{dateLabel}</bdi></p>
        <h1 className="break-words font-display text-xl font-bold tracking-tight text-fg">
          {t(locale, greetingKey)}
          {locale === "ar" ? "، " : ", "}
          {firstName}
        </h1>
      </div>
      {onOperations && (
        <button type="button" onClick={onOperations}
          className="flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-[var(--wk-action-soft)] px-3 text-sm font-semibold text-accent">
          <Users size={17} aria-hidden />{locale === "ar" ? "العمليات" : "Operations"}
        </button>
      )}
    </div>
  );
}
