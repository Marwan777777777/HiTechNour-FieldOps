import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeElapsedMs, formatElapsedHms } from "./shift-timer.ts";

describe("shift-timer helpers", () => {
  it("formats elapsed milliseconds into stable HH:MM:SS tabular strings", () => {
    assert.equal(formatElapsedHms(0), "00:00:00");
    assert.equal(formatElapsedHms(-5000), "00:00:00");
    assert.equal(formatElapsedHms(Number.NaN), "00:00:00");
    assert.equal(formatElapsedHms(59_000), "00:00:59");
    assert.equal(formatElapsedHms(3_661_000), "01:01:01");
    assert.equal(formatElapsedHms(14 * 3_600_000 + 25 * 60_000 + 9_000), "14:25:09");
  });

  it("computes wall-clock elapsed time without drift and refuses missing/invalid timestamps", () => {
    assert.equal(computeElapsedMs(null, 1_700_000_000_000), null);
    assert.equal(computeElapsedMs("not-a-date", 1_700_000_000_000), null);

    const start = "2026-12-25T08:00:00.000Z";
    const startMs = Date.parse(start);
    // Simulate returning after 3h 12m 45s of tab sleep
    const resumedMs = startMs + (3 * 3600 + 12 * 60 + 45) * 1000;
    const elapsed = computeElapsedMs(start, resumedMs);
    assert.equal(elapsed, (3 * 3600 + 12 * 60 + 45) * 1000);
    assert.equal(formatElapsedHms(elapsed!), "03:12:45");

    // Clock skew behind check-in clamps cleanly to 0 instead of negative duration
    assert.equal(computeElapsedMs(start, startMs - 60_000), 0);
  });
});
