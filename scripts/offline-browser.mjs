// Standalone local browser check. No Vite, app configuration, accounts or DB.
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import ts from "typescript";

const file = (name) => readFileSync(new URL("../" + name, import.meta.url), "utf8");
const compiled = ts.transpileModule(file("src/lib/offline-queue.ts"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const routes = new Map([
  ["/queue.js", ["text/javascript", compiled]],
  ["/sw.js", ["text/javascript", file("public/sw.js")]],
  ["/offline.html", ["text/html", file("public/offline.html")]],
  ["/", ["text/html", "<title>Local synthetic session</title><p>Private fixture</p>"]],
]);
const server = createServer((req, res) => {
  const route = routes.get(req.url);
  if (!route) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "Content-Type": route[0] + "; charset=utf-8" });
  res.end(route[1]);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  browser = await chromium.launch({
    channel: process.platform === "win32" ? "msedge" : undefined,
    headless: true,
    args: [
      "--disable-background-networking",
      "--disable-sync",
      "--no-first-run",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    ],
  });
  const context = await browser.newContext();
  const first = await context.newPage();
  await first.goto(origin);
  await first.evaluate(async () => {
    await caches.open("htn-shell-v2");
    await caches.open("other-app");
    await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
  });
  await first.reload();
  assert.equal(await first.evaluate(() => !!navigator.serviceWorker.controller), true);
  assert.deepEqual(await first.evaluate(async () => (await caches.keys()).sort()), [
    "htn-shell-v3",
    "other-app",
  ]);
  const second = await context.newPage();
  await second.goto(origin);
  const load = (page) =>
    page.evaluate(async () => {
      window.queue = (await import("/queue.js")).attendanceQueue();
      window.owner = { tenantId: 1, userId: "synthetic" };
    });
  await Promise.all([load(first), load(second)]);
  await context.setOffline(true);
  const save = (page, id) =>
    page.evaluate(async (clientEventId) => {
      try {
        await window.queue.save({
          ...window.owner,
          kind: "punch",
          payload: { type: "check_in", clientEventId },
        });
        return clientEventId;
      } catch (err) {
        if (err.message === "PENDING_ATTEMPT") return null;
        throw err;
      }
    }, id);
  const winners = (await Promise.all([save(first, "one"), save(second, "two")])).filter(Boolean);
  assert.equal(winners.length, 1);
  await second.close();
  await first.reload();
  assert.match(await first.locator("body").innerText(), /Reconnect to FieldOps/);
  assert.doesNotMatch(await first.locator("body").innerText(), /Private fixture/);
  assert.equal(await first.locator('section[lang=ar][dir="rtl"]').count(), 1);
  await context.setOffline(false);
  await first.locator("a").click();
  await first.waitForSelector("p:text('Private fixture')");
  await load(first);
  assert.equal(
    await first.evaluate(async () => {
      const q = window.queue;
      if (await q.read({ ...window.owner, userId: "another" })) throw new Error("Cross account");
      const pending = await q.sync(window.owner, async () => {
        throw new Error("network");
      });
      return pending.attempt.payload.clientEventId;
    }),
    winners[0],
  );
  await first.reload();
  await load(first);
  assert.equal(
    await first.evaluate(async () => {
      const q = window.queue;
      const record = await q.sync(
        window.owner,
        async ({ payload }) => ({ outcome: "accepted", clientEventId: payload.clientEventId }),
        true,
      );
      await q.acknowledge(window.owner, record.receipt.clientEventId);
      return (await q.read(window.owner)) === undefined;
    }),
    true,
  );
  routes.set("/sw.js", ["text/javascript", file("public/sw.js") + "\n// synthetic update"]);
  await first.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    await reg.update();
  });
  await first.waitForFunction(async () => !!(await navigator.serviceWorker.ready).waiting);
  assert.equal(await first.title(), "Local synthetic session");
  console.log(
    "Passed: deferred update, two-tab IndexedDB contention, offline reload, RTL recovery, cache isolation, same-owner retry and acknowledgement.",
  );
} finally {
  await browser?.close();
  server.close();
}
