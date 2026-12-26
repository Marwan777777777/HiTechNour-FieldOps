import type { CheckinPayload } from "./server/checkin-engine.ts";
import type { SubmitAttendanceRequestData } from "./server/attendance-request.ts";
import type { SubmitMissedPunchData } from "./server/missed-punch.ts";

export type Owner = { tenantId: number; userId: string };
export type Attempt = Owner & Action;
export type Action =
  | { kind: "punch"; payload: CheckinPayload }
  | { kind: "review"; payload: SubmitAttendanceRequestData }
  | { kind: "missed_punch"; payload: SubmitMissedPunchData };
export type Receipt = {
  clientEventId: string;
  outcome: "accepted" | "rejected" | "retry";
  code?: string;
  flag?: string | null;
};
export type Pending = {
  attempt: Attempt;
  savedAt: number;
  failures: number;
  retryAt: number;
  lease?: { token: string; until: number };
  receipt?: Receipt;
};

// One unresolved action per account. Never predict the next direction from
// a pending shift. Queue edits run synchronously inside a single transaction.
export type Store = <T>(
  owner: Owner,
  edit: (current?: Pending) => [Pending | undefined, T],
) => Promise<T>;
export const transact: Store = async <T>(
  owner: Owner,
  edit: (current?: Pending) => [Pending | undefined, T],
) => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("htn-attendance", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("pending");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("pending", "readwrite");
      const store = tx.objectStore("pending");
      const key = [owner.tenantId, owner.userId];
      const read = store.get(key);
      let result: T;
      let failure: unknown;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure ?? tx.error ?? new Error("STORAGE_FAILURE"));
      read.onsuccess = () => {
        try {
          const current: Pending | undefined = read.result;
          if (
            current !== undefined &&
            (current.attempt.tenantId !== owner.tenantId ||
              current.attempt.userId !== owner.userId ||
              !current.attempt.payload.clientEventId)
          ) {
            throw new Error("INVALID_RECORD");
          }
          const [next, value] = edit(current);
          result = value;
          if (next === current) return;
          if (next) store.put(next, key);
          else store.delete(key);
        } catch (err) {
          failure = err;
          tx.abort();
        }
      };
    });
  } finally {
    db.close();
  }
};

export function attendanceQueue(store: Store = transact, now = Date.now) {
  const read = (owner: Owner) => store(owner, (item) => [item, item]);
  const save = (attempt: Attempt) =>
    store(attempt, (current) => {
      if (current) throw new Error("PENDING_ATTEMPT");
      const item = { attempt, savedAt: now(), failures: 0, retryAt: 0 };
      return [item, item];
    });
  const acknowledge = (owner: Owner, id: string) =>
    store(owner, (current) => {
      const done = current?.receipt?.clientEventId === id && current.receipt.outcome !== "retry";
      return [done ? undefined : current, done];
    });
  const sync = async (owner: Owner, send: (action: Attempt) => Promise<Receipt>, force = false) => {
    const token = crypto.randomUUID();
    const claimed = await store<Pending | undefined>(owner, (current) => {
      if (
        !current ||
        (current.receipt && current.receipt.outcome !== "retry") ||
        (current.lease && current.lease.until > now() && current.lease.until <= now() + 30000) ||
        (!force && current.retryAt > now() && current.retryAt <= now() + 60000)
      ) {
        return [current, undefined];
      }
      const next = { ...current, lease: { token, until: now() + 30000 } };
      return [next, next];
    });
    if (!claimed) return read(owner);
    const id = claimed.attempt.payload.clientEventId;
    let receipt: Receipt;
    try {
      receipt = await send(claimed.attempt);
      if (
        receipt.clientEventId !== id ||
        !["accepted", "rejected", "retry"].includes(receipt.outcome)
      ) {
        throw new Error("UNCONFIRMED");
      }
    } catch (err) {
      receipt = {
        clientEventId: id,
        outcome: "retry",
        code: err instanceof Error && err.message.includes("Unauthorized") ? "SESSION" : "NETWORK",
      };
    }
    return store(owner, (current) => {
      // A late response cannot remove or replace another tab's new action.
      if (current?.lease?.token !== token || current.attempt.payload.clientEventId !== id)
        return [current, current];
      const failures = current.failures + 1;
      const next = {
        ...current,
        lease: undefined,
        receipt,
        failures,
        retryAt: now() + Math.min(60000, 2000 * 2 ** Math.min(5, failures - 1)),
      };
      return [next, next];
    });
  };
  return { read, save, acknowledge, sync };
}
