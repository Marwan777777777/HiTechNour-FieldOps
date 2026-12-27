import { useState } from "react";
import { ArrowUpRight, CalendarDays, ChevronRight, Search } from "lucide-react";
import type { Locale } from "@/lib/i18n";
import type { Operations } from "@/lib/server/operations";
import { Elevation } from "./site-elevation";
import "./field-overview.css";

type Counts = { totalWorkers: number; presentToday: number; lateToday: number };
type Props = {
  data: Operations;
  locale: Locale;
  attendance?: Counts;
  open: (site: number, view: string) => void;
  manage: () => void;
  projects: () => void;
  onSchedule?: () => void;
  label: (key: string) => string;
  viewOnly?: boolean;
};

function AttendanceBand({ counts, ar }: { counts: Counts; ar: boolean }) {
  const { totalWorkers: total, presentToday: onTime, lateToday: late } = counts;
  const checked = onTime + late;
  const values = [onTime, late, Math.max(0, total - checked)];
  const descriptions = ar ? ["في الموعد", "متأخر", "لم يسجلوا الحضور"] : ["on time", "late", "no check-in"];
  const format = new Intl.NumberFormat(ar ? "ar-EG" : "en");
  return (
    <section className="fo-attendance">
      <div>
        <strong>{format.format(checked)} {ar ? "من" : "of"} {format.format(total)}</strong>
        {ar ? "سجلوا الحضور اليوم" : "Checked in today"}
      </div>
      <div>
        <div className="fo-band" aria-hidden="true">
          {values.map((n, i) => (
            <span key={i} style={{ flex: n }}>
              {total && n / total >= 0.09 ? format.format(Math.round(100 * n / total)) + "%" : null}
            </span>
          ))}
        </div>
        <div className="fo-legend">
          {values.map((n, i) => <span key={i}>{format.format(n)} {descriptions[i]}</span>)}
        </div>
      </div>
    </section>
  );
}

export function FieldOverview({ data, locale, attendance, open, manage, projects, onSchedule, label, viewOnly }: Props) {
  const ar = locale === "ar";
  const [query, setQuery] = useState("");
  const [missingOnly, setMissingOnly] = useState<boolean | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const assigned = new Set(data.team.map(person => person.site_id));
  const reports = new Set(data.reports
    .filter(r => r.day === data.today && (r.status === "approved" || r.status === "submitted"))
    .map(r => r.site_id));
  const missing = data.sites.filter(site => assigned.has(site.id) && !reports.has(site.id));
  const pending = missingOnly ?? (missing.length > 0 && !query.trim());
  const term = query.trim().toLowerCase();
  const visible = (pending ? missing : data.sites).filter(site =>
    [site.name, site.client, site.address].join(" ").toLowerCase().includes(term)
  );
  const current = visible.find(site => site.id === selected) ?? visible[0];
  const submitted = current && reports.has(current.id);
  const scheduleDate = new Intl.DateTimeFormat(ar ? "ar-EG" : "en-GB", {
    dateStyle: "medium", timeZone: "UTC",
  }).format(new Date(data.today + "T00:00:00Z"));
  const search = ar ? "ابحث عن موقع أو عميل" : "Search site or client";

  return (
    <div className="fo-overview">
      <header>
        <h1>{ar ? "نظرة عامة على الميدان" : "Field overview"}</h1>
        <time dateTime={data.today}><CalendarDays size={18} />{scheduleDate}</time>
        {onSchedule && <button className="fo-action" onClick={onSchedule}>{ar ? "فتح الجدول" : "Open schedule"}</button>}
      </header>
      {attendance && <AttendanceBand counts={attendance} ar={ar} />}
      <div className="fo-layout">
        <section>
          <div className="fo-title">
            <h2>{ar ? "المواقع" : "Sites"}</h2>
            <button onClick={projects}>{ar ? "المشروعات" : "Projects"} <ArrowUpRight size={16} /></button>
            <button onClick={manage}>{viewOnly ? (ar ? "عرض المواقع" : "View sites") : (ar ? "إدارة المواقع" : "Manage sites")}</button>
          </div>
          <div className="fo-tools">
            <button aria-pressed={pending} onClick={() => setMissingOnly(true)}>
              {ar ? "بدون تقرير" : "No report yet"} <b>{missing.length}</b>
            </button>
            <button aria-pressed={!pending} onClick={() => setMissingOnly(false)}>
              {ar ? "كل المواقع" : "All sites"} <b>{data.sites.length}</b>
            </button>
            <label><Search size={17} /><input type="search" aria-label={search} placeholder={search}
              value={query} onChange={e => setQuery(e.target.value)} /></label>
          </div>
          <div className="fo-columns" aria-hidden="true"><span>{label("site")}</span><span>{label("phase")}</span><span>{ar ? "التقرير" : "Report"}</span></div>
          <div className="fo-list">
            {visible.map(site => (
              <button key={site.id} className="fo-columns" aria-pressed={current?.id === site.id}
                onClick={() => setSelected(site.id)}>
                <strong><Elevation name={site.name} icon />{site.name}</strong>
                <span>{label(site.phase)}</span>
                <span className={reports.has(site.id) ? "fo-received" : assigned.has(site.id) ? "fo-waiting" : ""}>
                  {reports.has(site.id) ? (ar ? "تم التقديم" : "Submitted") : assigned.has(site.id) ? (ar ? "لم يُقدّم" : "Not submitted") : (ar ? "بدون فريق" : "Unassigned")}
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
            {!visible.length && <p role="status">{term ? (ar ? "لا توجد نتائج مطابقة" : "No matching sites") :
              pending ? (ar ? "لا توجد تقارير ناقصة" : "No reports outstanding") : label("empty")}</p>}
          </div>
        </section>
        {current && <section className="fo-detail" aria-live="polite">
          <Elevation key={current.id} name={current.name} />
          <h2>{current.name}</h2>
          <p>{[label(current.phase), current.client].filter(Boolean).join(" · ")}</p>
          <h3>{label("report")}</h3>
          <p>{submitted ? (ar ? "تم تقديم تقرير اليوم" : "Report submitted today.") :
            assigned.has(current.id) ? (ar ? "لم يُقدّم تقرير اليوم" : "No submission recorded today.") :
            (ar ? "لا يوجد فريق معين اليوم" : "No team assigned today.")}</p>
          <button className="fo-action" onClick={() => open(current.id, "reports")}>{ar ? "فتح التقارير ←" : "Open reports →"}</button>
          <button onClick={() => open(current.id, "overview")}>{ar ? "مساحة عمل الموقع" : "Site workspace"} <ArrowUpRight size={17}/></button>
          <button onClick={() => open(current.id, "team")}>{ar ? "عرض الفريق" : "View team"} <ArrowUpRight size={17}/></button>
        </section>}
      </div>
    </div>
  );
}
