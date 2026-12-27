import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { attendanceQueue, type Action, type Pending } from "./offline-queue";
import { refreshHome, syncAttendance, type HomeData } from "./server/field";
import { t, type Locale } from "./i18n";

const queue = attendanceQueue();

async function bounded<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("TIMEOUT")), 15000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function useAttendanceQueue(
  home: HomeData,
  locale: Locale,
  onHome: (next: HomeData) => void,
) {
  const { tenant_id: tenantId, user_id: userId } = home.me;
  const owner = useMemo(() => ({ tenantId, userId }), [tenantId, userId]);
  const qc = useQueryClient();
  const [item, setItem] = useState<Pending>();
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [legacy, setLegacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const needsRefresh = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);
  const [attempt, setAttempt] = useState(0);
  const force = useRef(false);
  const retry = useCallback(() => {
    force.current = true;
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    const wake = () => {
      if (document.visibilityState === "visible") retry();
    };
    try {
      const old = localStorage.getItem("htn_offline_checkins");
      setLegacy(Boolean(old && old !== "[]"));
    } catch {
      /* IndexedDB is the authoritative store. */
    }
    let bus: BroadcastChannel | null = null;
    try {
      bus = new BroadcastChannel("htn-attendance:" + JSON.stringify([tenantId, userId]));
    } catch {
      /* The IndexedDB lease also protects browsers without messaging. */
    }
    channel.current = bus;
    if (bus)
      bus.onmessage = (event) => {
        if (event.data === "settled") needsRefresh.current = true;
        setAttempt((n) => n + 1);
      };

    const refresh = async () => {
      try {
        const updated = await bounded(refreshHome());
        if (!active) return false;
        if (updated.me.user_id !== userId || updated.me.tenant_id !== tenantId)
          throw new Error("SESSION");
        onHome(updated);
        qc.setQueryData(["htn-home"], updated);
        for (const key of ["htn-team-punches", "htn-history", "htn-overview"]) {
          void qc.invalidateQueries({ queryKey: [key] });
        }
        needsRefresh.current = false;
        setRefreshFailed(false);
        return true;
      } catch {
        if (active) setRefreshFailed(true);
        return false;
      }
    };
    const run = async () => {
      const manual = force.current;
      force.current = false;
      setBusy(true);
      try {
        let current = await queue.read(owner);
        if (!active) return;
        setStorageError(false);
        setReady(true);
        setItem(current);
        if (!current) {
          if (needsRefresh.current) await refresh();
          return;
        }
        needsRefresh.current = true;
        if (navigator.onLine && (!current.receipt || current.receipt.outcome === "retry")) {
          current = await queue.sync(owner, (data) => bounded(syncAttendance({ data })), manual);
          if (!active) {
            setAttempt((n) => n + 1);
            return;
          }
          setItem(current);
        }
        if (!current) {
          await refresh();
          return;
        }
        const receipt = current.receipt;
        if (!receipt || receipt.outcome === "retry") {
          if (navigator.onLine && receipt?.code !== "SESSION" && current.failures < 5) {
            const next = current.lease?.until ?? current.retryAt;
            timer = window.setTimeout(
              () => setAttempt((n) => n + 1),
              Math.max(500, Math.min(60000, next - Date.now() + 50)),
            );
          }
          return;
        }

        // Never re-send an acknowledged event if fetching the new timeline fails.
        if (!(await refresh())) return;
        if (receipt.outcome === "accepted") {
          if (!(await queue.acknowledge(owner, receipt.clientEventId))) {
            if (active) setAttempt((n) => n + 1);
            return;
          }
          if (!active) return;
          setItem(undefined);
          bus?.postMessage("settled");
          toast.success(
            t(
              locale,
              current.attempt.kind === "missed_punch" && receipt.code !== "approved"
                ? "missedPunchSubmitted"
                : current.attempt.kind === "review" && receipt.code !== "approved"
                ? "reviewRequestSubmitted"
                : "confirmed",
            ),
          );
          if (receipt.flag) toast.message(receipt.flag);
        }
      } catch {
        if (active) setStorageError(true);
      } finally {
        if (active) setBusy(false);
      }
    };
    void run();
    window.addEventListener("online", wake);
    window.addEventListener("pageshow", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      active = false;
      clearTimeout(timer);
      bus?.close();
      channel.current = null;
      window.removeEventListener("online", wake);
      window.removeEventListener("pageshow", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [attempt, owner, qc, locale, onHome, retry, userId, tenantId]);

  const save = async (action: Action) => {
    try {
      const pending = await queue.save({ ...owner, ...action });
      setItem(pending);
      setRefreshFailed(false);
      channel.current?.postMessage("pending");
      retry();
    } catch (err) {
      retry();
      throw new Error(
        t(
          locale,
          err instanceof Error && err.message === "PENDING_ATTEMPT"
            ? "attendancePending"
            : "attendanceNotSaved",
        ),
      );
    }
  };
  const dismiss = async () => {
    if (item?.receipt?.outcome !== "rejected") return;
    try {
      await queue.acknowledge(owner, item.receipt.clientEventId);
      channel.current?.postMessage("settled");
      try {
        const updated = await bounded(refreshHome());
        if (updated.me.user_id === userId && updated.me.tenant_id === tenantId) {
          onHome(updated);
          qc.setQueryData(["htn-home"], updated);
        }
      } catch {
        setRefreshFailed(true);
      }
      retry();
    } catch {
      setStorageError(true);
    }
  };
  return {
    item,
    busy,
    storageError,
    refreshFailed,
    legacy,
    save,
    retry,
    dismiss,
    blocked: !ready || storageError || refreshFailed || Boolean(item),
  };
}
