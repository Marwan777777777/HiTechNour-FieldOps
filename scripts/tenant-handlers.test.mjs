import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { publicKeyFingerprint, punchMessage } from "../src/lib/server/device.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import { createRequire } from "node:module";
import ts from "typescript";
import ExcelJS from "exceljs";
import { setupTenants, toSql } from "./tenant-test-db.mjs";
import { sendDailyReports } from "../src/lib/server/daily-report.ts";

// Run the actual server handlers and middleware against one disposable DB.
// Replace the TanStack transport, verified session, DB adapter and external
// delivery. No Vite startup, environment loading or production connection.
function handlers(pg, sql) {
  const require = createRequire(import.meta.url);
  const cache = new Map();
  const pushes = [];
  const chain = () => ({
    steps: [],
    client() {
      return this;
    },
    validator() {
      return this;
    },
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
    "auth/verify.server": { requireUserId: async (id) => id, UnauthorizedError: Error },
    "server/push": { sendWebPush: async (...args) => pushes.push(args) },
    "better-auth/crypto": { hashPassword: async () => "synthetic" },
    db: { getSql: async () => sql, withTransaction: (fn) => pg.transaction((tx) => fn(toSql(tx))) },
  };
  function load(id) {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    if (cache.has(id)) return cache.get(id);
    if (id.startsWith("node:") || id === "exceljs") return require(id);
    const file = new URL("../src/lib/" + id + ".ts", import.meta.url);
    const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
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
  return {
    pushes,
    ...Object.assign(
      {},
      ...["admin", "people", "schedule", "comms", "leave", "field", "operations", "attendance-excel"].map(
        (name) => load("server/" + name),
      ),
    ),
  };
}

test("FieldOps tenant boundaries", async (t) => {
  const { pg, sql } = await setupTenants();
  t.after(() => pg.close());
  const h = handlers(pg, sql);
  const a = "htn_admin",
    b = "acme_admin",
    worker = "acme_eng";
  const date = "2026-03-10",
    range = { from: date, to: date };
  await pg.exec(`
    insert into reports(user_id,title,body) values ('acme_eng','Acme report','Acme data');
    insert into leave_requests(user_id,kind,start_date,end_date) values ('acme_eng','annual','2026-03-10','2026-03-10');
    insert into assignments(user_id,site_id,start_date,end_date,task,status)
      values ('acme_eng',501,'2026-03-10','2026-03-10','Acme task','draft');
    insert into checkins(user_id,site_id,type,client_event_id,device_id,lat,lng,distance_meters,status,actual_time)
      values ('acme_eng',501,'check_in','foreign','phone',30,31,0,'inside','2026-03-10 08:00+02');
  `);
  await t.test("reads, counts, exports and rosters exclude the other organization", async () => {
    assert.equal((await h.listWorkers(a)).total, 2);
    assert.equal((await h.listWorkers(b)).total, 3);
    for (const name of [
      "listWorkers",
      "adminOverview",
      "listFlagged",
      "teamRoster",
      "listSchedule",
      "getDailyAssignmentPlan",
      "adminReports",
      "adminListLeave",
      "listSkills",
      "listSiteGroups",
      "listAttendanceRequests",
      "activityLog",
      "exportAttendanceCsv",
      "exportPayrollCsv",
      "liveMap",
    ]) {
      const result = await h[name](a, { ...range, date });
      assert.doesNotMatch(JSON.stringify(result), /acme/i, name);
    }
    assert.match((await h.exportAttendanceCsv(b, range)).csv, /Acme/);
    assert.equal((await h.adminListLeave(b)).rows.length, 1);
    assert.equal((await h.adminReports(b)).rows.length, 1);
    await assert.rejects(h.workerDetail(a, { userId: worker }));
    await assert.rejects(h.listWorkers(worker));
    await assert.rejects(h.adminListLeave(worker));
    await assert.rejects(h.listWorkers("acme_gone"));
  });
  await t.test("foreign mutations have no side effects, including mixed batches", async () => {
    const data = {
      id: 1,
      userId: worker,
      siteId: 501,
      newPassword: "test-only",
      force: true,
      active: false,
      role: "admin",
      date,
      skillId: 1,
      workersNeeded: 2,
    };
    for (const name of [
      "resetWorkerPassword",
      "setWorkerRole",
      "deleteWorker",
      "setWorkerActive",
      "resetDevice",
      "forceLogout",
      "setWorkerSkill",
      "reviewCheckin",
      "reviewReport",
      "deleteAssignment",
    ]) {
      await assert.rejects(h[name](a, data), /NOT_FOUND/, name);
    }
    await assert.rejects(h.reviewLeave(a, { id: 1, status: "approved" }), /Not found/);
    await assert.rejects(
      h.bulkAssignSite(a, { siteId: 1, date, userIds: ["htn_eng", worker], asDraft: true }),
      /WORKER_NOT_FOUND/,
    );
    assert.equal((await h.publishAssignments(a, { date })).publishedCount, 0);
    assert.deepEqual(await sql`select status from assignments`, [{ status: "draft" }]);
    assert.deepEqual(await sql`select active,role from profiles where user_id = ${worker}`, [
      { active: true, role: "employee" },
    ]);
    assert.equal((await sql`select id from activity_logs`).length, 0);
    assert.equal(h.pushes.length, 0);
  });
  await t.test("tenant-specific surveys and recipient lists", async () => {
    await h.createSurvey(b, { title: "Acme survey", body: "Acme question" });
    await assert.rejects(
      h.answerSurvey("htn_eng", { surveyId: 1, answer: "No" }),
      /SURVEY_UNAVAILABLE/,
    );
    await h.answerSurvey(worker, { surveyId: 1, answer: "Yes" });
    assert.equal((await h.adminListSurveys(a)).replies.length, 0);
    assert.equal((await h.adminListSurveys(b)).replies.length, 1);
    await h.reviewLeave(b, { id: 1, status: "approved" });
    await assert.rejects(h.reviewLeave(b, { id: 1, status: "denied" }));
    assert.deepEqual(
      h.pushes.map(([tenant, ids]) => [tenant, ids]),
      [[2, [worker]]],
    );
  });
  await t.test("workbook cells, employee home and worker detail stay scoped", async () => {
    for (const id of [a, b]) {
      const { base64 } = await h.exportAttendanceExcel(id, range);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(Buffer.from(base64, "base64"));
      const cells = JSON.stringify(workbook.worksheets.map((sheet) => sheet.getSheetValues()));
      assert.match(cells, id === a ? /HTN Engineer/ : /Acme Engineer/);
      assert.doesNotMatch(cells, id === a ? /Acme Engineer/ : /HTN Engineer/);
    }
    const home = await h.refreshHome(worker);
    assert.deepEqual(home.sites.map((site) => site.id).sort(), [501, 502]);
    assert.equal("pin_hash" in home.me, false);
    assert.equal("pin_hash" in (await h.workerDetail(b, { userId: worker })).user, false);
  });
  await t.test("independent attendance retries, reviews and reversals", async () => {
    const request = {
      type: "check_in",
      reason: "Synthetic GPS review",
      clientEventId: "same-event",
      deviceId: "phone",
      advisoryState: "indoor_review",
    };
    await assert.rejects(
      h.submitAttendanceRequest(worker, { ...request, siteId: 1 }),
      /SITE_NOT_FOUND/,
    );
    const one = await h.submitAttendanceRequest("htn_eng", { ...request, siteId: 1 });
    const two = await h.submitAttendanceRequest(worker, { ...request, siteId: 501 });
    assert.notEqual(one.id, two.id);
    assert.equal(
      (await h.submitAttendanceRequest(worker, { ...request, siteId: 501 })).replayed,
      true,
    );
    const approval = { requestId: two.id, decision: "approve" };
    await assert.rejects(h.reviewAttendanceRequest(a, approval), /REQUEST_NOT_FOUND/);
    await h.reviewAttendanceRequest(b, approval);
    const [audit] = await sql`select tenant_id,checkin_id from manual_attendance_audit`;
    assert.equal(audit.tenant_id, 2);
    const reversal = { checkinId: audit.checkin_id, reason: "Synthetic correction" };
    await assert.rejects(h.reverseManualAttendance(a, reversal), /PUNCH_NOT_FOUND/);
    await h.reverseManualAttendance(b, reversal);
    assert.equal((await sql`select id from manual_attendance_audit where tenant_id=2`).length, 2);
  });
  await t.test("account lifecycle checks the target before touching identity tables", async () => {
    const { userId } = await h.createWorker(b, {
      username: "synthetic",
      fullName: "Fixture",
      password: "synthetic-only",
    });
    await assert.rejects(h.setWorkerRole(b, { userId: b, role: "employee" }), /yourself/);
    await assert.rejects(
      h.resetWorkerPassword(a, { userId, newPassword: "synthetic-only" }),
      /WORKER_NOT_FOUND/,
    );
    await assert.rejects(h.deleteWorker(a, { userId, force: true }), /WORKER_NOT_FOUND/);
    assert.equal((await sql`select id from "user" where id=${userId}`).length, 1);
    await h.resetWorkerPassword(b, { userId, newPassword: "test-reset" });
    await h.setWorkerActive(b, { userId, active: false });
    await assert.rejects(h.refreshHome(userId));
    await h.deleteWorker(b, { userId });
    assert.equal((await sql`select id from "user" where id=${userId}`).length, 0);
  });
  await t.test("daily claims, retries, recipients and manual resend are independent", async () => {
    const env = {
      REPORT_RECIPIENTS: "one@example.invalid",
      REPORT_RECIPIENTS_2: "two@example.invalid",
    };
    const sent = [];
    const deliver = async (report, to) => sent.push([to[0], report]);
    await assert.rejects(
      sendDailyReports(sql, date, {}, env, async (r, to) => {
        if (to[0] === env.REPORT_RECIPIENTS_2) throw new Error("synthetic failure");
        await deliver(r, to);
      }),
    );
    await sendDailyReports(sql, date, {}, env, deliver);
    await sendDailyReports(sql, date, {}, env, deliver);
    assert.deepEqual(
      sent.map(([to]) => to),
      Object.values(env),
    );
    assert.doesNotMatch(JSON.stringify(sent[0]), /acme/i);
    assert.match(JSON.stringify(sent[1]), /Acme/);
    await sendDailyReports(sql, date, { force: true }, env, deliver);
    assert.equal(sent.length, 3);
    assert.equal(sent[2][0], env.REPORT_RECIPIENTS);
    await assert.rejects(
      sendDailyReports(
        sql,
        date,
        { force: true, tenantId: 2 },
        { REPORT_RECIPIENTS: env.REPORT_RECIPIENTS },
        deliver,
      ),
    );
  });
  await t.test("suspended sessions cannot read, bootstrap or write", async () => {
    await sql`update organizations set status='suspended' where id=2`;
    await assert.rejects(h.listWorkers(b));
    await assert.rejects(h.refreshHome(worker));
    await assert.rejects(h.bootstrap(worker));
    await assert.rejects(h.answerSurvey(worker, { surveyId: 1, answer: "Changed" }));
    assert.equal((await h.listWorkers(a)).total, 2);
  });
});

test("signed offline replay checks the session, exact event and server payroll time", async (t) => {
  const { pg, sql } = await setupTenants();
  t.after(() => pg.close());
  const h = handlers(pg, sql);
  const userId = "acme_eng";
  await sql`update profiles set device_approved=true where user_id='acme_eng'`;
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const devicePublicKey = publicKey.export({ type: "spki", format: "der" }).toString("base64url");
  const deviceId = publicKeyFingerprint(devicePublicKey);
  const data = {
    tenantId: 2,
    userId,
    kind: "punch",
    payload: {
      type: "check_in",
      clientEventId: randomUUID(),
      deviceId,
      devicePublicKey,
      siteId: 501,
      lat: 30.1,
      lng: 31.4,
      accuracy: 10,
      gpsFixAt: "2020-01-01T00:00:00Z",
    },
  };
  const signature = () =>
    sign("sha256", Buffer.from(punchMessage(data.payload)), {
      key: privateKey,
      dsaEncoding: "ieee-p1363",
    }).toString("base64url");
  data.payload.deviceSignature = signature();
  assert.equal((await h.syncAttendance("htn_eng", data)).code, "SESSION");
  assert.equal((await h.syncAttendance("acme_admin", data)).code, "SESSION");
  assert.equal((await h.syncAttendance(userId, { ...data, tenantId: 1 })).code, "SESSION");
  assert.deepEqual(await sql`select id from checkins`, []);
  const receipts = await Promise.all([
    h.syncAttendance(userId, data),
    h.syncAttendance(userId, data),
  ]);
  for (const receipt of receipts) {
    assert.equal(receipt.outcome, "accepted");
    assert.equal(receipt.clientEventId, data.payload.clientEventId);
  }
  const records = () =>
    sql`select id, actual_time, gps_fix_at, actual_time=created_at as server_time from checkins`;
  const before = await records();
  assert.equal(before.length, 1);
  assert.equal(before[0].server_time, true);
  assert.notEqual(String(before[0].actual_time), String(before[0].gps_fix_at));
  await sql`insert into leave_requests(user_id,kind,status,start_date,end_date)
    values ('acme_eng','annual','approved',current_date-1,current_date+1)`;
  assert.equal((await h.syncAttendance(userId, data)).outcome, "accepted");
  await sql`update profiles set device_id=null, device_approved=false where user_id='acme_eng'`;
  assert.equal((await h.syncAttendance(userId, data)).outcome, "accepted");
  assert.deepEqual(await sql`select pending_device_id from profiles where user_id='acme_eng'`, [
    { pending_device_id: null },
  ]);
  await sql`update profiles set device_id=${deviceId}, device_approved=true where user_id='acme_eng'`;
  data.payload.type = "check_out";
  data.payload.deviceSignature = signature();
  assert.equal((await h.syncAttendance(userId, data)).code, "EVENT_ID_CONFLICT");
  data.payload.type = "check_in";
  data.payload.deviceSignature = signature();
  await sql`update checkins set is_reversed=true`;
  assert.equal((await h.syncAttendance(userId, data)).code, "REVERSED");
  assert.deepEqual(await records(), before);
  const review = {
    tenantId: 2,
    userId,
    kind: "review",
    payload: {
      siteId: 501,
      clientEventId: randomUUID(),
      reason: "Synthetic request",
      type: "check_in",
      attemptedAt: "2000-01-01",
    },
  };
  assert.equal((await h.syncAttendance(userId, review)).outcome, "accepted");
  assert.equal((await h.syncAttendance(userId, review)).outcome, "accepted");
  assert.deepEqual(
    await sql`select attempted_at > '2001-01-01' as recent from attendance_requests`,
    [{ recent: true }],
  );
  await sql`update organizations set status='suspended' where id=2`;
  await assert.rejects(h.syncAttendance(userId, data));
});
test("site operations enforce assignments, manager permissions, revisions and snapshot privacy", async t=>{
 const {pg,sql}=await setupTenants()
 t.after(()=>pg.close())
 const h=handlers(pg,sql),admin='acme_admin',eng='acme_eng'
 const save=(owner,action,data={})=>h.saveOperation(owner,{site:'501',owner,action,...data})
 await assert.rejects(save('htn_admin','item'),/FORBIDDEN/)
 assert.equal((await h.operations(eng)).sites.length,0)
 await sql`insert into assignments (site_id,user_id,start_date,end_date) values (501,'acme_eng',current_date-2,current_date+2)`
 await save(admin,'project',{client:'Example',phase:'installation',project_status:'in_progress',priority:'high'})
 await save(admin,'item',{description:'Cable',unit:'m',ordered:'100',delivered:'90',weight:'2'})
 const item=(await h.operations(eng)).items[0]
 const change={id:String(item.id),revision:'1',installed:'77',tested:'20'}
 await assert.rejects(save(eng,'quantity',{...change,ordered:'200'}),/FORBIDDEN/)
 await assert.rejects(save(eng,'quantity',{...change,installed:'91'}))
 await save(eng,'quantity',change)
 await assert.rejects(save(eng,'quantity',change),/STALE/)
 await save(admin,'order',{assignee_id:eng,title:'Test cable',priority:'high'})
 await save(eng,'task',{id:'1',previous:'open',status:'done',completion_notes:'Passed'})
 const photo='data:image/jpeg;base64,/9j/4AAQSkZJRgAB'
 await save(eng,'block',{title:'Access',category:'access',responsible:'Owner',priority:'high',photo})
 await save(eng,'expense',{category:'fuel',amount:'32.45',description:'Internal only',event:randomUUID(),photo})
 await assert.rejects(save(eng,'reviewExpense',{id:'1',status:'approved'}),/FORBIDDEN/)
 await save(admin,'reviewExpense',{id:'1',status:'rejected',feedback:'Check receipt'})
 await save(eng,'report',{version:'0',status:'draft'})
 await save(eng,'report',{version:'1',status:'submitted',work:'Installed',photo})
 const d=await h.operations(admin),r=d.reports[0]
 assert.equal(d.expenses[0].amount,32.45)
 assert.equal(r.snapshot.items[0].installed,77)
 assert.deepEqual(r.snapshot.completed,['Test cable'])
 assert.deepEqual(r.snapshot.issues,['Access'])
 assert.ok(!JSON.stringify(r.snapshot).includes('Internal only'))
 assert.equal(await h.sitePhoto(admin,r.photo_id),photo)
 await assert.rejects(h.sitePhoto('htn_admin',r.photo_id),/FORBIDDEN/)
 await save(admin,'reviewReport',{id:String(r.id),status:'returned',feedback:'Add test'})
 await save(eng,'resolve',{id:'1',status:'resolved',resolution:'Access granted'})
 await save(eng,'report',{version:'2',status:'submitted',work:'Tested'})
 await save(admin,'reviewReport',{id:'3',status:'approved'})
 await assert.rejects(save(eng,'report',{version:'3',status:'submitted',work:'Changed'}))
 const after=await h.operations(eng)
 assert.equal(after.reports[1].snapshot.work,'Installed')
 assert.equal(after.reports[0].status,'approved')
 assert.equal((await h.operations('htn_admin')).reports.length,0)
})
