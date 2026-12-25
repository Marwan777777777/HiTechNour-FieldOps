import { useState } from "react";
import { ChevronDown, Clock, Megaphone, Users } from "lucide-react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatHoursAndMinutes } from "@/lib/duration";
import { type Locale, t } from "@/lib/i18n";
import { answerSurvey, loadAnnouncements, loadSurveys } from "@/lib/server/comms";
import { loadTeamPunches, type HomeData } from "@/lib/server/field";
import type { ResolvedWorkerSiteContext } from "@/lib/worker-site-selection";
import { PushNudge } from "../alerts-bell";

/**
 * Progressive-disclosure secondary sections rendered below Today's work.
 *
 * - Keeps Today compact at 390x844 (avoids empty 00h 00m cards and duplicate
 *   punch lists above Today's work).
 * - Never duplicates the live elapsed shift timer (owned by ActiveShiftTimer
 *   inside AttendanceCard) or assignments shown in Today's work.
 */
export function TodaySecondarySections({
  home,
  locale,
  siteCtx,
  onSelectManualSite,
}: {
  home: HomeData;
  locale: Locale;
  siteCtx: ResolvedWorkerSiteContext;
  onSelectManualSite: (siteId: number) => void;
}) {
  const announcements = useQuery({
    queryKey: ["htn-announcements-me"],
    queryFn: () => loadAnnouncements(),
  });
  const surveys = useQuery({
    queryKey: ["htn-surveys"],
    queryFn: () => loadSurveys(),
  });
  const teamLog = useQuery({
    queryKey: ["htn-team-punches"],
    queryFn: () => loadTeamPunches(),
    refetchInterval: 30_000,
  });

  const [surveyDraft, setSurveyDraft] = useState<Record<number, string>>({});
  const sendSurvey = useMutation({
    mutationFn: (id: number) =>
      answerSurvey({ data: { surveyId: id, answer: surveyDraft[id] ?? "" } }),
    onSuccess: () => {
      toast.success(t(locale, "saved"));
      void surveys.refetch();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const latestAnnouncement = announcements.data?.rows[0] ?? null;
  const openSurveys = (surveys.data?.rows ?? []).filter((s) => !s.answered);
  const hasComms = Boolean(latestAnnouncement || openSurveys.length > 0);
  const commsCount = (latestAnnouncement ? 1 : 0) + openSurveys.length;

  const todayPunches = home.timeline.slice(0, 6);
  const hasRecordedAttendance = todayPunches.length > 0 || (home.todayHours ?? 0) > 0;
  const teamRows = teamLog.data?.rows ?? [];
  const otherAssignments = siteCtx.otherAssignments;

  return (
    <div className="mt-3 grid min-w-0 gap-2.5 pb-2">
      {/* Other assigned sites today */}
      {otherAssignments.length > 0 ? (
        <section className="wk-card p-3">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
            {t(locale, "otherAssignedSites")}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {otherAssignments.map((a) => {
              const canSwitch = !home.isCheckedIn && home.sites.some((s) => s.id === a.site_id);
              return canSwitch ? (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => onSelectManualSite(a.site_id)}
                  className="min-h-9 rounded-lg border border-line bg-elevated px-2.5 py-1.5 text-start text-xs text-fg transition-colors hover:border-accent"
                >
                  <span className="font-semibold">{a.site_name}</span>
                  {a.task ? <span className="ms-1 text-muted">· {a.task}</span> : null}
                </button>
              ) : (
                <span
                  key={a.id}
                  className="rounded-lg border border-line bg-elevated/60 px-2.5 py-1.5 text-xs text-muted"
                >
                  <strong className="text-fg">{a.site_name}</strong>
                  {a.task ? ` · ${a.task}` : ""}
                </span>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Recorded attendance today — open when punches exist, compact disclosure when empty */}
      {hasRecordedAttendance ? (
        <section className="wk-card p-3.5" aria-label={t(locale, "recordedIntervalsToday")}>
          <div className="flex items-center justify-between gap-2 border-b border-line/60 pb-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
              <Clock className="size-3.5 text-accent" aria-hidden />
              {t(locale, "recordedIntervalsToday")}
            </span>
            <span dir="ltr" className="wk-num text-xs font-bold text-fg">
              {formatHoursAndMinutes(home.todayHours ?? 0)}
            </span>
          </div>
          {todayPunches.length > 0 ? (
            <ul className="mt-2 divide-y divide-line/40">
              {todayPunches.map((punch) => {
                const date = new Date(punch.actual_time ?? punch.created_at);
                const timeStr = date.toLocaleTimeString(locale === "ar" ? "ar-EG" : [], {
                  hour: "2-digit",
                  minute: "2-digit",
                });
                const isIn = punch.type === "check_in";
                return (
                  <li
                    key={punch.id}
                    className="flex items-center justify-between gap-2 py-2 text-xs first:pt-0 last:pb-0"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`size-2 shrink-0 rounded-full ${isIn ? "bg-ok" : "bg-bad"}`}
                        aria-hidden
                      />
                      <span className="shrink-0 font-medium text-fg">
                        {isIn ? t(locale, "checkIn") : t(locale, "checkOut")}
                      </span>
                      <span className="truncate text-muted">{punch.site_name}</span>
                    </div>
                    <div className="shrink-0 text-end">
                      <span dir="ltr" className="wk-num text-fg">
                        {timeStr}
                      </span>
                      {punch.is_manual ? (
                        <span className="ms-1.5 rounded bg-[var(--wk-action-soft)] px-1 py-0.5 text-[10px] font-semibold text-accent">
                          {t(locale, "manualBadge")}
                        </span>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </section>
      ) : (
        <details className="wk-card group overflow-hidden">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
            <span className="inline-flex items-center gap-2 font-medium text-muted">
              <Clock className="size-3.5 shrink-0 text-faint" aria-hidden />
              <span>{t(locale, "recordedIntervalsToday")}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-faint">
              <span>{t(locale, "noRecordedPunchesShort")}</span>
              <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
            </span>
          </summary>
          <p className="border-t border-line/60 px-3.5 py-2.5 text-xs text-muted">
            {t(locale, "emptyTimeline")}
          </p>
        </details>
      )}

      {/* Announcements & Surveys (progressive disclosure) */}
      {hasComms ? (
        <details
          className="wk-card group overflow-hidden"
          open={openSurveys.length > 0}
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
            <span className="flex min-w-0 items-center gap-2 font-semibold text-fg">
              <Megaphone className="size-3.5 shrink-0 text-accent" aria-hidden />
              <span className="truncate">
                {latestAnnouncement ? latestAnnouncement.title : t(locale, "updatesAndSurveys")}
              </span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5">
              <span className="wk-num rounded-full bg-[var(--wk-action-soft)] px-2 py-0.5 text-[10px] font-bold text-accent">
                {commsCount}
              </span>
              <ChevronDown className="size-3.5 text-faint transition-transform group-open:rotate-180" aria-hidden />
            </span>
          </summary>
          <div className="grid gap-3 border-t border-line/60 p-3.5">
            {latestAnnouncement ? (
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                  {t(locale, "announcements")}
                </p>
                <p className="mt-1 text-sm font-semibold text-fg">{latestAnnouncement.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  {latestAnnouncement.body}
                </p>
              </div>
            ) : null}

            {openSurveys.map((s) => (
              <div
                key={s.id}
                className="rounded-xl border border-line bg-elevated/60 p-3"
              >
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                  {t(locale, "surveys")}
                </p>
                <p className="mt-1 text-xs font-semibold text-fg">{s.title}</p>
                <p className="mt-0.5 text-xs text-muted">{s.body}</p>
                <textarea
                  className="mt-2 min-h-16 w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-xs text-fg"
                  placeholder={t(locale, "surveyAnswer")}
                  value={surveyDraft[s.id] ?? ""}
                  onChange={(e) => setSurveyDraft((d) => ({ ...d, [s.id]: e.target.value }))}
                />
                <Button
                  size="sm"
                  className="mt-2 w-full text-xs"
                  disabled={sendSurvey.isPending}
                  onClick={() => sendSurvey.mutate(s.id)}
                >
                  {t(locale, "submitAnswer")}
                </Button>
              </div>
            ))}
          </div>
        </details>
      ) : null}

      {/* Team check-ins today (compact disclosure, avoids duplicate empty boxes) */}
      <details className="wk-card group overflow-hidden">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
          <span className="inline-flex items-center gap-2 font-medium text-muted">
            <Users className="size-3.5 shrink-0 text-faint" aria-hidden />
            <span>{t(locale, "teamActivityToday")}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-faint">
            <span dir="ltr" className="wk-num">
              {teamLog.isLoading ? "…" : teamRows.length}
            </span>
            <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
          </span>
        </summary>
        <div className="border-t border-line/60 px-3.5 py-2.5">
          {teamLog.isLoading ? (
            <Skeleton className="h-14" />
          ) : teamRows.length === 0 ? (
            <p className="text-xs text-muted">{t(locale, "emptyTimeline")}</p>
          ) : (
            <ul className="divide-y divide-line/40">
              {teamRows.map((row) => (
                <li
                  key={row.id}
                  className="flex items-center justify-between gap-2 py-2 text-xs first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-fg">{row.full_name}</p>
                    <p className="truncate text-[11px] text-muted">
                      {row.type === "check_in" ? t(locale, "checkIn") : t(locale, "checkOut")}
                      {" · "}
                      {row.site_name}
                    </p>
                  </div>
                  <div className="shrink-0 text-end">
                    <p dir="ltr" className="wk-num text-[11px] text-fg">
                      {new Date(row.actual_time ?? row.created_at).toLocaleTimeString(
                        locale === "ar" ? "ar-EG" : [],
                        { hour: "2-digit", minute: "2-digit" },
                      )}
                    </p>
                    <p dir="ltr" className="wk-num text-[10px] text-faint">
                      {Math.round(row.distance_meters)} m
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>

      {/* Push notification permission nudge (secondary placement) */}
      <PushNudge locale={locale} />
    </div>
  );
}
