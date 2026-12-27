import { WorkOrders } from "./worker/task-space";
import { FieldOverview } from "./field-overview";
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
import { type Locale, t } from "@/lib/i18n";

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
export function Dashboard(props: Parameters<typeof ProjectPortfolio>[0]) {
  const [portfolio, setPortfolio] = useState(false);
  if (portfolio) {
    return <>
      <button className="field-back" onClick={() => setPortfolio(false)}>
        {props.locale === "ar" ? "العودة إلى نظرة عامة" : "Back to field overview"}
      </button>
      <ProjectPortfolio {...props} />
    </>;
  }
  return <LiveOverview {...props} projects={() => setPortfolio(true)} />;
}

function LiveOverview(props: Parameters<typeof ProjectPortfolio>[0] & { projects: () => void }) {
  const q = useOperations(props.owner);
  if (!q.data || q.data.userId !== props.owner) return <Load q={q} locale={props.locale} />;
  return <>
    {q.isError || q.isPaused ? <Load q={q} locale={props.locale} /> : null}
    <FieldOverview {...props} data={q.data} label={label(props.locale)} />
  </>;
}

function ProjectPortfolio({
  owner,
  locale,
  open,
  attendance,
  manage,
  viewOnly = false,
}: {
  owner: string;
  locale: Locale;
  open: (site: number, view: string) => void;
  manage: () => void;
  onSchedule?: () => void;
  viewOnly?: boolean;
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
          {viewOnly ? (ar ? "عرض المواقع" : "View sites") : ar ? "إدارة المواقع" : "Manage sites"}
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

function hasMeaningfulDraft(draft: DraftFields | undefined, action: string): boolean {
  if (!draft) return false;
  const textKeys =
    action === "report"
      ? ["work", "issues", "materials", "manpower", "next_day"]
      : action === "expense"
        ? ["amount", "description"]
        : action === "block"
          ? ["title", "description", "responsible", "affected"]
          : Object.keys(draft);
  return textKeys.some((k) => (draft[k] ?? "").trim().length > 0);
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
          inputMode={k === "amount" ? "decimal" : undefined}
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
            {typeof r.feedback === "string" && r.feedback && (
              <p dir="auto" className="text-warn">{r.feedback}</p>
            )}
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
          {mutation.isPending ? "…" : a === "expense" && !d.admin ? (ar ? "إرسال المصروف" : "Submit expense") : l("save")}
        </Button>
      </form>
    </Sheet>
  );
}
export type TodayAssignmentSummary = {
  id: number;
  site_id: number;
  site_name: string;
  task?: string | null;
  notes?: string | null;
};

export function Workspace({
  locale,
  owner,
  initial = 0,
  selectedSiteId,
  onSelectSite,
  hideTodaySiteSelect = false,
  todayAssignments = [],
  workSiteName = null,
  view = "overview",
  mobile = false,
  today = false,
  jump,
}: {
  initial?: number;
  selectedSiteId?: number | null;
  onSelectSite?: (siteId: number) => void;
  hideTodaySiteSelect?: boolean;
  todayAssignments?: TodayAssignmentSummary[];
  workSiteName?: string | null;
  view?: string;
  mobile?: boolean;
  today?: boolean;
  jump?: (key: string) => void;
} & Props) {
  const q = useOperations(owner),
    d = q.data,
    l = label(locale),
    ar = locale === "ar";
  const workerTasks = mobile && !today && (view === "orders" || view === "overview");
  const [site, choose] = useState(selectedSiteId ?? initial),
    [tab, set] = useState(view),
    [editor, edit] = useState<Editor>(),
    [drafts, setDrafts] = useState<Record<string, DraftFields>>({}),
    [doc, read] = useState<Report>(),
    [board, toggle] = useState(false),
    [history, all] = useState(false),
    [filter, setFilter] = useState("");

  // Clear in-memory drafts and open editor whenever the authenticated owner changes.
  useEffect(() => {
    setDrafts({});
    edit(undefined);
    read(undefined);
  }, [owner]);

  // Sync active tab when parent view changes without destructively remounting Workspace.
  useEffect(() => {
    set(view);
    read(undefined);
    all(false);
    setFilter("");
  }, [view]);

  // Sync selected site from parent without interrupting an open form draft.
  useEffect(() => {
    if (editor || selectedSiteId == null) return;
    choose(selectedSiteId);
  }, [selectedSiteId, editor]);

  const handleChooseSite = (nextSiteId: number) => {
    setFilter("");
    choose(nextSiteId);
    onSelectSite?.(nextSiteId);
  };
  if (!d || d.userId !== owner) {
    if (today && mobile) {
      return (
        <section className="wk-card mt-3 p-3.5 text-xs text-muted" role="status">
          {q.isPaused
            ? ar
              ? "أعد الاتصال لعرض عمل اليوم"
              : "Reconnect to load today's work"
            : q.isError
              ? (
                  <button
                    type="button"
                    onClick={() => q.refetch()}
                    className="font-semibold text-accent underline underline-offset-4"
                  >
                    {ar ? "تعذر تحميل المهام · أعد المحاولة" : "Unable to load work · Retry"}
                  </button>
                )
              : ar
                ? "جارٍ تحميل عمل اليوم…"
                : "Loading today's work…"}
        </section>
      );
    }
    return <Load q={q} locale={locale} />;
  }
  if (doc) return <DocumentView r={doc} locale={locale} close={() => read(undefined)} />;
  const s = d.sites.find((x) => x.id === site) ?? d.sites[0],
    selectedPermittedSite =
      selectedSiteId != null ? (d.sites.find((x) => x.id === selectedSiteId) ?? null) : (s ?? null),
    current = (x: { site_id: number }) => x.site_id === s?.id;
  const orders = d.orders.filter(current),
    items = d.items.filter(current),
    blocks = d.blocks.filter(current),
    team = d.team.filter(current),
    photos = d.photos.filter(current);
  const reports = d.reports.filter((x) => history || !s || current(x)),
    expenses = d.expenses.filter((x) => history || !s || current(x));
  const desk = Boolean(d.seeAll ?? d.admin);
  const viewOnly = desk && !d.admin;
  const start = (action: string, row: Record<string, unknown> = {}, explicitSiteId?: number) => {
    if (viewOnly) return;
    const targetSiteId = explicitSiteId ?? s?.id;
    if (targetSiteId) edit({ action, row, site: targetSiteId, event: crypto.randomUUID() });
  };
  const add = (action: string) =>
    viewOnly ? null : (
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
        {viewOnly ? null : (
        <Button size="sm" variant="outline" onClick={() => start("task", x)}>
          {l("task")}
        </Button>
        )}
      </div>
    </article>
  );
  const todayTargetSite = today && mobile ? selectedPermittedSite : s;
  const dateTasks = d.orders.filter(
    (x) =>
      x.assignee_id === owner &&
      x.status !== "done" &&
      (!x.due_date || x.due_date <= d.today) &&
      (todayTargetSite ? x.site_id === todayTargetSite.id : selectedSiteId == null),
  );
  const otherDateTasksCount = todayTargetSite
    ? d.orders.filter(
        (x) =>
          x.assignee_id === owner &&
          x.status !== "done" &&
          (!x.due_date || x.due_date <= d.today) &&
          x.site_id !== todayTargetSite.id,
      ).length
    : d.orders.filter(
        (x) =>
          x.assignee_id === owner &&
          x.status !== "done" &&
          (!x.due_date || x.due_date <= d.today),
      ).length;
  const total = (status: string) =>
    expenses
      .filter((x) => x.status === status)
      .reduce((v, x) => v + Math.round(x.amount * 100), 0) / 100;
  const historyAvailable = ["reports", "expenses"].includes(tab);
  const workerRecords = mobile && !today && historyAvailable && !desk;
  const latestToday = (siteId: number) =>
    d.reports
      .filter((x) => x.site_id === siteId && x.user_id === owner && x.day === d.today)
      .sort((a, b) => b.version - a.version)[0];
  const daily = s && !history ? latestToday(s.id) : undefined;
  const resume = (report: Report) => start("report", { ...report, ...report.snapshot }, report.site_id);
  const records = tab === "reports" ? reports : expenses;
  const statusesInScope = [...new Set(records.map((row) => row.status))];
  const activeFilter = workerRecords && statusesInScope.includes(filter) ? filter : "";
  const matches = (row: { status: string }) => !activeFilter || row.status === activeFilter;
  const reportRow = (x: Report) => (
    <article key={x.id}>
      <div className="ops-row">
        <button className="ops-link" onClick={() => read(x)}>
          <FileText size={16} />
          <bdi>{x.day} · V{x.version}</bdi>{!workerRecords && <> · {x.snapshot.engineer}</>}
        </button>
        <Tag value={x.status} l={l} />
      </div>
      <p>
        {(!workerRecords || history || !s) && <><bdi>{x.snapshot.site.name}</bdi> · </>}
        <bdi>{x.snapshot.work}</bdi>
      </p>
      {x.feedback && <p className="text-warn" dir="auto">{x.feedback}</p>}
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
            <Button size="sm" onClick={() => resume(x)}>
              {ar ? "متابعة" : "Continue"}
            </Button>
          )}
      </div>
    </article>
  );
  let content: ReactNode;
  if (today && mobile) {
    const permittedSite = selectedPermittedSite;
    const displaySiteName = hideTodaySiteSelect ? null : workSiteName ?? permittedSite?.name ?? null;
    const latestReportToday = permittedSite ? latestToday(permittedSite.id) : undefined;
    const editableReportToday =
      latestReportToday && ["draft", "returned"].includes(latestReportToday.status)
        ? latestReportToday
        : null;
    const submittedReportToday =
      latestReportToday && ["submitted", "approved"].includes(latestReportToday.status)
        ? latestReportToday
        : null;

    const reportDraftKey = permittedSite
      ? draftKey("report", permittedSite.id, editableReportToday?.id ?? 0)
      : "";
    const expenseDraftKey = permittedSite ? draftKey("expense", permittedSite.id, 0) : "";
    const blockDraftKey = permittedSite ? draftKey("block", permittedSite.id, 0) : "";

    const hasReportLocalDraft = Boolean(
      permittedSite && hasMeaningfulDraft(drafts[reportDraftKey], "report"),
    );
    const hasExpenseLocalDraft = Boolean(
      permittedSite && hasMeaningfulDraft(drafts[expenseDraftKey], "expense"),
    );
    const hasBlockLocalDraft = Boolean(
      permittedSite && hasMeaningfulDraft(drafts[blockDraftKey], "block"),
    );

    const reportBadge =
      editableReportToday?.status === "returned"
        ? t(locale, "quickActionReturnedBadge")
        : editableReportToday || hasReportLocalDraft
          ? t(locale, "quickActionDraftBadge")
          : submittedReportToday
            ? t(locale, "quickActionSubmittedBadge")
            : null;

    const openDailyReport = () => {
      if (!permittedSite) return;
      if (editableReportToday) {
        start("report", { ...editableReportToday, ...editableReportToday.snapshot }, permittedSite.id);
        return;
      }
      if (submittedReportToday && !hasReportLocalDraft) {
        jump?.("reports");
        return;
      }
      start("report", {}, permittedSite.id);
    };

    // Keep instructions even when the same task title appears in the actionable list.
    const visibleAssignments = todayAssignments.map((a) =>
      a.task && dateTasks.some((x) => x.site_id === a.site_id && x.title.trim() === a.task?.trim())
        ? { ...a, task: null } : a
    ).filter((a) => Boolean(a.task || a.notes));

    return (
      <div className="mt-3 min-w-0">
        {(q.isError || q.isPaused) && (
          <div className="mb-2">
            <Load q={q} locale={locale} />
          </div>
        )}
        <section
          aria-label={t(locale, "todaysWorkTitle")}
          className="wk-card min-w-0 overflow-hidden p-3.5 shadow-sm sm:p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="font-display text-base font-bold text-fg">
                {t(locale, "todaysWorkTitle")}
              </h2>
              {displaySiteName ? (
                <span className="max-w-[9.5rem] truncate rounded-md border border-line bg-elevated px-2 py-0.5 text-[11px] font-medium text-muted">
                  {displaySiteName}
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => jump?.("jobs")}
              className="inline-flex min-h-9 shrink-0 items-center gap-1 text-xs font-semibold text-accent underline-offset-4 hover:underline"
            >
              <span>{t(locale, "allTasksLink")}</span>
              <ArrowUpRight className="size-3.5 shrink-0" aria-hidden />
            </button>
          </div>

          {/* Selected-site assignments & due work orders */}
          <div className="mt-2.5 grid gap-1.5">
            {visibleAssignments.map((a) => (
              <div
                key={`assign-${a.id}`}
                className="border-s-2 border-accent ps-3 py-1 text-sm"
              >
                <p className="text-xs font-medium text-muted">{t(locale, "instructions")}</p>
                {a.task ? <p className="font-semibold text-fg">{a.task}</p> : null}
                {a.notes ? <p className="mt-0.5 text-sm leading-relaxed text-fg">{a.notes}</p> : null}
              </div>
            ))}

            {dateTasks.map((x) => (
              <button
                key={x.id}
                type="button"
                onClick={() => start("task", x, x.site_id)}
                className="flex min-h-14 w-full items-center justify-between gap-2 border-t border-line py-2.5 text-start text-sm hover:bg-elevated"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <CheckCheck className="size-4 shrink-0 text-accent" aria-hidden />
                  <span className="min-w-0">
                    <span className="block break-words font-semibold text-fg">{x.title}</span>
                    {x.zone || x.due_date ? (
                      <span className="block text-xs text-muted">
                        {x.zone && <><bdi>{x.zone}</bdi> · </>}
                        {x.due_date && x.due_date < d.today ? (
                          <span className="font-medium text-warn">{ar ? "متأخر" : "Overdue"} · <bdi>{x.due_date}</bdi></span>
                        ) : x.due_date ? (ar ? "مستحق اليوم" : "Due today") : null}
                      </span>
                    ) : null}
                  </span>
                </span>
                <span className="shrink-0 whitespace-nowrap">
                  <Tag l={l} value={x.status} />
                </span>
              </button>
            ))}

            {visibleAssignments.length === 0 && dateTasks.length === 0 ? (
              <p className="py-1 text-xs text-muted">{t(locale, "noTasksForSiteToday")}</p>
            ) : null}

            {otherDateTasksCount > 0 ? (
              <button
                type="button"
                onClick={() => jump?.("jobs")}
                className="inline-flex min-h-8 items-center gap-1 self-start text-[11px] font-semibold text-accent underline-offset-4 hover:underline"
              >
                {ar
                  ? `+${otherDateTasksCount} مهام في مواقع أخرى`
                  : `+${otherDateTasksCount} task(s) at other sites`}
              </button>
            ) : null}
          </div>

          {/* Compact permission-aware operational quick actions */}
          <div className="mt-3 border-t border-line/70 pt-3">
            {permittedSite ? (
              <div
                className="grid grid-cols-3 gap-2"
                role="group"
                aria-label={t(locale, "quickActionsLabel")}
              >
                <button
                  type="button"
                  onClick={openDailyReport}
                  className="relative flex min-h-[60px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl bg-elevated px-1.5 py-2 text-center transition-colors hover:text-accent active:scale-[0.99]"
                >
                  {reportBadge ? (
                    <span className="absolute top-1 end-1 rounded bg-[var(--wk-action-soft)] px-1 py-0.2 text-[9px] font-bold text-accent">
                      {reportBadge}
                    </span>
                  ) : null}
                  <FileText className="size-4 shrink-0 text-accent" aria-hidden />
                  <span className="w-full text-xs font-semibold text-fg">
                    {t(locale, "quickActionDailyReport")}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => start("expense", {}, permittedSite.id)}
                  className="relative flex min-h-[60px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl bg-elevated px-1.5 py-2 text-center transition-colors hover:text-accent active:scale-[0.99]"
                >
                  {hasExpenseLocalDraft ? (
                    <span className="absolute top-1 end-1 rounded bg-[var(--wk-action-soft)] px-1 py-0.2 text-[9px] font-bold text-accent">
                      {t(locale, "quickActionDraftBadge")}
                    </span>
                  ) : null}
                  <Receipt className="size-4 shrink-0 text-accent" aria-hidden />
                  <span className="w-full text-xs font-semibold text-fg">
                    {t(locale, "quickActionExpense")}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => start("block", {}, permittedSite.id)}
                  className="relative flex min-h-[60px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl bg-elevated px-1.5 py-2 text-center transition-colors hover:text-warn active:scale-[0.99]"
                >
                  {hasBlockLocalDraft ? (
                    <span className="absolute top-1 end-1 rounded bg-[var(--wk-warn-soft)] px-1 py-0.2 text-[9px] font-bold text-warn">
                      {t(locale, "quickActionDraftBadge")}
                    </span>
                  ) : null}
                  <TriangleAlert className="size-4 shrink-0 text-warn" aria-hidden />
                  <span className="w-full text-xs font-semibold text-fg">
                    {t(locale, "quickActionBlocker")}
                  </span>
                </button>
              </div>
            ) : (
              <div className="rounded-xl border border-line bg-elevated/60 px-3 py-2.5 text-xs text-muted">
                <p className="leading-relaxed">{t(locale, "quickActionsNotPermitted")}</p>
                {d.sites[0] ? (
                  <button
                    type="button"
                    onClick={() => handleChooseSite(d.sites[0].id)}
                    className="mt-1.5 inline-flex min-h-8 items-center gap-1 font-semibold text-accent underline underline-offset-4"
                  >
                    {t(locale, "switchToAssignedSite")} {d.sites[0].name}
                  </button>
                ) : null}
              </div>
            )}
          </div>
        </section>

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
          {s && !viewOnly && (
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
        {!workerRecords && s && !history && add("report")}
        {reports.length ? reports.filter(matches).map(reportRow) : empty}
      </>
    );
  else if (tab === "expenses")
    content = (
      <>
        {!workerRecords && <div className="ops-row">
          {s && !history && add("expense")}
          <strong>
            {l("approved")} {total("approved").toFixed(2)} · {l("submitted")}{" "}
            {total("submitted").toFixed(2)} EGP
          </strong>
        </div>}
        {expenses.length
          ? expenses.filter(matches).map((x) => (
              <article key={x.id}>
                <div className="ops-row">
                  <strong>
                    <bdi>{x.amount.toFixed(2)} EGP</bdi>{!workerRecords && <> · {l(x.category)}</>}
                  </strong>
                  <span className="shrink-0 whitespace-nowrap">
                  <Tag l={l} value={x.status} />
                </span>
                </div>
                <small>
                  {workerRecords && <>{l(x.category)} · </>}
                  {(!workerRecords || history || !s) && <><bdi>{x.site_name}</bdi> · </>}
                  {!workerRecords && <>{x.engineer} · </>}<bdi>{x.day}</bdi>
                </small>
                <p dir="auto">{x.description}</p>
                {x.review_note && <p className="text-warn" dir="auto">{x.review_note}</p>}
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
            <button className="ops-link w-full justify-between" onClick={() => mobile && (k === "reports" || k === "expenses" || k === "orders") ? jump?.(k === "orders" ? "jobs" : k) : set(k)}>
              {l(k)}
              <span>{v.length} ↗</span>
            </button>
          </article>
        ))}
      </>
    );
  else if (tab === "orders" && workerTasks && !desk)
    content = (
      <WorkOrders key={s.id} locale={locale} orders={orders} today={d.today} label={l}
        edit={(x) => start("task", x)} evidence={(x) => photos.filter((p) => p.task_id === x.id)
          .map((p) => <Photo key={p.id} id={p.id} ar={ar} />)} />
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
            <Quantities items={items} l={l} update={viewOnly ? undefined : (x) => start("quantity", x)} />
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
                    <span className="shrink-0 whitespace-nowrap">
                  <Tag l={l} value={x.status} />
                </span>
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
                  {x.status !== "resolved" && !viewOnly && (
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
    <div className={workerTasks ? "ops wk-task-space my-3" : "ops my-3"}>
      {workerTasks && s && (
        <>
          <label className="wk-site-choice">
            <Building2 size={19} aria-hidden />
            <span className="sr-only">{l("site")}</span>
            <select value={s.id} onChange={(e) => handleChooseSite(Number(e.target.value))}>
              {d.sites.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
          {view === "overview" && (
            <div className="wk-tools" role="group" aria-label={t(locale,"workspace")}>
              {["overview","items","blocks","team","photos"].map((k) => (
                <button key={k} aria-pressed={tab === k} onClick={() => set(k)}>
                  {l(k)}{k === "blocks" ? " · " + blocks.filter((x) => x.status !== "resolved").length : ""}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {workerRecords && (
        <div className="wk-jobs">
          <h1>{l(tab)}</h1>
          {s && (
            <>
              <div className="wk-pages !grid-cols-2 mb-3" role="group" aria-label={l("site")}>
                <button aria-pressed={!history} onClick={() => { all(false); setFilter(""); }}>{l("site")}</button>
                <button aria-pressed={history} onClick={() => { all(true); setFilter(""); }}>{ar ? "كل المواقع" : "All sites"}</button>
              </div>
              {!history && (
                <label className="wk-site-choice">
                  <Building2 size={19} aria-hidden />
                  <span className="sr-only">{l("site")}</span>
                  <select value={s.id} onChange={(event) => handleChooseSite(Number(event.target.value))}>
                    {d.sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
                  </select>
                </label>
              )}
            </>
          )}
          {s && !history && (
            <div className="my-4 [&>button]:w-full">
              {tab === "expenses" ? add("expense") : !daily ? add("report") :
                ["draft", "returned"].includes(daily.status) ? (
                  <Button onClick={() => resume(daily)}>
                    <FileText size={18} />{ar ? "متابعة تقرير اليوم" : "Continue today’s report"}
                  </Button>
                ) : (
                  <Button onClick={() => read(daily)}>
                    <FileText size={18} />{ar ? "عرض تقرير اليوم" : "View today’s report"}
                  </Button>
                )}
            </div>
          )}
          {tab === "expenses" && (
            <div className="grid grid-cols-2 gap-3 border-b border-line py-4">
              {["approved", "submitted"].map((status) => (
                <div key={status}>
                  <small>{l(status)} · EGP</small>
                  <div className="text-xl font-bold tabular-nums"><bdi>{total(status).toFixed(2)}</bdi></div>
                </div>
              ))}
            </div>
          )}
          {statusesInScope.length > 1 && (
            <div className="wk-filters" role="group" aria-label={l("status")}>
              {["", ...statusesInScope].map((status) => (
                <button key={status} aria-pressed={activeFilter === status} onClick={() => setFilter(status)}>
                  {status ? l(status) : ar ? "الكل" : "All"} {status ? records.filter((row) => row.status === status).length : records.length}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {!today && !workerTasks && !workerRecords && (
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
      <section className={workerTasks && tab === "orders" && !desk ? "min-w-0" : workerRecords ? "ops-list ops-panel wk-jobs mt-3 !p-4" : "ops-list ops-panel"}>{content}</section>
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
