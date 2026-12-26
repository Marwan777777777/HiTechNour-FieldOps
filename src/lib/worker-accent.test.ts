import { it } from "node:test";
import assert from "node:assert/strict";
import { workerAccent } from "./worker-accent.ts";

it("only applies tenant colors with sufficient contrast in the current theme", () => {
  assert.equal(workerAccent("#ffffff", false), undefined);
  assert.equal(workerAccent("#000000", true), undefined);
  assert.equal(workerAccent("#006e87", false), "#006e87");
  assert.equal(workerAccent("#22d3ee", true), "#22d3ee");
  assert.equal(workerAccent("invalid", false), undefined);
});
