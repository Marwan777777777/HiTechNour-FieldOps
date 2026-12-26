import { it } from "node:test";
import assert from "node:assert/strict";
import { assignmentPeriod, orderGroup } from "./work-schedule.ts";

it("includes both assignment endpoints on the server calendar", () => {
  const assignment = { start_date: "2026-12-30", end_date: "2027-01-02" };
  assert.equal(assignmentPeriod(assignment, "2026-12-29"), "upcoming");
  assert.equal(assignmentPeriod(assignment, assignment.start_date), "today");
  assert.equal(assignmentPeriod(assignment, assignment.end_date), "today");
  assert.equal(assignmentPeriod(assignment, "2027-01-03"), "past");
});

it("counts unfinished orders due today and overdue, excluding undated and completed work", () => {
  const group = (due_date: string | null, status = "open") =>
    orderGroup({ status, due_date }, "2026-12-26");
  assert.equal(group("2026-12-26"), "due");
  assert.equal(group("2026-12-25", "blocked"), "due");
  assert.equal(group("2026-12-27"), "other");
  assert.equal(group(null), "other");
  assert.equal(group("2026-12-25", "done"), "done");
});
