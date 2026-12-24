import { useEffect, useState } from "react";
import { Building2, RefreshCw } from "lucide-react";
import type { Locale } from "@/lib/i18n";
import { BrandMark } from "./chrome";
import { Button } from "./ui/button";

type Branding = { name: string; logoUrl: string | null; primaryColor: string } | null | undefined;

export function WorkspaceLoading({
  locale,
  branding,
  retry,
  error = false,
  paused = false,
  compact = false,
}: {
  locale: Locale;
  branding?: Branding;
  retry?: () => void;
  error?: boolean;
  paused?: boolean;
  compact?: boolean;
}) {
  const [slow, setSlow] = useState(false);
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 8000);
    const check = () => setOnline(navigator.onLine);
    check();
    window.addEventListener("online", check);
    window.addEventListener("offline", check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", check);
      window.removeEventListener("offline", check);
    };
  }, []);
  const ar = locale === "ar";
  const offline = !online || paused;
  const message = offline
    ? ar
      ? "لا يوجد اتصال بالإنترنت"
      : "You’re offline"
    : error
      ? ar
        ? "تعذر فتح مساحة العمل"
        : "Couldn’t open your workspace"
      : slow
        ? ar
          ? "يستغرق التحميل وقتًا أطول من المتوقع"
          : "Taking longer than expected"
        : ar
          ? "جارٍ فتح مساحة العمل…"
          : "Opening your workspace…";
  return (
    <section
      className={compact ? "workspace-loading workspace-loading--compact" : "workspace-loading"}
      lang={locale}
      dir={ar ? "rtl" : "ltr"}
      aria-busy={!error && !offline}
    >
      <div className="workspace-loading__content">
        {!compact && (
          <div className="workspace-loading__brand">
            {branding?.logoUrl ? (
              <img src={branding.logoUrl} alt="" />
            ) : branding || branding === undefined ? (
              <span className="workspace-loading__brand-icon">
                <Building2 aria-hidden="true" size={25} />
              </span>
            ) : (
              <BrandMark alt="" />
            )}
            <span>
              <strong>
                {branding === undefined ? "FieldOps" : branding?.name || "HiTechNour"}
              </strong>
              <small>FieldOps</small>
            </span>
          </div>
        )}
        {!error && !offline && <span className="workspace-loading__spinner" aria-hidden="true" />}
        <div className="workspace-loading__message" role="status" aria-live="polite">
          <h1>{message}</h1>
          {offline && (
            <p>
              {ar
                ? "أعد الاتصال للمحاولة مجددًا. ستبقى حركات الحضور المحفوظة على هذا الجهاز."
                : "Reconnect to try again. Attendance saved on this device will remain here."}
            </p>
          )}
          {error && !offline && (
            <p>
              {ar ? "تحقق من الاتصال ثم حاول مرة أخرى." : "Check your connection and try again."}
            </p>
          )}
          {slow && !error && !offline && (
            <p>
              {ar ? "ما زلنا نعمل على فتح مساحة العمل." : "We’re still opening your workspace."}
            </p>
          )}
        </div>
        {retry && (error || slow || offline) && (
          <Button variant="outline" onClick={retry}>
            <RefreshCw size={16} />
            {ar ? "إعادة المحاولة" : "Try again"}
          </Button>
        )}
      </div>
    </section>
  );
}
