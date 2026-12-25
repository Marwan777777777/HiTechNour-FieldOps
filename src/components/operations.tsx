import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  ArrowUpRight,
  Plus,
  Camera,
  Printer,
  TriangleAlert,
  FileText,
  Receipt,
  CheckCheck,
  LayoutGrid,
  List,
} from "lucide-react";
import { toast } from "sonner";
import { operations, saveOperation, sitePhoto, type Operations } from "@/lib/server/operations";
import { compressImage } from "@/lib/compress-image";
import { Button } from "./ui/button";
import { Sheet } from "./ui/sheet";
import type { Locale } from "@/lib/i18n";

const names: Record<string, string> = {
  overview: "Overview|نظرة عامة",
  orders: "Work orders|أوامر العمل",
  items: "BOQ & progress|الكميات والإنجاز",
  reports: "Daily reports|التقارير اليومية",
  blocks: "Blockers|العوائق",
  expenses: "Expenses|المصروفات",
  team: "Workforce|فريق العمل",
  photos: "Evidence & documents|الإثباتات والمستندات",
  project: "Project details|تفاصيل المشروع",
  client: "Client|العميل",
  phase: "Phase|المرحلة",
  target_date: "Target date|تاريخ التسليم",
  project_status: "Project status|حالة المشروع",
  priority: "Priority|الأولوية",
  survey: "Survey|معاينة",
  first_fix: "First fix|تأسيس أول",
  second_fix: "Second fix|تأسيس ثانٍ",
  installation: "Installation|تركيب",
  testing: "Testing & commissioning|الاختبار والتشغيل",
  handover: "Handover|تسليم",
  low: "Low|منخفضة",
  normal: "Normal|عادية",
  high: "High|عالية",
  urgent: "Urgent|عاجلة",
  not_started: "Not started|لم يبدأ",
  in_progress: "In progress|قيد التنفيذ",
  at_risk: "At risk|معرض للخطر",
  delayed: "Delayed|متأخر",
  on_hold: "On hold|متوقف مؤقتًا",
  completed: "Completed|مكتمل",
  item: "Add BOQ item|إضافة بند",
  quantity: "Update totals|تحديث الإجماليات",
  description: "Description|الوصف",
  unit: "Unit|الوحدة",
  ordered: "Ordered|المطلوب",
  delivered: "Delivered|المورّد",
  installed: "Installed|المركب",
  tested: "Tested|المختبر",
  weight: "Weight|الوزن",
  order: "New order|أمر جديد",
  task: "Update order|تحديث الأمر",
  title: "Title|العنوان",
  zone: "Zone|المنطقة",
  assignee_id: "Engineer|المهندس",
  due_date: "Due date|تاريخ الاستحقاق",
  completion_notes: "Completion notes|ملاحظات الإنجاز",
  open: "To do|للتنفيذ",
  blocked: "Blocked|متعطل",
  done: "Completed|مكتمل",
  block: "Raise blocker|سجل عائقًا",
  resolve: "Update blocker|تحديث العائق",
  access: "Site access|دخول الموقع",
  materials: "Materials|المواد",
  approval: "Client approval|اعتماد العميل",
  civil: "Civil works|أعمال مدنية",
  technical: "Technical|فني",
  safety: "Safety|السلامة",
  other: "Other|أخرى",
  category: "Category|الفئة",
  responsible: "Responsible party|الجهة المسؤولة",
  expected: "Expected resolution|موعد الحل المتوقع",
  affected: "Affected work|الأعمال المتأثرة",
  resolution: "Resolution or escalation notes|ملاحظات الحل أو التصعيد",
  resolved: "Resolved|تم الحل",
  escalated: "Escalated|مصعّد",
  expense: "New expense|مصروف جديد",
  reviewExpense: "Review expense|مراجعة المصروف",
  amount: "Amount (EGP)|المبلغ بالجنيه المصري",
  fuel: "Fuel|وقود",
  transport: "Transport|مواصلات",
  tools: "Tools|أدوات",
  meals: "Meals|وجبات",
  lodging: "Lodging|إقامة",
  rejected: "Rejected|مرفوض",
  reimbursed: "Reimbursed|تم السداد",
  report: "Daily report|تقرير يومي",
  reviewReport: "Review report|مراجعة التقرير",
  work: "Work completed|الأعمال المنجزة",
  problems: "Problems encountered|المشكلات",
  tomorrow: "Tomorrow’s plan|خطة الغد",
  notes: "Additional notes|ملاحظات إضافية",
  day: "Date|التاريخ",
  status: "Status|الحالة",
  draft: "Draft|مسودة",
  submitted: "Submitted|قيد المراجعة",
  approved: "Approved|معتمد",
  returned: "Returned for correction|معاد للتصحيح",
  feedback:
    "Review notes (required for returns or rejections)|الملاحظات مطلوبة عند الإعادة أو الرفض",
  photo: "Photograph|صورة",
  receipt: "Receipt|الإيصال",
  site: "Site|الموقع",
  save: "Save|حفظ",
  empty: "No records yet|لا توجد سجلات بعد",
  progress: "Installation progress|نسبة التركيب",
  missing: "Missing reports|تقارير ناقصة",
  pending: "Pending expenses|مصروفات معلقة",
  onsite: "On site now|بالموقع الآن",
  active: "Active sites|مواقع نشطة",
  unresolved: "Open blockers|عوائق مفتوحة",
};
const label = (locale: Locale) => (key: string) =>
  names[key]?.split("|")[locale === "ar" ? 1 : 0] ?? key;
