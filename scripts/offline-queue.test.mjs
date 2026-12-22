import assert from "node:assert/strict";
import { test } from "node:test";
import { attendanceQueue } from "../src/lib/offline-queue.ts";

const owner = { tenantId: 1, userId: "test" };
const action = (id, account = owner) => ({
  ...account,
  kind: "punch",
  payload: { clientEventId: id, type: "check_in", siteId: 1 },
});
const accepted = async ({ payload }) => ({
  clientEventId: payload.clientEventId,
  outcome: "accepted",
});

function fixture() {
  const rows = new Map();
  let time = 0;
  const store = async ({ tenantId, userId }, edit) => {
    const key = JSON.stringify([tenantId, userId]);
    const [next, result] = edit(structuredClone(rows.get(key)));
    rows.set(key, structuredClone(next));
    return result;
  };
  return {
    tab: () => attendanceQueue(store, () => time),
    advance: (ms) => {
      time += ms;
    },
  };
}

test("the 41st save cannot silently disappear or replace unresolved work", async () => {
  const { tab } = fixture();
  const q = tab();
  await q.save(action("first"));
  for (let i = 2; i <= 41; i++) await assert.rejects(q.save(action(String(i))), /PENDING_ATTEMPT/);
  assert.equal((await q.read(owner)).attempt.payload.clientEventId, "first");
  for (let i = 2; i <= 41; i++) await q.save(action(String(i), { ...owner, userId: String(i) }));
  assert.equal((await tab().read({ ...owner, userId: "41" })).attempt.payload.clientEventId, "41");
});

test("concurrent enqueue and flush never overwrite another tab or owner", async () => {
  const { tab } = fixture();
  const q = tab(),
    other = tab(),
    b = { ...owner, tenantId: 2 };
  await q.save(action("a"));
  await q.sync(owner, async (record) => {
    await assert.rejects(other.save(action("next")), /PENDING_ATTEMPT/);
    await other.save(action("b", b));
    assert.equal(await q.read({ ...owner, userId: "else" }), undefined);
    await other.sync(owner, () => assert.fail("duplicate send"), true);
    return accepted(record);
  });
  assert.equal(await other.acknowledge(owner, "different"), false);
  assert.equal(await q.acknowledge(owner, "a"), true);
  assert.equal((await other.read(b)).attempt.payload.clientEventId, "b");
});

test("late results cannot settle a newer action after lease recovery", async () => {
  const { tab, advance } = fixture();
  const first = tab(),
    second = tab();
  await first.save(action("old"));
  await first.sync(owner, async (record) => {
    advance(30001);
    await second.sync(owner, accepted);
    await second.acknowledge(owner, "old");
    await second.save(action("new"));
    return accepted(record);
  });
  assert.equal((await first.read(owner)).attempt.payload.clientEventId, "new");
});

test("expiry, network loss and unmatched receipts retain the same ID across restarts", async () => {
  const { tab, advance } = fixture();
  await tab().save(action("event"));
  await tab().sync(owner, () => {
    throw new Error("Unauthorized");
  });
  assert.equal((await tab().read(owner)).receipt.code, "SESSION");
  await tab().sync(owner, () => assert.fail("backoff"));
  advance(3000);
  await tab().sync(owner, async () => ({ outcome: "accepted", clientEventId: "unrelated" }));
  assert.equal(await tab().acknowledge(owner, "event"), false);
  await tab().sync(
    owner,
    () => {
      throw new Error("network");
    },
    true,
  );
  const done = await tab().sync(owner, accepted, true);
  assert.equal(done.receipt.clientEventId, "event");
  assert.equal(done.receipt.outcome, "accepted");
  await tab().sync(owner, () => assert.fail("already accepted"), true);
});

test("rejections remain visible until acknowledged and storage errors propagate", async () => {
  const q = fixture().tab();
  await q.save(action("event"));
  await q.sync(owner, async () => ({
    clientEventId: "event",
    outcome: "rejected",
    code: "OUTSIDE_RADIUS",
  }));
  await q.sync(owner, () => assert.fail("terminal"), true);
  assert.equal((await q.read(owner)).receipt.code, "OUTSIDE_RADIUS");
  assert.equal(await q.acknowledge(owner, "event"), true);
  const broken = attendanceQueue(async () => {
    throw new Error("quota");
  });
  await assert.rejects(broken.save(action("x")), /quota/);
});
