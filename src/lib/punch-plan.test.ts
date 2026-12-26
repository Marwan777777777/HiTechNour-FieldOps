import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { planPunch } from "./punch-plan.ts";
import { evaluateGpsAdvisory } from "./geo-advisory.ts";

function plan(d: number, r: number, a: number, extra: Partial<Parameters<typeof planPunch>[0]> = {}) {
  const adv = evaluateGpsAdvisory(d, r, a);
  return planPunch({
    isCheckedIn: false, pending: [], state: adv.state, canPunch: adv.canPunch,
    distance: d, radius: r, accuracy: a, ...extra,
  });
}

describe("planPunch", () => {
  it("distinguishes contained, overlapping and outside readings at a 2,500 m site", () => {
    assert.equal(plan(1000, 2500, 800).mode, "direct");
    assert.equal(plan(1700, 2500, 800).mode, "direct");
    assert.equal(plan(2200, 2500, 800).mode, "pending");
    assert.equal(plan(3301, 2500, 800).mode, "blocked");
    assert.equal(plan(2200, 2500, 800, { isCheckedIn: true }).mode, "direct");
  });
  it("good fix checks in directly", () => assert.equal(plan(10, 500, 8).mode, "direct"));
  it("approximate fix touching the site is pending", () => assert.equal(plan(0, 500, 2000).mode, "pending"));
  it("submits ordinary overlapping indoor fixes within the tenant limit directly", () => {
    for (const accuracy of [51, 80, 110, 120, 150]) {
      assert.equal(plan(40, 50, accuracy).mode, "direct");
    }
    assert.equal(plan(180, 100, 90).mode, "direct");
    assert.equal(plan(160, 100, 60).mode, "direct");
    assert.equal(plan(161, 100, 60).mode, "blocked");
    assert.equal(plan(111, 100, 8).mode, "blocked");
  });
  it("keeps the configured cap, large-site exception and pending shift rules", () => {
    assert.equal(plan(10, 100, 151).mode, "pending");
    assert.equal(plan(10, 100, 40, { maxAccuracyMeters: 30 }).mode, "pending");
    assert.equal(plan(10, 100, 185, { maxAccuracyMeters: 200 }).mode, "direct");
    assert.equal(plan(10, 800, 200).mode, "direct");
    assert.equal(plan(10, 100, 90, { pending: [{type: "check_in"}] }).mode, "pending");
    assert.equal(plan(10, 100, 90, { mock: true }).mode, "blocked");
    for (const a of [NaN, Infinity, 0, -5]) assert.equal(plan(10, 100, a).mode, "blocked");
  });
  it("approximate fix far from the site is blocked", () => assert.equal(plan(26000, 500, 2000).mode, "blocked"));
  it("mock reading cannot request a check-in", () => assert.equal(plan(0, 500, 2000, { mock: true }).mode, "blocked"));
  it("precise outside is blocked", () => assert.equal(plan(900, 500, 10).mode, "blocked"));
  it("poor-fix check-out goes through", () =>
    assert.deepEqual(plan(0, 500, 2000, { isCheckedIn: true }), { type: "check_out", mode: "direct" }));
  it("after a pending check-in, check-out is also pending", () => {
    const pending = [{ type: "check_in" }];
    assert.deepEqual(plan(10, 500, 8, { pending }), { type: "check_out", mode: "pending" });
    assert.deepEqual(plan(0, 500, 2000, { pending }), { type: "check_out", mode: "pending" });
  });
  it("does not allow a second check-out request", () =>
    assert.equal(plan(10, 500, 8, { isCheckedIn: true, pending: [{ type: "check_out" }] }).mode, "waiting"));
});