const statuses = "open in_progress blocked done".split(" ");
const sections = "overview orders items reports blocks expenses team photos".split(" ");
type Item = Operations["items"][number];
type Report = Operations["reports"][number];
type Props = { locale: Locale; owner: string };
const progress = (rows: Item[], k: "delivered" | "installed" = "installed") =>
  rows.length
    ? Math.round(
        (100 * rows.reduce((v, r) => v + (r.weight * r[k]) / r.ordered, 0)) /
          rows.reduce((v, r) => v + r.weight, 0),
      )
    : null;
function Bar({ value }: { value: number | null }) {
  return value === null ? (
    <>—</>
  ) : (
    <div className="flex min-w-28 items-center gap-2">
      <div className="ops-progress flex-1">
        <i style={{ width: value + "%" }} />
      </div>
      <strong dir="ltr">{value}%</strong>
    </div>
  );
}
function useOperations(owner: string) {
  return useQuery({
    queryKey: ["operations", owner],
    queryFn: () => operations(),
    refetchInterval: 60000,
    refetchOnWindowFocus: true,
  });
}
function Load({ q, locale }: { q: ReturnType<typeof useOperations>; locale: Locale }) {
  const ar = locale === "ar";
  return (
    <div role="status" className="ops-panel">
      {q.isPaused ? (
        ar ? (
          "أعد الاتصال لعرض الموقع"
        ) : (
          "Reconnect to load site data"
        )
      ) : q.isError ? (
        <Button onClick={() => q.refetch()}>
          {ar ? "تعذر التحميل · أعد المحاولة" : "Unable to load · Retry"}
        </Button>
      ) : ar ? (
        "جارٍ التحميل…"
      ) : (
        "Loading…"
      )}
    </div>
  );
}
function Tag({ value, l }: { value: string; l: (k: string) => string }) {
  return (
    <span
      className={
        "ops-tag " +
        (["approved", "done", "completed", "resolved"].includes(value)
          ? "text-ok"
          : ["urgent", "delayed", "rejected", "escalated", "blocked", "returned"].includes(value)
            ? "text-bad"
            : ["high", "at_risk", "submitted"].includes(value)
              ? "text-warn"
              : "text-accent")
      }
    >
      {l(value)}
    </span>
  );
}
export function Dashboard({
  owner,
  locale,
  open,
  attendance,
  manage,
}: {
  owner: string;
  locale: Locale;
  open: (site: number, view: string) => void;
  manage: () => void;
  attendance?: {
    totalWorkers: number;
    presentToday: number;
    lateToday: number;
    absentToday: number;
  };
}) {
  const [find, setFind] = useState("");
  const [hidden, setHidden] = useState(false);
  const q = useOperations(owner),
    d = q.data,
    l = label(locale),
    ar = locale === "ar";
  if (!d || d.userId !== owner) return <Load q={q} locale={locale} />;
  const rows = d.sites
    .map((s) => {
      const issues = d.blocks.filter((x) => x.site_id === s.id && x.status !== "resolved").length;
      const delayed =
        s.project_status === "delayed" ||
        !!(s.target_date && s.target_date < d.today && s.project_status !== "completed");
      const missing =
        d.team.some((p) => p.site_id === s.id) &&
        !d.reports.some(
          (x) =>
            x.site_id === s.id && x.day === d.today && ["approved", "submitted"].includes(x.status),
        );
      const pending = d.expenses.filter(
        (x) => x.site_id === s.id && x.status === "submitted",
      ).length;
      return {
        s,
        issues,
        delayed,
        missing,
        pending,
        attention:
          delayed || issues > 0 || missing || pending > 0 || s.project_status === "at_risk",
      };
    })
    .sort((a, b) => Number(b.attention) - Number(a.attention));
  const metrics = {
    active: rows.length,
    onsite: d.team.filter((p) => p.present).length,
    delayed: rows.filter((r) => r.delayed).length,
    unresolved: rows.reduce((v, r) => v + r.issues, 0),
    missing: rows.filter((r) => r.missing).length,
    pending: rows.reduce((v, r) => v + r.pending, 0),
  };
  return (
    <div className="ops mb-6">
      <div className="ops-row">
        <div>
          <small>
            {d.today} · {ar ? "القاهرة" : "Cairo"}
          </small>
          <h1>{ar ? "عمليات المواقع" : "Field operations"}</h1>
        </div>
        <Button onClick={manage}>
          <Building2 size={17} />
          {ar ? "إدارة المواقع" : "Manage sites"}
        </Button>
      </div>
      {q.isError || q.isPaused ? <Load q={q} locale={locale} /> : null}
      <section className="ops-panel ops-metrics">
        {Object.entries(metrics)
          .slice(0, 4)
          .map(([k, v]) => (
            <div key={k}>
              <small>{l(k)}</small>
              <b className={v && ["delayed", "unresolved"].includes(k) ? "text-warn" : ""}>{v}</b>
            </div>
          ))}
      </section>
      <div className="ops-grid">
        <section className="ops-panel ops-list">
          <div className="ops-row">
            <h2>{ar ? "المشروعات" : "Site portfolio"}</h2>
            <small>
              {rows.filter((r) => r.attention).length} {ar ? "تحتاج للمتابعة" : "need attention"}
            </small>
          </div>
          <div className="flex gap-2">
            <input
              type="search"
              className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-elevated px-3 text-sm"
              placeholder={ar ? "ابحث عن موقع أو عميل" : "Search site or client"}
              value={find}
              onChange={(e) => { setFind(e.target.value); setHidden(false); }}
            />
            <Button variant="outline" size="sm" aria-expanded={!hidden} onClick={() => setHidden(!hidden)}>
              {hidden ? (ar ? "إظهار" : "Show") : (ar ? "إخفاء" : "Hide")} ({rows.length})
            </Button>
          </div>
          {!rows.length && l("empty")}
          <div className="max-h-[60dvh] overflow-y-auto" hidden={hidden}>
          {rows
            .filter(({ s }) => `${s.name} ${s.client}`.toLowerCase().includes(find.trim().toLowerCase()))
            .map(({ s, issues, delayed, missing, pending }) => (
            <article key={s.id}>
              <div className="ops-row">
                <button className="ops-link" onClick={() => open(s.id, "overview")}>
                  <span className="ops-stamp">
                    <Building2 size={19} />
                  </span>
                  <span>
                    {s.name}
                    <small className="block">
                      {[s.client, l(s.phase)].filter(Boolean).join(" · ")}
                    </small>
                  </span>
                  <ArrowUpRight size={15} />
                </button>
                <Tag l={l} value={delayed ? "delayed" : s.project_status} />
              </div>
              <div className="my-3 grid grid-cols-2 gap-2">
                <small>{l("progress")}</small>
                <Bar value={progress(d.items.filter((r) => r.site_id === s.id))} />
              </div>
              <div className="flex flex-wrap gap-4 text-xs text-accent">
                {issues > 0 && (
                  <button onClick={() => open(s.id, "blocks")} className="ops-link text-warn">
                    <TriangleAlert size={15} />
                    {issues} {l("unresolved")}
                  </button>
                )}
                {missing && (
                  <button onClick={() => open(s.id, "reports")} className="ops-link">
                    <FileText size={15} />
                    {l("missing")}
                  </button>
                )}
                {pending > 0 && (
                  <button onClick={() => open(s.id, "expenses")} className="ops-link">
                    <Receipt size={15} />
                    {pending} {l("pending")}
                  </button>
                )}
              </div>
            </article>
          ))}
          </div>
        </section>
        <div className="grid content-start gap-4">
          <section className="ops-panel ops-list">
            <h2>{ar ? "الحضور اليوم" : "Attendance today"}</h2>
            {attendance ? (
              <>
                <div className="my-3">
                  <Bar
                    value={
                      attendance.totalWorkers
                        ? Math.round(
                            ((attendance.presentToday + attendance.lateToday) * 100) /
                              attendance.totalWorkers,
                          )
                        : null
                    }
                  />
                </div>
                <p>
                  {attendance.presentToday} {ar ? "في الموعد" : "on time"} · {attendance.lateToday}{" "}
                  {ar ? "متأخر" : "late"} · {attendance.absentToday} {ar ? "غائب" : "absent"}
                </p>
              </>
            ) : (
              "—"
            )}
            {(["missing", "pending"] as const).map((k) => (
              <article key={k} className="ops-row">
                {l(k)}
                <strong>{metrics[k]}</strong>
              </article>
            ))}
          </section>
          <section className="ops-panel ops-list">
            <h2>{ar ? "آخر النشاطات" : "Recent activity"}</h2>
            {!d.activity.length && <small>{l("empty")}</small>}
            {d.activity.map((x, i) => (
              <article key={i}>
                <strong>{x.full_name}</strong> · {l(x.kind.slice(5))}
                <small className="block">
                  {x.detail} · {x.at}
                </small>
              </article>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
function Photo({ id, ar, auto = false }: { id: number; ar: boolean; auto?: boolean }) {
  const [show, set] = useState(auto);
  const q = useQuery({
    queryKey: ["site-photo", id],
    queryFn: () => sitePhoto({ data: id }),
    enabled: show,
    gcTime: 0,
  });
  return !show ? (
    <Button variant="outline" size="sm" onClick={() => set(true)}>
      <Camera size={16} />#{id}
    </Button>
  ) : q.data ? (
    <img className="my-3 max-h-72 rounded-lg" src={q.data} alt={ar ? "إثبات" : "Evidence"} />
  ) : (
    <small>{q.isError ? (ar ? "تعذر تحميل الصورة" : "Photo unavailable") : "…"}</small>
  );
}
function Quantities({
  items,
  l,
  update,
}: {
  items: Item[];
  l: (k: string) => string;
  update?: (r: Item) => void;
}) {
  return (
    <div className="overflow-auto">
      <table>
        <thead>
          <tr>
            {["description", "ordered", "delivered", "installed", "tested", "progress"].map((k) => (
              <th key={k}>{l(k)}</th>
            ))}
            {update && <th />}
          </tr>
        </thead>
        <tbody>
          {items.map((x) => (
            <tr key={x.id}>
              <td>
                {x.description} · {x.unit}
              </td>
              <td>{x.ordered}</td>
              <td>{x.delivered}</td>
              <td>{x.installed}</td>
              <td>{x.tested}</td>
              <td>
                <Bar value={progress([x])} />
              </td>
              {update && (
                <td>
                  <Button size="sm" variant="outline" onClick={() => update(x)}>
                    {l("quantity")}
                  </Button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
const narrative = ["work", "problems", "materials", "tomorrow", "notes"] as const;
function DocumentView({ r, locale, close }: { r: Report; locale: Locale; close: () => void }) {
  const l = label(locale),
    a = r.snapshot,
    s = a.site,
    ar = locale === "ar";
  return (
    <div className="ops print-site ops-panel">
      <div className="ops-row no-print">
        <Button variant="outline" onClick={close}>
          {ar ? "رجوع" : "Back"}
        </Button>
        <Button onClick={() => window.print()}>
          <Printer size={16} />
          {ar ? "طباعة" : "Print"} / PDF
        </Button>
      </div>
      <div>
        <small>
          {l("report")} · {r.day} · V{r.version} · {l(r.status)}
        </small>
        <h1>{s.name}</h1>
        <p>{[s.client, s.address, l(s.phase), a.engineer].filter(Boolean).join(" · ")}</p>
      </div>
      <article>
        <h2>
          {l("team")} · {a.team.filter((p) => p.attended).length}/{a.team.length}
        </h2>
        {a.team.map((p) => (
          <p key={p.user_id}>
            {p.full_name} ·{" "}
            {p.attended ? (ar ? "حاضر" : "Attended") : ar ? "لا يوجد تسجيل" : "No check-in"}
          </p>
        ))}
      </article>
      <article>
        <h2>
          {l("orders")} · {l("completed")}
        </h2>
        {a.completed.join(" · ") || "—"}
      </article>
      {narrative.map((k) => (
        <article key={k}>
          <h2>{l(k)}</h2>
          <p className="whitespace-pre-wrap">{a[k] || "—"}</p>
        </article>
      ))}
      <article>
        <h2>{l("unresolved")}</h2>
        {a.issues.join(" · ") || "—"}
      </article>
      <h2>{l("items")}</h2>
      <Quantities items={a.items} l={l} />
      {r.photo_id && <Photo id={r.photo_id} ar={ar} auto />}
    </div>
  );
}

type Editor = { action: string; row: Record<string, unknown>; event: string; site: number };
type DraftFields = Record<string, string>;

function draftKey(action: string, site: number, rowId: unknown) {
  return `${action}:${site}:${Number(rowId || 0)}`;
}

function Form({
  editor: e,
  draft,
  onDraftChange,
  onDraftClear,
  close,
  d,
  locale,
}: {
  editor: Editor;
  draft?: DraftFields;
  onDraftChange?: (key: string, next: DraftFields) => void;
  onDraftClear?: (key: string) => void;
  close: () => void;
  d: Operations;
  locale: Locale;
}) {
  const l = label(locale),
    ar = locale === "ar",
    r = e.row,
    a = e.action,
    key = draftKey(a, e.site, r.id),
    client = useQueryClient();
  const mutation = useMutation({
    retry: false,
    networkMode: "always",
    mutationFn: async (form: FormData) => {
      if (!navigator.onLine) throw Error("offline");
      const data: Record<string, string> = {
        action: a,
        site: String(e.site),
        owner: d.userId,
        event: e.event,
        id: String(r.id || 0),
        revision: String(r.revision || 0),
        version: String(r.version || 0),
        previous: String(r.status || ""),
      };
      for (const [fieldKey, val] of form.entries())
        if (typeof val === "string") data[fieldKey] = val;
        else if (val.size) data.photo = await compressImage(val);
      return saveOperation({ data });
    },
    onSuccess: () => {
      onDraftClear?.(key);
      void client.invalidateQueries({ queryKey: ["operations", d.userId] });
      toast.success(ar ? "تم الحفظ" : "Saved");
      close();
    },
  });
  const syncDraft = (form: HTMLFormElement) => {
    if (!onDraftChange) return;
    const next: DraftFields = {};
    for (const [fieldKey, val] of new FormData(form).entries()) {
      if (typeof val === "string") next[fieldKey] = val;
    }
    onDraftChange(key, next);
  };
  const fieldVal = (k: string, def = "") =>
    draft && k in draft ? draft[k] : String(r[k] ?? def);
  const input = (k: string, type = "text", required = false, def = "") => (
    <label key={k}>
      {l(k)}
      {required ? " *" : ""}
      {type === "area" ? (
        <textarea
          name={k}
          maxLength={3000}
          required={required}
          defaultValue={fieldVal(k, def)}
        />
      ) : (
        <input
          name={k}
          type={type}
          required={required}
          maxLength={k === "title" ? 200 : 3000}
          defaultValue={fieldVal(k, def)}
          min={type === "number" ? (k === "amount" ? 0.01 : 0) : undefined}
          max={k === "day" ? d.today : undefined}
          step={type === "number" ? (k === "amount" ? ".01" : ".001") : undefined}
          readOnly={k === "day" && !!r.version}
        />
      )}
    </label>
  );
  const select = (k: string, options: string, def?: string) => (
    <label>
      {l(k)}
      <select name={k} defaultValue={fieldVal(k, def ?? options.split(" ")[0])}>
        {options.split(" ").map((v) => (
          <option key={v} value={v}>
            {l(v)}
          </option>
        ))}
      </select>
    </label>
  );
  const priority = select("priority", "normal high urgent low");
  const targetSiteName = d.sites.find((s) => s.id === e.site)?.name;
  return (
    <Sheet
      open
      onOpenChange={(o) => {
        if (!o && !mutation.isPending) close();
      }}
      title={l(a)}
    >
      <form
        key={key}
        className="ops-form mt-4"
        onChange={(ev) => syncDraft(ev.currentTarget)}
        onSubmit={(ev) => {
          ev.preventDefault();
          if (!mutation.isPending) mutation.mutate(new FormData(ev.currentTarget));
        }}
      >
        <div className="flex items-center justify-between rounded-lg border border-line bg-elevated px-3 py-2 text-xs">
          <span className="text-muted">{l("site")}</span>
          <strong className="text-fg">{targetSiteName ?? "—"}</strong>
        </div>
        {a === "project" && (
          <>
            {input("client")}
            {select("phase", "survey first_fix second_fix installation testing handover")}
            {select("project_status", "not_started in_progress at_risk delayed on_hold completed")}
            {priority}
            {input("target_date", "date")}
          </>
        )}
        {a === "item" && (
          <>
            {input("description", "text", true)}
            {input("unit", "text", true)}
          </>
        )}
        {["item", "quantity"].includes(a) && (
          <>
            <small>
              {ar
                ? "أدخل الإجمالي التراكمي. المختبر ≤ المركب ≤ المورّد ≤ المطلوب"
                : "Enter cumulative totals. Tested ≤ installed ≤ delivered ≤ ordered."}
            </small>
            {d.admin && (
              <>
                {input("ordered", "number", true)}
                {input("delivered", "number", true, "0")}
                {input("weight", "number", true, "1")}
              </>
            )}
            {a === "quantity" && (
              <>
                {input("installed", "number", true)}
                {input("tested", "number", true)}
              </>
            )}
          </>
        )}
        {["block", "order"].includes(a) && (
          <>
            {input("title", "text", true)}
            {input("description", "area")}
            {priority}
          </>
        )}
        {a === "order" && (
          <>
            {input("zone")}
            <label>
              {l("assignee_id")}
              <select required name="assignee_id">
                <option value="">—</option>
                {d.team
                  .filter((p) => p.site_id === e.site && p.assigned)
                  .map((p) => (
                    <option key={p.user_id} value={p.user_id}>
                      {p.full_name}
                    </option>
                  ))}
              </select>
            </label>
            {input("due_date", "date")}
          </>
        )}
        {a === "task" && (
          <>
            {select("status", statuses.join(" "))}
            {input("completion_notes", "area")}
          </>
        )}
        {a === "block" && (
          <>
            {select("category", "access materials approval civil technical safety other")}
            {input("responsible", "text", true)}
            {input("expected", "date")}
            {input("affected")}
          </>
        )}
        {a === "resolve" && (
          <>
            {select("status", "resolved escalated", "resolved")}
            {input("resolution", "area", true)}
          </>
        )}
        {a === "expense" && (
          <>
            {input("amount", "number", true)}
            {select("category", "fuel transport materials tools meals lodging other")}
            {input("description", "area", true)}
            {input("day", "date", true, d.today)}
          </>
        )}
        {a === "report" && (
          <>
            {input("day", "date", true, d.today)}
            {narrative.map((k) => input(k, "area"))}
            {select("status", "draft submitted", "draft")}
            {!!r.photo_id && (
              <small>
                {ar ? "سيتم الاحتفاظ بالصورة الحالية" : "Current photo retained unless replaced"}
              </small>
            )}
          </>
        )}
        {a.startsWith("review") && (
          <>
            {select(
              "status",
              a === "reviewExpense" ? "approved rejected" : "approved returned",
              "approved",
            )}
            {input("feedback", "area")}
          </>
        )}
        {["task", "expense", "block", "report"].includes(a) && (
          <label>
            {l(a === "expense" ? "receipt" : "photo")}
            <input type="file" name="photo" accept="image/*" />
          </label>
        )}
        {mutation.isError && (
          <p role="alert" className="text-bad">
            {ar
              ? "لم يتم الحفظ. تحقق من الاتصال والحقول والإصدار الحالي."
              : "Save failed. Check connectivity, required fields and the latest revision."}
          </p>
        )}
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? "…" : l("save")}
        </Button>
      </form>
    </Sheet>
  );
}
export function Workspace({
  locale,
  owner,
  initial = 0,
  selectedSiteId,
  onSelectSite,
  hideTodaySiteSelect = false,
  view = "overview",
  mobile = false,
  today = false,
  jump,
}: {
  initial?: number;
  selectedSiteId?: number | null;
  onSelectSite?: (siteId: number) => void;
  hideTodaySiteSelect?: boolean;
  view?: string;
  mobile?: boolean;
  today?: boolean;
  jump?: (key: string) => void;
} & Props) {
  const q = useOperations(owner),
    d = q.data,
    l = label(locale),
    ar = locale === "ar";
  const [site, choose] = useState(selectedSiteId ?? initial),
    [tab, set] = useState(view),
    [editor, edit] = useState<Editor>(),
    [drafts, setDrafts] = useState<Record<string, DraftFields>>({}),
    [doc, read] = useState<Report>(),
    [board, toggle] = useState(false),
    [history, all] = useState(false);

  // Clear in-memory drafts and open editor whenever the authenticated owner changes.
  useEffect(() => {
    setDrafts({});
    edit(undefined);
    read(undefined);
  }, [owner]);

  // Sync active tab when parent view changes without destructively remounting Workspace.
  useEffect(() => {
    set(view);
    all(false);
  }, [view]);

  // Sync selected site from parent without interrupting an open form draft.
  useEffect(() => {
    if (editor || selectedSiteId == null) return;
    choose(selectedSiteId);
  }, [selectedSiteId, editor]);

  const handleChooseSite = (nextSiteId: number) => {
    choose(nextSiteId);
    onSelectSite?.(nextSiteId);
  };
  if (!d || d.userId !== owner) return <Load q={q} locale={locale} />;
  if (doc) return <DocumentView r={doc} locale={locale} close={() => read(undefined)} />;
  const s = d.sites.find((x) => x.id === site) ?? d.sites[0],
    current = (x: { site_id: number }) => x.site_id === s?.id;
  const orders = d.orders.filter(current),
    items = d.items.filter(current),
    blocks = d.blocks.filter(current),
    team = d.team.filter(current),
    photos = d.photos.filter(current);
  const reports = d.reports.filter((x) => history || !s || current(x)),
    expenses = d.expenses.filter((x) => history || !s || current(x));
  const start = (action: string, row: Record<string, unknown> = {}) => {
    if (s) edit({ action, row, site: s.id, event: crypto.randomUUID() });
  };
  const add = (action: string) => (
    <Button onClick={() => start(action)}>
      <Plus size={16} />
      {l(action)}
    </Button>
  );
  const empty = <p className="py-4 text-muted">{l("empty")}</p>;
  const photo = (id: number | null) => (id ? <Photo id={id} ar={ar} /> : null);
  const order = (x: (typeof orders)[number]) => (
    <article key={x.id}>
      <div className="ops-row">
        <strong>
          #{x.id} · {x.title}
        </strong>
        <Tag l={l} value={x.status} />
      </div>
      <p>{x.description}</p>
      <small>{[x.engineer, x.zone, x.due_date, l(x.priority)].filter(Boolean).join(" · ")}</small>
      <p>{x.completion_notes}</p>
      <div className="ops-row mt-2">
        {photos
          .filter((p) => p.task_id === x.id)
          .map((p) => (
            <Photo key={p.id} id={p.id} ar={ar} />
          ))}
        <Button size="sm" variant="outline" onClick={() => start("task", x)}>
          {l("task")}
        </Button>
      </div>
    </article>
  );
  const dateTasks = d.orders.filter(
    (x) =>
      x.assignee_id === owner &&
      x.status !== "done" &&
      (!x.due_date || x.due_date <= d.today) &&
      (!s || x.site_id === s.id),
  );
  const otherDateTasksCount = s
    ? d.orders.filter(
        (x) =>
          x.assignee_id === owner &&
          x.status !== "done" &&
          (!x.due_date || x.due_date <= d.today) &&
          x.site_id !== s.id,
      ).length
    : 0;
  const total = (status: string) =>
    expenses
      .filter((x) => x.status === status)
      .reduce((v, x) => v + Math.round(x.amount * 100), 0) / 100;
  const historyAvailable = ["reports", "expenses"].includes(tab);
  const reportRow = (x: Report) => (
    <article key={x.id}>
      <div className="ops-row">
        <button className="ops-link" onClick={() => read(x)}>
          <FileText size={16} />
          {x.day} · V{x.version} · {x.snapshot.engineer}
        </button>
        <Tag value={x.status} l={l} />
      </div>
      <p>
        {x.snapshot.site.name} · {x.snapshot.work}
      </p>
      <p className="text-warn">{x.feedback}</p>
      <div className="ops-row mt-2">
        <Button size="sm" variant="outline" onClick={() => read(x)}>
          {ar ? "عرض وطباعة" : "View & print"}
        </Button>
        {current(x) && d.admin && x.status === "submitted" && (
          <Button size="sm" onClick={() => start("reviewReport", x)}>
            {l("reviewReport")}
          </Button>
        )}
        {current(x) &&
          x.user_id === owner &&
          ["draft", "returned"].includes(x.status) &&
          !reports.some(
            (y) =>
              y.user_id === owner &&
              y.site_id === x.site_id &&
              y.day === x.day &&
              y.version > x.version,
          ) && (
            <Button size="sm" onClick={() => start("report", { ...x, ...x.snapshot })}>
              {ar ? "متابعة" : "Continue"}
            </Button>
          )}
      </div>
    </article>
  );
  let content: ReactNode;
  if (today)
    content = (
      <>
        {!hideTodaySiteSelect && s && d.sites.length > 1 && (
          <select
            className="mb-3"
            aria-label={l("site")}
            value={s.id}
            onChange={(ev) => handleChooseSite(Number(ev.target.value))}
          >
            {d.sites.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        )}
        <div className="ops-row">
          {s && (
            <Button variant="outline" onClick={() => start("block")}>
              <TriangleAlert size={16} />
              {l("block")}
            </Button>
          )}
          <button className="ops-link text-accent" onClick={() => jump?.("reports")}>
            <FileText size={16} />
            {l("report")}
          </button>
          <button className="ops-link text-accent" onClick={() => jump?.("expenses")}>
            <Receipt size={16} />
            {l("expense")}
          </button>
        </div>
        <h2>
          {ar ? "مهام اليوم" : "Today’s tasks"}
          {s ? ` · ${s.name}` : ""}
        </h2>
        {dateTasks.length
          ? dateTasks.map((x) => (
              <article key={x.id}>
                <button className="ops-link" onClick={() => jump?.("jobs")}>
                  <CheckCheck size={16} />
                  {x.title}
                </button>{" "}
                · {d.sites.find((p) => p.id === x.site_id)?.name}
              </article>
            ))
          : empty}
        {otherDateTasksCount > 0 ? (
          <p className="pt-2 text-xs text-muted">
            <button className="ops-link text-xs text-accent" onClick={() => jump?.("jobs")}>
              {ar
                ? `+${otherDateTasksCount} مهام في مواقع أخرى`
                : `+${otherDateTasksCount} task(s) at other sites`}
            </button>
          </p>
        ) : null}
      </>
    );
  else if (tab === "reports")
    content = (
      <>
        {s && !history && add("report")}
        {reports.length ? reports.map(reportRow) : empty}
      </>
    );
  else if (tab === "expenses")
    content = (
      <>
        <div className="ops-row">
          {s && !history && add("expense")}
          <strong>
            {l("approved")} {total("approved").toFixed(2)} · {l("submitted")}{" "}
            {total("submitted").toFixed(2)} EGP
          </strong>
        </div>
        {expenses.length
          ? expenses.map((x) => (
              <article key={x.id}>
                <div className="ops-row">
                  <strong>
                    {x.amount.toFixed(2)} EGP · {l(x.category)}
                  </strong>
                  <Tag l={l} value={x.status} />
                </div>
                <small>
                  {x.site_name} · {x.engineer} · {x.day}
                </small>
                <p>{x.description}</p>
                <p className="text-warn">{x.review_note}</p>
                <div className="ops-row mt-2">
                  {photo(x.photo_id)}
                  {current(x) && d.admin && x.status === "submitted" && (
                    <Button size="sm" onClick={() => start("reviewExpense", x)}>
                      {l("reviewExpense")}
                    </Button>
                  )}
                </div>
              </article>
            ))
          : empty}
      </>
    );
  else if (!s) content = empty;
  else if (tab === "overview")
    content = (
      <>
        <div className="ops-row">
          <div>
            <h2>{s.client || s.name}</h2>
            <p>{s.address}</p>
          </div>
          {d.admin && (
            <Button variant="outline" onClick={() => start("project", s)}>
              {l("project")}
            </Button>
          )}
        </div>
        <div className="ops-row my-4">
          <Tag l={l} value={s.project_status} />
          <span>{l(s.phase)}</span>
          <span>
            {l("priority")} · {l(s.priority)}
          </span>
          <span>
            {l("target_date")} · {s.target_date || "—"}
          </span>
        </div>
        <p>
          {l("team")} ·{" "}
          {team
            .filter((p) => p.assigned)
            .map((p) => p.full_name)
            .join(", ") || "—"}
        </p>
        <div className="my-5">
          <small>{l("progress")}</small>
          <Bar value={progress(items)} />
        </div>
        {Object.entries({
          orders: orders.filter((x) => x.status !== "done"),
          blocks: blocks.filter((x) => x.status !== "resolved"),
          reports: reports.filter((x) => x.day === d.today && x.status !== "draft"),
          expenses: expenses.filter((x) => x.status === "submitted"),
        }).map(([k, v]) => (
          <article key={k}>
            <button className="ops-link w-full justify-between" onClick={() => set(k)}>
              {l(k)}
              <span>{v.length} ↗</span>
            </button>
          </article>
        ))}
      </>
    );
  else if (tab === "orders")
    content = (
      <>
        <div className="ops-row">
          {d.admin && add("order")}
          <Button variant="outline" onClick={() => toggle(!board)}>
            {board ? <List size={16} /> : <LayoutGrid size={16} />}
            {board ? (ar ? "قائمة" : "List") : ar ? "لوحة" : "Board"}
          </Button>
        </div>
        {!orders.length ? (
          empty
        ) : board ? (
          <div className="ops-board mt-3">
            {statuses.map((k) => (
              <section key={k}>
                <strong>{l(k)}</strong>
                {orders.filter((x) => x.status === k).map(order)}
              </section>
            ))}
          </div>
        ) : (
          orders.map(order)
        )}
      </>
    );
  else if (tab === "items")
    content = (
      <>
        {d.admin && add("item")}
        {items.length ? (
          <>
            <div className="my-5 grid gap-3">
              {(["delivered", "installed"] as const).map((k) => (
                <div key={k}>
                  {l(k)}
                  <Bar value={progress(items, k)} />
                </div>
              ))}
            </div>
            <Quantities items={items} l={l} update={(x) => start("quantity", x)} />
          </>
        ) : (
          empty
        )}
      </>
    );
  else if (tab === "blocks")
    content = (
      <>
        {add("block")}
        {blocks.length
          ? blocks.map((x) => (
              <article key={x.id}>
                <div className="ops-row">
                  <strong>
                    {x.title} · {l(x.category)}
                  </strong>
                  {x.status === "open" ? (
                    <span className="ops-tag text-warn">{ar ? "مفتوح" : "Open"}</span>
                  ) : (
                    <Tag l={l} value={x.status} />
                  )}
                </div>
                <small>
                  {x.responsible} · {l(x.priority)} · {x.raised_on} → {x.expected || "—"}
                </small>
                {x.status !== "resolved" && (
                  <p className={x.expected && x.expected < d.today ? "text-bad" : ""}>
                    {(Date.parse(d.today) - Date.parse(x.raised_on)) / 86400000}{" "}
                    {ar ? "يوم" : "days open"} {x.expected && x.expected < d.today && l("delayed")}
                  </p>
                )}
                <p>{x.description}</p>
                <p>
                  {l("affected")} · {x.affected || "—"}
                </p>
                <p>{x.resolution}</p>
                <div className="ops-row mt-2">
                  {photo(x.photo_id)}
                  {x.status !== "resolved" && (
                    <Button variant="outline" size="sm" onClick={() => start("resolve", x)}>
                      {l("resolve")}
                    </Button>
                  )}
                </div>
              </article>
            ))
          : empty}
      </>
    );
  else if (tab === "team")
    content = team.length
      ? team.map((p) => (
          <article className="ops-row" key={p.user_id}>
            {p.full_name}
            <small>
              {p.present
                ? l("onsite")
                : p.attended
                  ? ar
                    ? "سجل الحضور"
                    : "Attended"
                  : ar
                    ? "مكلف"
                    : "Assigned"}
            </small>
          </article>
        ))
      : empty;
  else
    content = (
      <>
        {photos.map((x) => (
          <article key={x.id}>
            {l(x.purpose)} {x.task_id && "#" + x.task_id} · {x.day} {photo(x.id)}
          </article>
        ))}
        {reports.map(reportRow)}
        {!photos.length && !reports.length && empty}
      </>
    );
  return (
    <div className="ops my-3">
      {!today && (
        <>
          <div className="ops-row">
            <h1>{mobile ? l(tab) : ar ? "مساحة الموقع" : "Site workspace"}</h1>
            {historyAvailable && (
              <Button variant="outline" onClick={() => all(!history)}>
                {history ? l("site") : ar ? "كل المواقع" : "All sites"}
              </Button>
            )}
          </div>
          {!history && s && (
            <select
              aria-label={l("site")}
              value={s.id}
              onChange={(ev) => handleChooseSite(Number(ev.target.value))}
            >
              {d.sites.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          )}
          {(!mobile || view === "orders") && (
            <div className="ops-tabs">
              {sections
                .filter((k) => !mobile || !["reports", "expenses"].includes(k))
                .map((k) => (
                  <button
                    key={k}
                    aria-pressed={tab === k}
                    onClick={() => {
                      set(k);
                      all(false);
                    }}
                  >
                    {l(k)}
                  </button>
                ))}
            </div>
          )}
        </>
      )}
      {(q.isError || q.isPaused) && <Load q={q} locale={locale} />}
      {!s && <small>{ar ? "لا توجد مواقع نشطة متاحة" : "No active sites available"}</small>}
      <section className="ops-list ops-panel">{content}</section>
      {editor && (
        <Form
          editor={editor}
          draft={drafts[draftKey(editor.action, editor.site, editor.row.id)]}
          onDraftChange={(k, next) => setDrafts((prev) => ({ ...prev, [k]: next }))}
          onDraftClear={(k) =>
            setDrafts((prev) => {
              const copy = { ...prev };
              delete copy[k];
              return copy;
            })
          }
          d={d}
          close={() => edit(undefined)}
          locale={locale}
        />
      )}
    </div>
  );
}
