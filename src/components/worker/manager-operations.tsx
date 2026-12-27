import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapPin, RefreshCw, Search, TriangleAlert } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { WorkerContractDesk } from "@/components/platform-desk";
import { contractAccess } from "@/lib/server/contracts";
import { loadTeamPunches } from "@/lib/server/field";
import { listScopedAssignments } from "@/lib/server/grants";
import { t, type Locale } from "@/lib/i18n";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  today: string;
  userId: string;
  locale: Locale;
};

export function ManagerOperations({ open, onOpenChange, today, userId, locale }: Props) {
  const ar = locale === "ar";
  const [filter, setFilter] = useState<"attention" | "all" | "reviews">("attention");
  const [search, setSearch] = useState("");
  const assignments = useQuery({
    queryKey: ["manager-assignments", userId, today],
    queryFn: () => listScopedAssignments({ data: { from: today, to: today } }),
    enabled: open,
    staleTime: 0,
  });
  const punches = useQuery({
    queryKey: ["manager-punches", userId, today],
    queryFn: () => loadTeamPunches(),
    enabled: open && assignments.isSuccess && assignments.data.scope !== "none",
    staleTime: 0,
  });
  const access = useQuery({
    queryKey: ["manager-review-access", userId],
    queryFn: () => contractAccess(),
    enabled: open,
    staleTime: 0,
  });
  const canReview = access.data?.canReview && !access.isError;
  const review = filter === "reviews" && canReview;
  const loading = assignments.isFetching || punches.isFetching;
  const failed = assignments.isError || punches.isError;
  const scope = assignments.data?.scope;
  const current = punches.data?.today === today;
  const time = new Intl.DateTimeFormat(ar ? "ar-EG" : "en-GB", {
    timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });

  // The attendance feed is capped and may include earlier open shifts.
  // Only show people with published assignments in the manager's current grant.
  const rows = (assignments.data?.rows ?? []).map((assignment) => {
    const punch = punches.data?.rows.find((row) => row.user_id === assignment.user_id);
    const elsewhere = punch && punch.site_name !== assignment.site_name;
    const attention = !punch || Boolean(elsewhere && punch.type === "check_in");
    return { assignment, punch, attention, elsewhere };
  });
  const exceptions = rows.filter((row) => row.attention);
  const visible = (filter === "all" ? rows : exceptions).filter(({ assignment }) =>
    [assignment.full_name, assignment.site_name].some((value) =>
      value.toLowerCase().includes(search.trim().toLowerCase())),
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={ar ? "عمليات اليوم" : "Today’s operations"}
      className="worker-shell sm:max-w-xl">
      <div className="flex items-center justify-between gap-2 text-sm text-muted">
        <span>{new Intl.DateTimeFormat(ar ? "ar-EG" : "en-GB", { dateStyle: "full" }).format(new Date(today + "T12:00:00Z"))}</span>
        <button type="button" disabled={loading} className="flex size-11 items-center justify-center rounded-lg hover:bg-elevated"
          aria-label={ar ? "تحديث" : "Refresh"} onClick={() => {
            void assignments.refetch();
            if (scope && scope !== "none") void punches.refetch();
            void access.refetch();
          }}>
          <RefreshCw size={18} aria-hidden />
        </button>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-line">
        {(["attention", "all", "reviews"] as const).map((item) => {
          if (item === "reviews" && !canReview) return null;
          const label = item === "reviews" ? (ar ? "مراجعة العقود" : "Contract reviews")
            : item === "all" ? (ar ? "كل التكليفات" : "All assignments")
            : (ar ? "للمتابعة" : "Needs attention");
          const count = item === "all" ? rows.length : exceptions.length;
          return (
            <button key={item} type="button" aria-pressed={item === filter}
              className="min-h-11 border-b-2 border-transparent px-2 text-sm font-semibold text-muted aria-pressed:border-accent aria-pressed:text-accent"
              onClick={() => { setFilter(item); setSearch(""); }}>
              {label}{item !== "reviews" && current && !loading && !failed ? " · " + count : ""}
            </button>
          );
        })}
      </div>
      {review ? <WorkerContractDesk locale={locale} /> : failed ? (
        <p role="alert" className="py-5 text-sm text-bad">{ar ? "تعذر تحميل بيانات الفريق. حاول التحديث." : "Couldn’t load team data. Refresh to try again."}</p>
      ) : loading || !scope ? <p role="status">{t(locale, "loading")}</p>
      : scope === "none" ? (
        <p className="py-5 text-sm text-muted">{ar ? "لم تُمنح صلاحية عرض تكليفات الأقسام." : "Your account has no department assignment access."}</p>
      ) : !current ? (
        <p className="py-5 text-sm text-muted">{ar ? "أعد فتح التطبيق لعرض بيانات اليوم الجديد." : "Reopen FieldOps to see the new day."}</p>
      ) : (
        <>
          <label className="flex items-center gap-2 rounded-xl border border-line px-3 text-muted">
            <Search size={17} aria-hidden />
            <input type="search" aria-label={ar ? "بحث بالاسم أو الموقع" : "Search by name or site"} value={search} onChange={(event) => setSearch(event.target.value)}
              placeholder={ar ? "بحث بالاسم أو الموقع" : "Search by name or site"}
              className="h-11 min-w-0 flex-1 bg-transparent text-base text-fg" />
          </label>
          <p className="text-xs leading-relaxed text-muted">
            {ar ? "آخر ٢٠٠ تسجيل متاح. عدم ظهور تسجيل لا يعني الغياب." : "Based on the latest 200 available punches. A missing record doesn’t confirm absence."}
          </p>
          <ul className="divide-y divide-line">
            {visible.map(({ assignment, punch, attention, elsewhere }) => (
              <li key={assignment.id} className="grid gap-1.5 py-4 text-sm">
                <strong className="text-base text-fg"><bdi>{assignment.full_name}</bdi></strong>
                <span className="flex items-center gap-1.5 text-muted"><MapPin size={15} aria-hidden /><bdi>{assignment.site_name}</bdi></span>
                <span className={attention ? "flex items-center gap-1.5 font-medium text-warn" : "text-ok"}>
                  {attention && <TriangleAlert size={15} aria-hidden />}
                  {punch ? (
                    <span>{t(locale, punch.type === "check_in" ? "checkedIn" : "checkedOut")}
                      {elsewhere && <> · <bdi>{punch.site_name}</bdi></>} · <bdi>{time.format(new Date(punch.actual_time ?? punch.created_at))}</bdi>
                    </span>
                  ) : ar ? "لا يوجد تسجيل متاح" : "No punch found"}
                </span>
              </li>
            ))}
          </ul>
          {!visible.length && <p className="py-3 text-sm text-muted" role="status">
            {search ? (ar ? "لا توجد نتائج" : "No matches") : !rows.length
              ? (ar ? "لا توجد تكليفات منشورة اليوم" : "No published assignments today")
              : (ar ? "لا توجد حالات للمتابعة" : "No exceptions found")}
          </p>}
        </>
      )}
    </Sheet>
  );
}
