import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import { createRequire } from "node:module";
import ts from "typescript";
import { setupTenants, toSql } from "./tenant-test-db.mjs";

function handlers(pg, sql) {
  const require = createRequire(import.meta.url);
  const cache = new Map();
  const chain = () => ({
    steps: [],
    client() { return this; },
    validator() { return this; },
    middleware(m) {
      this.steps.push(...m.flatMap((v) => v.steps));
      return this;
    },
    server(fn) {
      this.steps.push(fn);
      return this;
    },
    handler(fn) {
      return (userId, data = {}) => {
        const run = (i, context) =>
          (this.steps[i] ?? fn)({
            context,
            data,
            next: (args) => run(i + 1, { ...context, ...args.context }),
          });
        return run(0, { bearerToken: userId });
      };
    },
  });
  const mocks = {
    "@tanstack/react-start": { createServerFn: chain, createMiddleware: chain },
    "auth/isolation.server": { assertSameSiteRequest() {} },
    "auth/verify.server": {
      requireUserId: async (id) => id,
      UnauthorizedError: class UnauthorizedError extends Error {
        constructor() { super("Unauthorized"); }
      },
    },
    "@tanstack/react-start/server": {
      getRequest: () => ({ headers: { get: () => null } }),
    },
    db: { getSql: async () => sql, withTransaction: (fn) => pg.transaction((tx) => fn(toSql(tx))) },
    "better-auth/crypto": {
      hashPassword: async () => "synthetic",
      verifyPassword: async () => true,
    },
  };
  function load(id) {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    if (cache.has(id)) return cache.get(id);
    if (id.startsWith("node:") || id === "exceljs") return require(id);
    const file = new URL("../src/lib/" + id + ".ts", import.meta.url);
    const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    });
    const exported = {};
    cache.set(id, exported);
    compileFunction(outputText, ["exports", "require"], { filename: file.pathname })(
      exported,
      (spec) => {
        if (spec.startsWith("@/lib/")) return load(spec.slice(6));
        if (!spec.startsWith(".")) return load(spec);
        const path = new URL(spec, file).pathname.split("/src/lib/").pop();
        return load(path.replace(/\.ts$/, ""));
      },
    );
    return exported;
  }
  return Object.assign(
    {},
    ...["boards", "people", "admin", "field", "daily-report"].map((name) => load("server/" + name)),
  );
}

