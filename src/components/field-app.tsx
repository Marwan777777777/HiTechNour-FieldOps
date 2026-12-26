import { WorkspaceLoading } from "./workspace-loading";
import { Sun,Moon, Languages, LogOut, Shield } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { signOut } from "@/lib/auth/client";
import { type Locale, t } from "@/lib/i18n";
import { bootstrap, type HomeData } from "@/lib/server/field";
import { updateLocale } from "@/lib/server/field";
import { getDeviceId } from "@/lib/device-bind";
import { writeScopedSiteChoice } from "@/lib/worker-site-selection";
import { Button } from "@/components/ui/button";
import { AlertsBell } from "./alerts-bell";
import { BiometricGate } from "./biometric-gate";
import { BrandMark } from "./chrome";
import { PasswordChangeGate } from "./password-change-gate";
import { workerAccent } from "@/lib/worker-accent";
import { canSeeAll } from "@/lib/server/types";
import { WorkerApp } from "./worker-app";
import { WorkerHeader } from "./worker/worker-header";

const AdminApp = lazy(() => import("./admin-app").then((m) => ({ default: m.AdminApp })));

const makeQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: 1, staleTime: 20_000, refetchOnWindowFocus: false },
    },
  });

export function FieldApp({
  email,
  displayName,
}: {
  email?: string;
  displayName?: string;
}) {
  const [client] = useState(makeQueryClient);
  return (
    <QueryClientProvider client={client}>
      <FieldShell email={email} displayName={displayName} />
    </QueryClientProvider>
  );
}

