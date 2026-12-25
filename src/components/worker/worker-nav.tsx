import { Calendar, FileText, Home, Receipt, User } from "lucide-react";
import { type Locale, type Msg, t } from "@/lib/i18n";

export type WorkerTab = "home" | "jobs" | "reports" | "expenses" | "me";

const TABS: { id: WorkerTab; label: Msg; icon: typeof Home }[] = [
  { id: "home", label: "today", icon: Home },
  { id: "jobs", label: "tasks", icon: Calendar },
  { id: "reports", label: "reports", icon: FileText },
  { id: "expenses", label: "expenses", icon: Receipt },
  { id: "me", label: "myAccount", icon: User },
];

export function WorkerNav({
  tab,
  locale,
  embedded = false,
  onSelect,
}: {
  tab: WorkerTab;
  locale: Locale;
  embedded?: boolean;
  onSelect: (next: WorkerTab) => void;
}) {
  return (
    <nav
      aria-label={locale === "ar" ? "التنقل الرئيسي" : "Primary navigation"}
      className={`wk-nav ${
        embedded
          ? "relative z-20 mt-4 rounded-xl border border-line"
          : "fixed inset-x-0 bottom-0 z-40 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_18px_rgba(0,0,0,0.16)]"
      }`}
    >
      <ul className="mx-auto grid max-w-lg grid-cols-5">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <li key={item.id} className="min-w-0">
              <button
                type="button"
                onClick={() => onSelect(item.id)}
                aria-current={active ? "page" : undefined}
                className={`relative flex min-h-14 w-full flex-col items-center justify-center gap-0.5 px-1 text-[11px] transition-colors ${
                  active ? "font-semibold text-accent" : "font-medium text-faint hover:text-muted"
                }`}
              >
                {active ? (
                  <span
                    className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-accent"
                    aria-hidden
                  />
                ) : null}
                <span
                  className={`flex h-7 w-10 items-center justify-center rounded-full transition-colors ${
                    active ? "bg-[var(--wk-action-soft)]" : ""
                  }`}
                >
                  <Icon className="size-[19px]" strokeWidth={active ? 2.25 : 1.75} />
                </span>
                <span className="max-w-full truncate leading-snug">{t(locale, item.label)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
