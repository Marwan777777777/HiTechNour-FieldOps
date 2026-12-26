import "./task-space.css";
import { useState, type ReactNode } from "react";
import {
  CalendarDays,
  ChevronRight,
  CircleCheck,
  Clock3,
  LayoutGrid,
  List,
  MapPin,
  Palmtree,
  Phone,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { type Locale, t } from "@/lib/i18n";
import { loadAssignments } from "@/lib/server/field";
import type { Operations } from "@/lib/server/operations";
import { Sheet } from "../ui/sheet";
import { Skeleton } from "../ui/skeleton";
import { assignmentPeriod, orderGroup } from "@/lib/work-schedule";

export type TaskPage = "orders" | "assignments" | "overview";

export function TaskHeader({
  locale,
  page,
  choose,
  leave,
}: {
  locale: Locale;
  page: TaskPage;
  choose: (key: TaskPage) => void;
  leave: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ar = locale === "ar";
  const links = [
    ["orders", ar ? "أوامر العمل" : "Work orders"],
    ["assignments", t(locale, "assignments")],
    ["overview", ar ? "أدوات الموقع" : "Site tools"],
  ] as const;
  return (
    <div className="wk-jobs">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">{t(locale, "tasks")}</h1>
        <button type="button" className="wk-leave" onClick={() => setOpen(true)}>
          <Palmtree size={17} />
          {t(locale, "leave")}
        </button>
      </div>
      <div className="wk-pages" role="group" aria-label={t(locale, "tasks")}>
        {links.map(([id, name]) => (
          <button type="button" key={id} aria-pressed={page === id} onClick={() => choose(id)}>
            {name}
          </button>
        ))}
      </div>
      <Sheet open={open} onOpenChange={setOpen} title={t(locale, "leave")}>
        <div className="worker-shell" dir={ar ? "rtl" : "ltr"}>
          {leave}
        </div>
      </Sheet>
    </div>
  );
}

export function Assignments({
  locale,
  allowed,
  select,
}: {
  locale: Locale;
  allowed: number[];
  select: (site: number) => void;
}) {
  const q = useQuery({ queryKey: ["htn-jobs"], queryFn: () => loadAssignments() });
  const ar = locale === "ar";
  if (q.isLoading) return <Skeleton className="mt-4 h-32" />;
  if (!q.data)
    return (
      <button className="min-h-12 text-accent" onClick={() => q.refetch()}>
        {t(locale, "loadError")} · {t(locale, "retry")}
      </button>
    );
  const { rows, teammates, today } = q.data;
  return (
    <div className="wk-jobs">
      {q.isError || q.isPaused ? (
        <p role="status" className="mt-3 text-warn">
          {t(locale, "loadError")}
        </p>
      ) : null}
      {!rows.length && <p className="py-6 text-sm text-muted">{t(locale, "noJobs")}</p>}
      {(["today", "upcoming"] as const).map((period) => {
        const list = rows.filter((x) => assignmentPeriod(x, today) === period);
        if (!list.length) return null;
        return (
          <section key={period}>
            <h2 className="wk-group">
              <CalendarDays size={16} />
              {period === "today" ? t(locale, "today") : ar ? "القادمة" : "Upcoming"} ·{" "}
              {list.length}
            </h2>
            {list.map((x) => (
              <article className="wk-assignment" key={x.id}>
                <h3 className="flex items-center gap-2 font-semibold">
                  <MapPin className="shrink-0 text-accent" size={17} />
                  <bdi>{x.site_name}</bdi>
                </h3>
                <p className="mt-1 text-xs text-muted">
                  <bdi dir="ltr">
                    {x.start_date}
                    {x.end_date !== x.start_date ? " – " + x.end_date : ""}
                  </bdi>
                </p>
                {x.task && (
                  <p className="mt-3 font-medium" dir="auto">
                    {x.task}
                  </p>
                )}
                {x.notes && (
                  <p className="mt-1 whitespace-pre-line text-sm text-muted" dir="auto">
                    {x.notes}
                  </p>
                )}
                {period === "today" && allowed.includes(x.site_id) && (
                  <button className="wk-action" onClick={() => select(x.site_id)}>
                    {ar ? "فتح أوامر العمل" : "Open work orders"}
                    <ChevronRight size={16} className="rtl:rotate-180" />
                  </button>
                )}
              </article>
            ))}
          </section>
        );
      })}
      <h2 className="wk-group">{t(locale, "teamMembers")}</h2>
      {!teammates.length && <p className="text-sm text-muted">{t(locale, "noTeammates")}</p>}
      {teammates.map((m, i) => (
        <div className="flex items-center justify-between gap-3 border-b border-line py-2" key={i}>
          <div className="min-w-0">
            <strong className="text-sm">
              <bdi>{m.full_name}</bdi>
            </strong>
            <p className="text-xs text-muted">
              {[m.title, m.site_name, m.task].filter(Boolean).join(" · ")}
            </p>
          </div>
          {m.phone && (
            <a
              href={"tel:" + m.phone}
              aria-label={(ar ? "اتصل بـ " : "Call ") + m.full_name}
              className="grid size-11 shrink-0 place-items-center rounded-full bg-elevated text-accent"
            >
              <Phone size={18} />
            </a>
          )}
        </div>
      ))}
    </div>
  );
}

type Order = Operations["orders"][number];
export function WorkOrders({
  orders,
  today,
  locale,
  label,
  edit,
  evidence,
}: {
  orders: Order[];
  today: string;
  locale: Locale;
  label: (key: string) => string;
  edit: (x: Order) => void;
  evidence: (x: Order) => ReactNode;
}) {
  const [board, setBoard] = useState(false);
  const [filter, setFilter] = useState<"all" | "due" | "done">("all");
  const ar = locale === "ar";
  const groups = ["open", "in_progress", "blocked", "done"];
  const filters = [
    ["all", ar ? "الكل" : "All"],
    ["due", ar ? "مستحق" : "Due"],
    ["done", label("done")],
  ] as const;
  const visible = orders.filter((x) => filter === "all" || orderGroup(x, today) === filter);
  function row(x: Order) {
    const late = x.status !== "done" && x.due_date && x.due_date < today;
    return (
      <article className="wk-order" key={x.id}>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className={"wk-state wk-" + x.status}>{label(x.status)}</span>
          <span
            className={
              ["urgent", "high"].includes(x.priority) ? "font-semibold text-warn" : "text-muted"
            }
          >
            {label(x.priority)} · <bdi>#{x.id}</bdi>
          </span>
        </div>
        <h3 className="mt-3 text-base font-bold" dir="auto">
          {x.title}
        </h3>
        {x.description && (
          <p className="mt-1 whitespace-pre-line text-sm text-muted" dir="auto">
            {x.description}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          {x.engineer && <bdi>{x.engineer}</bdi>}
          {x.zone && (
            <span className="flex items-center gap-1">
              <MapPin size={14} />
              <bdi>{x.zone}</bdi>
            </span>
          )}
          {x.due_date && (
            <span className={"flex items-center gap-1 " + (late ? "text-bad" : "")}>
              <Clock3 size={14} />
              {late ? (ar ? "متأخر" : "Overdue") : label("due_date")} ·{" "}
              {x.due_date === today ? t(locale, "today") : <bdi>{x.due_date}</bdi>}
            </span>
          )}
        </div>
        {x.completion_notes && (
          <p className="mt-2 text-sm" dir="auto">
            {x.completion_notes}
          </p>
        )}
        <div className="flex flex-wrap gap-2">{evidence(x)}</div>
        <button type="button" className="wk-action" onClick={() => edit(x)}>
          <CircleCheck size={17} />
          {label("task")}
          <ChevronRight size={16} className="ms-auto rtl:rotate-180" />
        </button>
      </article>
    );
  }
  if (!orders.length)
    return (
      <p className="py-5 text-sm text-muted">
        {ar ? "لا توجد أوامر عمل في هذا الموقع." : "No work orders at this site."}
      </p>
    );
  return (
    <div className="wk-jobs">
      <div className="wk-filters" role="group" aria-label={label("orders")}>
        {filters.map(([key, name]) => (
          <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
            {name}{" "}
            {key === "all"
              ? orders.length
              : orders.filter((x) => orderGroup(x, today) === key).length}
          </button>
        ))}
        <button
          className="ms-auto"
          aria-label={board ? (ar ? "قائمة" : "List") : ar ? "لوحة" : "Board"}
          onClick={() => setBoard(!board)}
        >
          {board ? <List size={18} /> : <LayoutGrid size={18} />}
        </button>
      </div>
      {!visible.length ? (
        <p className="py-4 text-sm text-muted">{label("empty")}</p>
      ) : board ? (
        <div className="wk-board">
          {groups.filter((k) => visible.some((x) => x.status === k)).map((k) => {
            const group = visible.filter((x) => x.status === k);
            return (
              <section key={k}>
                <h3 className="mb-2 text-sm font-semibold">
                  {label(k)} · {group.length}
                </h3>
                {group.map(row)}
              </section>
            );
          })}
        </div>
      ) : (
        visible.map(row)
      )}
    </div>
  );
}