function FieldShell({ email, displayName }: { email?: string; displayName?: string }) {
  const [home, setHome] = useState<HomeData | null>(null);
  const [locale, setLocale] = useState<Locale>("en");

  const [theme,setTheme]=useState<"dark"|"light">("light")
  useEffect(()=>{try{if((localStorage.getItem('htn_theme')??localStorage.getItem('theme'))==='dark')setTheme('dark')}catch { /* Storage disabled. Keep the session theme. */ }},[])
  const branding=useQuery({queryKey:['branding',email],queryFn:async()=>{
    const res=await fetch('/api/v1/tenant/config',{cache:"no-store"})
    if(!res.ok)throw new Error("BRANDING_UNAVAILABLE")
    const b=await res.json()
    return b.isDefault?null:b as {name:string,logoUrl:string|null,primaryColor:string}
  }}).data
  useEffect(()=>{
   const root=document.documentElement
   root.dataset.theme=theme
   document.querySelector('meta[name=theme-color]')?.setAttribute('content',theme==='dark'?'#070B12':'#F6F8FC')
   const color = canSeeAll(home?.me.role) ? branding?.primaryColor
     : workerAccent(branding?.primaryColor, theme === "dark");
   if(color && /^#[0-9a-f]{6}$/i.test(color)) root.style.setProperty("--tenant-brand", color)
   else root.style.removeProperty('--tenant-brand')
   return ()=>{root.style.removeProperty('--tenant-brand')}
  },[theme,branding,home?.me.role])
  const boot = useQuery({
    queryKey: ["htn-home"],
    queryFn: async () =>
      bootstrap({ data: { email, name: displayName, deviceId: await getDeviceId() } }),
  });

  // Sign out without destroying pending work or device keys on session expiry.
  useEffect(() => {
    const msg = (boot.error as Error | null)?.message ?? "";
    if (
      msg.includes("ACCOUNT_REMOVED") ||
      msg.includes("ACCOUNT_DEACTIVATED") ||
      msg.includes("Unauthorized")
    ) {
      void signOut(msg.includes("Unauthorized") ? "/?session=expired" : "/").catch(() => undefined);
    }
  }, [boot.error]);

  useEffect(() => {
    try {
      const stored = localStorage.getItem("htn_locale") as Locale | null;
      if (stored === "ar" || stored === "en") setLocale(stored);
    } catch { /* Storage may be disabled. */ }
  }, []);

  useEffect(() => {
    if (boot.data) {
      setHome(boot.data);
      const loc = boot.data.me.locale === "ar" ? "ar" : "en";
      setLocale(loc);
    }
  }, [boot.data]);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
    try { localStorage.setItem("htn_locale", locale); } catch { /* Session only. */ }
  }, [locale]);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    let registration: ServiceWorkerRegistration | undefined;
    // Allow waiting workers to activate after all old clients close.
    const checkForUpdate = () => {
      void registration?.update().catch(() => undefined);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") checkForUpdate();
    };

    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", checkForUpdate);

    void navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => {
        registration = reg;
        checkForUpdate();
      })
      .catch(() => undefined);

    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", checkForUpdate);
    };
  }, []);

  if (!home) {
    return <WorkspaceLoading locale={locale} branding={branding} error={boot.isError} paused={boot.isPaused} retry={() => { if (boot.isError || boot.isPaused) void boot.refetch(); else window.location.reload(); }} />;
  }

  if (home.me.must_change_password) {
    return (
      <PasswordChangeGate
        locale={locale}
        onDone={() => {
          void boot.refetch();
        }}
      />
    );
  }

  const isDesk = canSeeAll(home.me.role);
  const handleToggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    try {
      localStorage.setItem("htn_theme", next);
    } catch {
      /* Storage disabled. Keep the session theme. */
    }
  };
  const handleToggleLocale = () => {
    const next = locale === "en" ? "ar" : "en";
    setLocale(next);
    void updateLocale({ data: { locale: next } });
  };
  const handleSignOut = () => {
    writeScopedSiteChoice(typeof window !== "undefined" ? window.sessionStorage : null, null);
    void signOut();
  };

  const shell = isDesk ? (
    <div className="min-h-dvh bg-bg">
      <Toaster theme={theme} position="top-center" />
      <header className="flex items-center justify-between gap-1 border-b border-line px-3 py-2 bg-surface md:px-6">
        <div className="flex min-w-0 items-center gap-3">
          {branding?.logoUrl?<img alt="" className="size-10 object-contain" src={branding.logoUrl}/>:<BrandMark className="h-9 w-auto md:h-11" />}
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-semibold leading-none md:text-lg">{branding?.name||t(locale, "brand")}</p>
            <p className="hidden md:block mt-1 text-xs uppercase tracking-widest text-muted">
              {t(locale, home.me.role === "ceo" ? "ceoDesk" : "adminDesk")}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button size="icon" variant="ghost" aria-label={locale==="ar"?"تغيير المظهر":"Toggle theme"} onClick={handleToggleTheme}>{theme==="dark"?<Sun size={18}/>:<Moon size={18}/>}</Button>
          <button
            type="button"
            className="min-h-11 rounded-full border border-line px-3 text-xs text-muted"
            onClick={handleToggleLocale}
          >
            <Languages className="me-1 inline size-3" />
            {locale === "en" ? "ع" : "EN"}
          </button>
          <AlertsBell locale={locale} unread={home.unread} />
          <Button variant="ghost" size="icon" onClick={handleSignOut}>
            <LogOut className="size-4" />
            <span className="sr-only">{t(locale, "signOut")}</span>
          </Button>
        </div>
      </header>
      <Suspense
        fallback={
          <WorkspaceLoading locale={locale} branding={branding} compact />
        }
      >
        <AdminApp home={home} locale={locale} onHome={setHome} />
      </Suspense>
    </div>
  ) : (
    <div
      className="worker-shell min-h-dvh"
      data-night={theme === "dark" ? "true" : "false"}
      lang={locale}
    >
      <Toaster theme={theme} position="top-center" />
      <WorkerHeader
        locale={locale}
        theme={theme}
        branding={branding}
        fullName={home.me.full_name}
        roleLabel={home.me.title}
        unread={home.unread}
        onToggleTheme={handleToggleTheme}
        onToggleLocale={handleToggleLocale}
        onSignOut={handleSignOut}
      />
      {!home.me.active ? (
        <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-5 px-6 text-center">
          <Shield className="size-8 text-warn" />
          <p className="font-display text-xl font-semibold">{t(locale, "accountPending")}</p>
          <Button className="mt-2" variant="outline" onClick={() => void boot.refetch()}>
            {t(locale, "retry")}
          </Button>
        </div>
      ) : (
        <WorkerApp home={home} locale={locale} onHome={setHome} />
      )}
    </div>
  );

  if (isDesk) return shell;

  return (
    <BiometricGate locale={locale} userId={home.me.user_id} displayName={home.me.full_name}>
      {shell}
    </BiometricGate>
  );
}
