import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { MapPin, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/lib/i18n";
import {
  bulkAssignSite,
  deleteAssignment,
  setSitePriority,
  type AvailableWorker,
  type SiteAssignmentGroup,
} from "@/lib/server/schedule";

const PRIORITIES = ["urgent", "high", "normal", "low"] as const;
const PRIORITY = {
  urgent: { en: "Urgent", ar: "عاجلة", edge: "border-s-bad" },
  high: { en: "High", ar: "عالية", edge: "border-s-warn" },
  normal: { en: "Normal", ar: "عادية", edge: "border-s-accent" },
  low: { en: "Low", ar: "منخفضة", edge: "border-s-line-strong" },
};
const rank = (p: string) => PRIORITIES.indexOf(p as (typeof PRIORITIES)[number]);
const mapsLink = (s: SiteAssignmentGroup) => `https://www.google.com/maps?q=${s.lat},${s.lng}`;

export function DailyBoard({
  locale,
  date,
  sites,
  workers,
  onRefresh,
  viewOnly = false,
}: {
  locale: Locale;
  date: string;
  sites: SiteAssignmentGroup[];
  workers: AvailableWorker[];
  onRefresh: () => void;
  viewOnly?: boolean;
}) {
  const ar = locale === "ar";
  const [addTo, setAddTo] = useState<number | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [find, setFind] = useState("");
  const [task, setTask] = useState("");
  const [newSite, setNewSite] = useState("");

  const planned = sites
    .filter((s) => s.assignments.length > 0 || s.site_id === addTo)
    .sort((a, b) => rank(a.priority) - rank(b.priority) || a.site_name.localeCompare(b.site_name, "ar"));
  const free = workers.filter((w) => !w.assigned_site_id && !w.on_leave);
  const onLeave = workers.filter((w) => w.on_leave);

  const open = (id: number | null) => {
    setAddTo(id);
    setPicked([]);
    setFind("");
    setTask("");
  };
  const onError = (e: unknown) => toast.error(e instanceof Error ? e.message : "Failed");
  const assign = useMutation({
    mutationFn: (siteId: number) =>
      bulkAssignSite({ data: { siteId, userIds: picked, date, task, asDraft: true } }),
    onSuccess: () => {
      open(null);
      onRefresh();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: number) => deleteAssignment({ data: { id } }),
    onSuccess: onRefresh,
    onError,
  });
  const priority = useMutation({
    mutationFn: (v: { siteId: number; priority: string }) => setSitePriority({ data: v }),
    onSuccess: onRefresh,
    onError,
  });

  const copy = async () => {
    const blocks = planned
      .filter((s) => s.assignments.length > 0)
      .map((s, i) => {
        const tasks = [...new Set(s.assignments.map((a) => a.task).filter(Boolean))];
        return [
          `*${i + 1}- ${s.site_name}*`,
          s.assignments.map((a) => a.full_name).join(" – "),
          ...tasks.map((x) => `• ${x}`),
          mapsLink(s),
        ].join("\n");
      });
    if (onLeave.length) blocks.push(`*إجازة*\n${onLeave.map((w) => w.full_name).join(" – ")}`);
    const day = new Date(`${date}T12:00:00`).toLocaleDateString("ar-EG", {
      weekday: "long",
      day: "numeric",
      month: "numeric",
      year: "numeric",
    });
    try {
      await navigator.clipboard.writeText([`توزيعة ${day}`, ...blocks].join("\n\n"));
      toast.success(ar ? "تم النسخ" : "Copied for WhatsApp");
    } catch {
      toast.error(ar ? "تعذر النسخ" : "Could not copy");
    }
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {viewOnly ? null : (
        <select
          className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-elevated px-3 text-sm"
          value={newSite}
          onChange={(e) => {
            if (e.target.value) open(Number(e.target.value));
            setNewSite("");
          }}
        >
          <option value="">{ar ? "+ أضف موقعًا لليوم" : "+ Add a site to this day"}</option>
          {sites
            .filter((s) => s.assignments.length === 0)
            .map((s) => (
              <option key={s.site_id} value={s.site_id}>
                {s.site_name}
              </option>
            ))}
        </select>
        )}
        <Button variant="outline" size="sm" className="h-10" onClick={copy}>
          {ar ? "نسخ للواتساب" : "Copy for WhatsApp"}
        </Button>
      </div>

      {planned.length === 0 && (
        <p className="rounded-xl border border-line bg-surface p-6 text-sm text-muted">
          {ar ? "لا توجد توزيعة لهذا اليوم. أضف أول موقع." : "Nothing planned for this day. Add the first site."}
        </p>
      )}

      <ol className="grid content-start gap-3 md:grid-cols-2 xl:grid-cols-3">
        {planned.map((s, i) => {
          const style = PRIORITY[s.priority as keyof typeof PRIORITY] ?? PRIORITY.normal;
          const tasks = [...new Set(s.assignments.map((a) => a.task).filter(Boolean))];
          return (
            <li key={s.site_id} className={`grid content-start gap-3 rounded-xl border border-s-4 border-line bg-surface p-4 ${style.edge}`}>
              <div className="flex items-start gap-3">
                <span className="font-display text-3xl font-bold leading-none text-muted">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <h3 className="break-words text-base font-semibold text-fg">{s.site_name}</h3>
                  <a className="inline-flex items-center gap-1 text-xs text-accent" href={mapsLink(s)} target="_blank" rel="noopener noreferrer">
                    <MapPin className="size-3.5" />
                    {ar ? "افتح في خرائط جوجل" : "Open in Google Maps"}
                  </a>
                </div>
                <span className="text-xs text-muted">{s.assignments.length}</span>
              </div>
              <select
                aria-label={ar ? "الأولوية" : "Priority"}
                className="h-8 justify-self-start rounded-md border border-line bg-elevated px-2 text-xs"
                value={s.priority}
                disabled={viewOnly}
                onChange={(e) => priority.mutate({ siteId: s.site_id, priority: e.target.value })}
              >
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY[p][locale]}
                  </option>
                ))}
              </select>
              <ul className="flex flex-wrap gap-1.5">
                {s.assignments.map((a) => (
                  <li key={a.id} className="inline-flex items-center gap-1 rounded-full bg-elevated py-1 pe-1 ps-3 text-xs">
                    {a.full_name}
                    {viewOnly ? null : (
                    <button
                      type="button"
                      className="rounded-full p-1 text-muted hover:text-bad"
                      aria-label={`${ar ? "إزالة" : "Remove"} ${a.full_name}`}
                      disabled={remove.isPending}
                      onClick={() => {
                        const q = ar ? `إزالة ${a.full_name}؟` : `Remove ${a.full_name}? A multi-day assignment is removed for all its days.`;
                        if (window.confirm(q)) remove.mutate(a.id);
                      }}
                    >
                      <X className="size-3" />
                    </button>
                    )}
                  </li>
                ))}
              </ul>
              {tasks.map((x) => (
                <p key={x} className="text-xs text-muted">• {x}</p>
              ))}
              {addTo === s.site_id ? (
                <div className="grid gap-2 border-t border-line pt-3">
                  <input
                    className="h-9 rounded-lg border border-line bg-elevated px-3 text-sm"
                    placeholder={ar ? "ابحث بالاسم" : "Search by name"}
                    value={find}
                    onChange={(e) => setFind(e.target.value)}
                  />
                  <div className="max-h-48 overflow-y-auto">
                    {free
                      .filter((w) => w.full_name.toLowerCase().includes(find.trim().toLowerCase()))
                      .map((w) => (
                        <label key={w.user_id} className="flex min-h-9 items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={picked.includes(w.user_id)}
                            onChange={(e) =>
                              setPicked(e.target.checked ? [...picked, w.user_id] : picked.filter((id) => id !== w.user_id))
                            }
                          />
                          {w.full_name}
                        </label>
                      ))}
                  </div>
                  <input
                    className="h-9 rounded-lg border border-line bg-elevated px-3 text-sm"
                    placeholder={ar ? "المهمة (اختياري)" : "Task (optional)"}
                    value={task}
                    onChange={(e) => setTask(e.target.value)}
                  />
                  <div className="flex gap-2">
                    <Button size="sm" disabled={!picked.length || assign.isPending} onClick={() => assign.mutate(s.site_id)}>
                      {ar ? "إضافة" : "Add"} ({picked.length})
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => open(null)}>
                      {ar ? "إلغاء" : "Cancel"}
                    </Button>
                  </div>
                </div>
              ) : viewOnly ? null : (
                <Button size="sm" variant="outline" onClick={() => open(s.site_id)}>
                  {ar ? "أضف أشخاصًا" : "Add people"}
                </Button>
              )}
            </li>
          );
        })}
      </ol>

      {[
        [ar ? "بدون موقع" : "Not assigned yet", free] as const,
        [ar ? "إجازة" : "On leave", onLeave] as const,
      ].map(([title, list]) =>
        list.length ? (
          <section key={title} className="rounded-xl border border-line bg-surface p-4">
            <h3 className="text-sm font-semibold">{title} ({list.length})</h3>
            <p className="mt-1 text-sm text-muted">{list.map((w) => w.full_name).join(" – ")}</p>
          </section>
        ) : null,
      )}
    </div>
  );
}
