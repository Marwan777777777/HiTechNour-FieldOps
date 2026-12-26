import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { cairoDate, cairoTimeStr } from "@/lib/geo";
import { type Locale, t } from "@/lib/i18n";
import { clientEventId } from "@/lib/utils";
import { getDeviceId } from "@/lib/device-bind";
import type { HomeData } from "@/lib/server/field";
import type { useAttendanceQueue } from "@/lib/use-attendance-queue";

type AttendanceQueue = ReturnType<typeof useAttendanceQueue>;

export function MissedPunchSheet({
  open,
  onOpenChange,
  locale,
  home,
  queue,
  defaultSiteId,
  defaultType,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locale: Locale;
  home: HomeData;
  queue: AttendanceQueue;
  defaultSiteId?: number | null;
  defaultType?: "check_in" | "check_out";
}) {
  const today = cairoDate();
  const nowTime = cairoTimeStr();
  const [siteId, setSiteId] = useState<number>(defaultSiteId ?? home.sites[0]?.id ?? 0);
  const [type, setType] = useState<"check_in" | "check_out">(
    defaultType ?? (home.isCheckedIn ? "check_out" : "check_in"),
  );
  const [date, setDate] = useState(today);
  const [time, setTime] = useState(nowTime);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const recordedPreview = useMemo(
    () =>
      new Date().toLocaleString(locale === "ar" ? "ar-EG" : "en-GB", {
        timeZone: "Africa/Cairo",
      }),
    [locale],
  );

  const submit = async () => {
    if (queue.blocked || saving) return;
    if (!siteId) {
      toast.error(t(locale, "noSitesAvailable"));
      return;
    }
    if (reason.trim().length < 5) {
      toast.error(t(locale, "reviewReasonRequired"));
      return;
    }
    setSaving(true);
    try {
      const eventId = clientEventId();
      const deviceId = await getDeviceId();
      await queue.save({
        kind: "missed_punch",
        payload: {
          siteId,
          type,
          cairoDate: date,
          cairoTime: time,
          reason: reason.trim(),
          deviceId,
          clientEventId: eventId,
          lat: null,
          lng: null,
          accuracy: null,
        },
      });
      setReason("");
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t(locale, "attendanceNotSaved"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t(locale, "missedPunchTitle")}>
      <div className="grid gap-3 text-sm">
        <p className="leading-relaxed text-muted">{t(locale, "missedPunchDesc")}</p>
        <p className="text-xs text-muted">{t(locale, "missedPunchWindowHint")}</p>

        <div className="grid gap-1">
          <label htmlFor="missed-site" className="font-medium text-fg">
            {t(locale, "site")}
          </label>
          <select
            id="missed-site"
            className="min-h-11 w-full rounded-xl border border-line bg-elevated px-3 text-sm text-fg"
            value={siteId}
            onChange={(e) => setSiteId(Number(e.target.value))}
          >
            {home.sites.map((site) => (
              <option key={site.id} value={site.id}>
                {site.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="grid gap-1">
            <label htmlFor="missed-date" className="font-medium text-fg">
              {t(locale, "missedPunchDate")}
            </label>
            <input
              id="missed-date"
              type="date"
              dir="ltr"
              className="min-h-11 w-full rounded-xl border border-line bg-elevated px-3 text-sm text-fg"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div className="grid gap-1">
            <label htmlFor="missed-time" className="font-medium text-fg">
              {t(locale, "missedPunchTime")}
            </label>
            <input
              id="missed-time"
              type="time"
              dir="ltr"
              className="min-h-11 w-full rounded-xl border border-line bg-elevated px-3 text-sm text-fg"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </div>
        </div>
        <p className="text-xs text-muted">{t(locale, "cairoTimeHint")}</p>

        <fieldset className="grid gap-2">
          <legend className="font-medium text-fg">{t(locale, "eventType")}</legend>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className={`min-h-11 rounded-xl border px-3 text-sm font-semibold ${
                type === "check_in" ? "border-accent bg-[var(--wk-action-soft)] text-accent" : "border-line bg-elevated text-fg"
              }`}
              onClick={() => setType("check_in")}
            >
              {t(locale, "checkIn")}
            </button>
            <button
              type="button"
              className={`min-h-11 rounded-xl border px-3 text-sm font-semibold ${
                type === "check_out" ? "border-accent bg-[var(--wk-action-soft)] text-accent" : "border-line bg-elevated text-fg"
              }`}
              onClick={() => setType("check_out")}
            >
              {t(locale, "checkOut")}
            </button>
          </div>
        </fieldset>

        <div className="rounded-xl border border-line bg-elevated p-3 text-xs">
          <div className="flex justify-between gap-2">
            <span className="text-muted">{t(locale, "requestedTime")}</span>
            <span dir="ltr" className="wk-num font-medium text-fg">
              {date} {time}
            </span>
          </div>
          <div className="mt-1.5 flex justify-between gap-2">
            <span className="text-muted">{t(locale, "recordedTime")}</span>
            <span dir="ltr" className="wk-num font-medium text-fg">
              {recordedPreview}
            </span>
          </div>
          <p className="mt-2 text-muted">{t(locale, "noGpsRecorded")}</p>
        </div>

        <div className="grid gap-1">
          <label htmlFor="missed-reason" className="font-medium text-fg">
            {t(locale, "reasonForRequest")}
          </label>
          <textarea
            id="missed-reason"
            rows={3}
            className="w-full rounded-xl border border-line bg-elevated px-3 py-2 text-sm text-fg placeholder:text-muted/60 focus:border-primary focus:outline-none"
            placeholder={t(locale, "missedPunchReasonPlaceholder")}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        <div className="mt-1 flex gap-2">
          <Button type="button" variant="outline" className="min-h-11 flex-1" onClick={() => onOpenChange(false)} disabled={saving}>
            {t(locale, "cancel")}
          </Button>
          <Button
            type="button"
            className="min-h-11 flex-1"
            onClick={() => void submit()}
            disabled={queue.blocked || saving || reason.trim().length < 5}
          >
            {saving ? t(locale, "submitting") : t(locale, "missedPunchSubmit")}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