test("boards, manager and senior roles, and dual-control privilege", async (t) => {
  const { pg, sql } = await setupTenants();
  t.after(() => pg.close());
  const h = handlers(pg, sql);
  await sql`insert into profiles (user_id, full_name, role, active, tenant_id) values
    ('htn_admin2', 'HTN Admin Two', 'admin', true, 1),
    ('htn_ceo', 'HTN CEO', 'ceo', true, 1),
    ('htn_mgr', 'HTN Manager', 'manager', true, 1),
    ('htn_sen', 'HTN Senior', 'senior', true, 1)`;

  await t.test("manager and senior stay field roles without desk reads", async () => {
    await assert.rejects(h.listWorkers("htn_mgr"), /FORBIDDEN/);
    await assert.rejects(h.listWorkers("htn_sen"), /FORBIDDEN/);
    await assert.rejects(h.createBoard("htn_mgr", { name: "Nope" }), /FORBIDDEN/);
    await assert.rejects(h.createBoard("htn_ceo", { name: "Nope" }), /FORBIDDEN/);
    const created = await h.createWorker("htn_admin", { username: "field-mgr", fullName: "Field Manager", role: "manager" });
    assert.equal((await sql`select role from profiles where user_id=${created.userId}`)[0].role, "manager");
    const overview = await h.adminOverview("htn_admin");
    assert.equal(overview.todayStatuses.some((row) => row.userId === "htn_mgr"), true);
    assert.equal(overview.todayStatuses.some((row) => row.userId === "htn_sen"), true);
    const report = await h.loadDailyReport(sql, 1, overview.today);
    const fieldCount = (await sql`select count(*)::int as n from profiles
      where tenant_id=1 and active=true and role in ('employee','manager','senior')`)[0].n;
    assert.equal(report.totalWorkers, fieldCount);
    assert.equal(fieldCount >= 4, true);
    const reset = await h.resetWorkerPassword("htn_admin", { userId: created.userId });
    assert.equal(typeof reset.temporaryPassword, "string");
  });

  await t.test("admin creates a board and assigned worker can move a task", async () => {
    const board = await h.createBoard("htn_admin", { name: "Install board" });
    const listed = await h.getBoard("htn_admin", { boardId: board.id });
    assert.equal(listed.columns.length, 3);
    const task = await h.createBoardTask("htn_admin", {
      boardId: board.id,
      title: "Pull cable",
      assigneeId: "htn_eng",
    });
    const workerView = await h.getBoard("htn_eng", { boardId: board.id });
    assert.equal(workerView.count, 1);
    const doing = listed.columns.find((c) => c.name === "In progress");
    await h.moveBoardTask("htn_eng", { taskId: task.id, columnId: doing.id });
    assert.equal((await sql`select status, column_id from tasks where id=${task.id}`)[0].column_id, doing.id);
    await assert.rejects(h.getBoard("htn_mgr", { boardId: board.id }), /FORBIDDEN/);
    await assert.rejects(h.createBoard("acme_admin", { name: "Install board" }).then(async (foreign) => {
      await h.getBoard("htn_admin", { boardId: foreign.id });
    }), /BOARD_NOT_FOUND/);
    const ceo = await h.listBoards("htn_ceo");
    assert.equal(ceo.boards.some((b) => b.id === board.id), true);
  });

  await t.test("second admin must approve a privilege increase", async () => {
    const pending = await h.setWorkerRole("htn_admin", { userId: "htn_eng", role: "admin" });
    assert.equal(pending.pending, true);
    assert.equal((await sql`select role from profiles where user_id='htn_eng'`)[0].role, "employee");
    await assert.rejects(
      h.decidePrivilegeRequest("htn_admin", { requestId: pending.privilegeRequestId, decision: "approved" }),
      /SELF_APPROVAL/,
    );
    await h.decidePrivilegeRequest("htn_admin2", { requestId: pending.privilegeRequestId, decision: "approved" });
    assert.equal((await sql`select role from profiles where user_id='htn_eng'`)[0].role, "admin");
    await assert.rejects(
      h.decidePrivilegeRequest("htn_admin2", { requestId: pending.privilegeRequestId, decision: "rejected" }),
      /ALREADY_DECIDED/,
    );
    const invited = await h.createWorker("htn_admin", { username: "new-boss", fullName: "New Boss", role: "admin" });
    assert.equal((await sql`select role from profiles where user_id=${invited.userId}`)[0].role, "employee");
    assert.equal(typeof invited.privilegeRequestId, "number");
    await assert.rejects(
      h.setWorkerRole("htn_admin", { userId: invited.userId, role: "ceo" }),
      /PENDING_EXISTS/,
    );
    await assert.rejects(
      h.decidePrivilegeRequest("htn_admin", { requestId: invited.privilegeRequestId, decision: "approved" }),
      /SELF_APPROVAL/,
    );
  });

  await t.test("designated admin can confirm only other people's admin promotions", async () => {
    const request = await h.setWorkerRole("htn_admin", { userId: "htn_sen", role: "admin" });
    const requestId = request.privilegeRequestId;
    const approve = { requestId, decision: "approved" };
    const canConfirm = async () =>
      (await h.listPrivilegeRequests("htn_admin")).rows.find(r => r.id === requestId).canConfirmOwn;
    assert.equal(await canConfirm(), false);
    await assert.rejects(h.decidePrivilegeRequest("htn_admin", { ...approve, canConfirmOwn: true }), /SELF_APPROVAL/);
    await sql`insert into admin_promotion_authority (tenant_id, user_id) values (1, 'htn_admin')`;
    assert.equal(await canConfirm(), true);
    await assert.rejects(h.decidePrivilegeRequest("acme_admin", approve), /NOT_FOUND/);
    await assert.rejects(h.decidePrivilegeRequest("htn_admin", { requestId, decision: "rejected" }), /SELF_APPROVAL/);
    await h.decidePrivilegeRequest("htn_admin", approve);
    assert.equal((await sql`select role from profiles where user_id='htn_sen'`)[0].role, "admin");
    assert.equal((await sql`select reason from audit_events where kind='privilege_decide'
      and target_id=${String(requestId)} and actor_id='htn_admin'`)[0].reason, "approved_by_designated_admin");
    await assert.rejects(h.decidePrivilegeRequest("htn_admin", approve), /ALREADY_DECIDED/);
    const ceo = await h.setWorkerRole("htn_admin", { userId: "htn_mgr", role: "ceo" });
    await assert.rejects(h.decidePrivilegeRequest("htn_admin", {
      requestId: ceo.privilegeRequestId, decision: "approved",
    }), /SELF_APPROVAL/);
  });
});
