import { Button } from "@/components/ui/button";
import { type Locale, t } from "@/lib/i18n";
import { LogIn, LogOut, Loader2 } from "lucide-react";
import type { PunchPlan } from "@/lib/punch-plan";

export function PrimaryPunchControl({
  locale,
  isCheckedIn,
  isPending,
  disabled,
  mode,
  targetSiteName,
  recordedSiteName,
  onPunch,
}: {
  locale: Locale;
  isCheckedIn: boolean;
  isPending: boolean;
  disabled: boolean;
  mode: PunchPlan["mode"];
  targetSiteName?: string | null;
  recordedSiteName?: string | null;
  onPunch: () => void;
}) {
  const isPendingMode = mode === "pending";
  const Icon = isCheckedIn ? LogOut : LogIn;

  // Visual button styling based on state
  let buttonVariant = "bg-primary text-primary-foreground hover:bg-primary/90";
  if (isPendingMode) {
    buttonVariant = "bg-amber-600 text-white hover:bg-amber-700 active:bg-amber-800";
  } else if (isCheckedIn) {
    buttonVariant = "bg-rose-600 text-white hover:bg-rose-700 active:bg-rose-800";
  }

  const actionText =
    mode === "waiting"
      ? t(locale, "punchWaitingBtn")
      : isPendingMode
        ? t(locale, isCheckedIn ? "punchSendOutBtn" : "punchSendInBtn")
        : t(locale, isCheckedIn ? "checkOut" : "checkIn");

  const label = isPending ? (
    <span className="flex items-center gap-2">
      <Loader2 className="size-5 animate-spin" />
      <span>{targetSiteName ? `${actionText} · ${targetSiteName}` : "…"}</span>
    </span>
  ) : mode === "waiting" ? (
    <span className="truncate">{actionText}</span>
  ) : (
    <span className="flex min-w-0 items-center justify-center gap-2">
      <Icon className="size-5 shrink-0" />
      <span className="truncate">
        {targetSiteName ? `${actionText} · ${targetSiteName}` : actionText}
      </span>
    </span>
  );

  const showCrossSiteHint =
    isCheckedIn &&
    recordedSiteName &&
    targetSiteName &&
    recordedSiteName !== targetSiteName;

  return (
    <div className="w-full space-y-1.5">
      <Button
        disabled={disabled || isPending}
        onClick={onPunch}
        className={`h-16 w-full rounded-2xl px-4 text-base font-bold shadow-md transition-all active:scale-[0.98] disabled:opacity-50 disabled:active:scale-100 ${buttonVariant}`}
      >
        {label}
      </Button>
      {showCrossSiteHint ? (
        <p className="text-center text-xs text-muted">
          {t(locale, "checkedInAtLabel")}: <strong className="text-fg">{recordedSiteName}</strong>
          {" · "}
          {t(locale, "checkingOutAtLabel")}: <strong className="text-fg">{targetSiteName}</strong>
        </p>
      ) : null}
    </div>
  );
}
