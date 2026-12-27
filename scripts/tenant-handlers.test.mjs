import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { publicKeyFingerprint, punchMessage } from "../src/lib/server/device.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import { createRequire } from "node:module";
import ts from "typescript";
import ExcelJS from "exceljs";
import { PGlite } from "@electric-sql/pglite";
import { setupTenants, toSql } from "./tenant-test-db.mjs";
import { canCreateSession } from "../src/lib/server/tenant.ts";
import { attendanceQueue } from "../src/lib/offline-queue.ts";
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
    "auth/verify.server": {
      requireUserId: async (id) => id,
      UnauthorizedError: class UnauthorizedError extends Error {
        constructor() {
          super("Unauthorized");
        }
      },
    },
    "@tanstack/react-start/server": {
      getRequest: () => ({
        headers: { get: (name) => (name === "user-agent" ? "Mozilla/5.0 (Linux; Android 14)" : null) },
      }),
    },
    "server/push": { sendWebPush: async (...args) => pushes.push(args) },
    "better-auth/crypto": {
      hashPassword: async () => "synthetic",
      verifyPassword: async ({ password }) => password === "temporary-ok" || password === "synthetic-only",
    },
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
      ...["admin", "people", "schedule", "comms", "leave", "field", "operations", "attendance-excel", "device-gate"].map(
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
      "changeWorkerState",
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
    const emptyReview = await h.submitAttendanceRequest(worker, {
      ...request,
      siteId: 501,
      reason: "",
      clientEventId: "empty-review",
    });
    assert.ok(emptyReview.id);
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
    const reversal = { checkinId: audit.checkin_id, reason: "" };
    await assert.rejects(h.reverseManualAttendance(a, reversal), /PUNCH_NOT_FOUND/);
    await h.reverseManualAttendance(b, reversal);
    assert.equal((await sql`select id from manual_attendance_audit where tenant_id=2`).length, 2);
  });
  await t.test("admins can approve a visible rejected GPS attempt", async () => {
    await sql`insert into attendance_requests (
      user_id, site_id, type, attempted_at, advisory_state, reason, device_id, client_event_id,
      status, request_kind, lat, lng, accuracy_meters, distance_meters
    ) values (
      'htn_eng', 1, 'check_in', '2026-03-10T06:05:00.000Z', 'outside', 'GPS rejected: outside radius',
      'phone', 'rej-htn-approve', 'rejected', 'rejected_punch', 30.1, 31.4, 12, 420
    )`;
    const listed = await h.listAttendanceRequests(a, { status: "rejected", requestKind: "rejected_punch" });
    const rejected = listed.rows.find((row) => row.reason === "GPS rejected: outside radius");
    assert.ok(rejected);
    assert.equal(rejected.status, "rejected");
    const approved = await h.reviewAttendanceRequest(a, { requestId: rejected.id, decision: "approve" });
    assert.equal(approved.status, "approved");
    const [row] = await sql`select status, reviewed_by from attendance_requests where id = ${rejected.id}`;
    assert.equal(row.status, "approved");
    assert.equal(row.reviewed_by, a);
    const [punch] = await sql`select user_id, type, is_manual from checkins where id = ${approved.checkinId}`;
    assert.equal(punch.user_id, "htn_eng");
    assert.equal(punch.type, "check_in");
    assert.equal(punch.is_manual, true);
    await assert.rejects(
      h.reviewAttendanceRequest(a, { requestId: rejected.id, decision: "approve" }),
      /ALREADY_REVIEWED|ALREADY_APPROVED/,
    );
  });
  await t.test("approving a missed check-out closes the live shift and clears pending review", async () => {
    const opened = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const closed = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    await sql`insert into checkins (
      user_id, site_id, type, client_event_id, device_id, lat, lng, distance_meters, status, actual_time
    ) values (
      'htn_admin', 1, 'check_in', 'admin-open-shift', 'admin-phone', 30.05, 31.33, 10, 'inside', ${opened}
    )`;
    await sql`insert into attendance_requests (
      user_id, site_id, type, attempted_at, advisory_state, reason, device_id, client_event_id,
      status, request_kind
    ) values (
      'htn_admin', 1, 'check_out', ${closed}, 'missed_punch', '', 'admin-phone', 'admin-missed-out',
      'pending', 'missed_punch'
    )`;
    const before = await h.refreshHome(a);
    assert.equal(before.isCheckedIn, true);
    assert.equal(before.pendingRequests.some((row) => row.request_kind === "missed_punch" && row.type === "check_out"), true);
    const pending = before.pendingRequests.find((row) => row.request_kind === "missed_punch");
    await h.reviewAttendanceRequest(a, { requestId: pending.id, decision: "approve" });
    const after = await h.refreshHome(a);
    assert.equal(after.isCheckedIn, false);
    assert.equal(after.pendingRequests.length, 0);
    assert.equal(after.timeline.some((row) => row.type === "check_out"), true);
    const lateAt = new Date(Date.now() - 30 * 60 * 1000);
    const late = await h.syncAttendance(a, {
      userId: a,
      tenantId: 1,
      kind: "missed_punch",
      payload: {
        siteId: 1,
        type: "check_out",
        cairoDate: after.today,
        cairoTime: new Intl.DateTimeFormat("en-GB", {
          timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
        }).format(lateAt),
        reason: "",
        deviceId: "admin-phone",
        clientEventId: "admin-late-out",
      },
    });
    assert.equal(late.outcome, "rejected");
    assert.equal(late.code, "NOT_CHECKED_IN");
  });
  await t.test("account lifecycle checks the target before touching identity tables", async () => {
    const created = await h.createWorker(b, {
      username: "synthetic",
      fullName: "Fixture",
    });
    const { userId } = created;
    assert.equal(created.temporaryPassword.length >= 8, true);
    await assert.rejects(h.setWorkerRole(b, { userId: b, role: "employee" }), /cannot demote yourself/);
    await assert.rejects(
      h.resetWorkerPassword(a, { userId, newPassword: "synthetic-only" }),
      /WORKER_NOT_FOUND/,
    );
    await assert.rejects(h.deleteWorker(a, { userId, force: true }), /ACCOUNT_DELETION_DISABLED/);
    assert.equal((await sql`select id from "user" where id=${userId}`).length, 1);
    await h.resetWorkerPassword(b, { userId });
    const { user } = await h.workerDetail(b, { userId });
    await h.changeWorkerState(b, {
      userId, action: "suspend", expectedState: "active", expectedVersion: user.token_version,
    });
    await assert.rejects(h.refreshHome(userId));
    await assert.rejects(h.deleteWorker(b, { userId }), /ACCOUNT_DELETION_DISABLED/);
    assert.equal((await sql`select id from "user" where id=${userId}`).length, 1);
    assert.equal((await sql`select id from "account" where "userId"=${userId}`).length, 1);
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

// F01 exercises the actual SQL handlers without running migrations. These
// temporary tables omit tenant triggers so the handlers must enforce scope.
async function workspaceFixture(t) {
  const pg = new PGlite();
  t.after(() => pg.close());
  await pg.exec(`
    create temporary table organizations (id int primary key, status text, max_gps_accuracy_m int);
    create temporary table profiles (
      user_id text primary key, tenant_id int, full_name text, role text, active boolean,
      must_change_password boolean not null default false
    );
    create temporary table sites (
      id int primary key, tenant_id int, name text, address text, active boolean, lat float8, lng float8,
      client text, priority text, phase text, project_status text, target_date date
    );
    create temporary table assignments (
      tenant_id int, user_id text, site_id int, status text, start_date date, end_date date
    );
    create temporary table checkins (
      id serial primary key, tenant_id int, user_id text, site_id int, type text,
      is_reversed boolean, actual_time timestamptz
    );
    create temporary table boq_items (
      id serial primary key, tenant_id int, site_id int, description text, unit text,
      ordered numeric, delivered numeric, installed numeric default 0, tested numeric default 0,
      weight numeric, revision int default 1
    );
    create temporary table tasks (
      id serial primary key, tenant_id int, site_id int, assignee_id text, title text,
      zone text, description text, priority text, due_date date, created_by text,
      status text default 'open', updated_at timestamptz, completed_at timestamptz, completion_notes text
    );
    create temporary table evidence_photos (
      id serial primary key, tenant_id int, user_id text, purpose text, task_id int, report_id int,
      site_id int, sha256 text, mime_type text, byte_size int, data_url text, lat float8, lng float8,
      accuracy_meters float8, distance_to_site_meters float8, captured_at timestamptz,
      client_meta jsonb, received_at timestamptz default now()
    );
    create temporary table expenses (
      id serial primary key, tenant_id int, site_id int, user_id text, category text,
      description text, amount_minor bigint, currency text default 'EGP', spent_on date,
      receipt_photo_id int, client_event_id text, status text default 'submitted',
      reviewed_by text, reviewed_at timestamptz, review_note text
    );
    create temporary table site_reports (
      id serial primary key, tenant_id int, site_id int, user_id text, day date, version int,
      status text, snapshot jsonb, photo_id int, reviewed_by text, reviewed_at timestamptz, feedback text
    );
    create temporary table site_blockers (
      id serial primary key, tenant_id int, site_id int, user_id text, title text, description text,
      category text, responsible text, priority text, raised_on date, expected date, affected text,
      photo_id int, status text default 'open', resolution text
    );
    create temporary table activity_logs (
      id serial primary key, tenant_id int, user_id text, kind text, detail text,
      created_at timestamptz default now()
    );
    create temporary table notifications (id serial primary key, user_id text, title text, body text, kind text);

    insert into organizations values (1, 'active', 150), (2, 'active', 150);
    insert into profiles values
      ('atlas_admin', 1, 'Atlas Admin', 'admin', true),
      ('atlas_worker', 1, 'Atlas Engineer', 'employee', true),
      ('delta_admin', 2, 'Delta Admin', 'admin', true),
      ('delta_worker', 2, 'Delta Engineer', 'employee', true);
    insert into sites (id, tenant_id, name, active, lat, lng) values
      (101, 1, 'Atlas', true, 30.1, 31.1), (202, 2, 'Delta', true, 30.2, 31.2);
    insert into assignments values
      (1, 'atlas_worker', 101, 'published', current_date - 1, current_date + 1),
      (2, 'delta_worker', 202, 'published', current_date - 1, current_date + 1);
  `);
  const sql = toSql(pg);
  const h = handlers(pg, sql);
  const companies = [
    { tenant: 1, site: 101, name: "Atlas", admin: "atlas_admin", worker: "atlas_worker", amount: "17.25" },
    { tenant: 2, site: 202, name: "Delta", admin: "delta_admin", worker: "delta_worker", amount: "42.50" },
  ];
  for (const company of companies) {
    const { site, name, admin, worker, amount } = company;
    const save = (owner, action, fields) => h.saveOperation(owner, { owner, action, site: String(site), ...fields });
    const bytes = Buffer.concat([Buffer.from([255, 216, 255]), Buffer.from(name)]);
    const photo = "data:image/jpeg;base64," + bytes.toString("base64");
    await save(admin, "item", {
      description: name + " cable", unit: "m", ordered: "10", delivered: "8", weight: "1",
    });
    await save(admin, "order", { assignee_id: worker, title: name + " inspection", priority: "normal" });
    await save(worker, "block", { title: name + " access", category: "access", responsible: name, priority: "high" });
    await save(worker, "expense", {
      amount, category: "fuel", description: name + " fuel", event: randomUUID(), photo,
    });
    await save(worker, "report", { version: "0", status: "submitted", work: name + " installation", photo });
    company.photo = photo;
  }
  // Reproduce the tenant attribution normally supplied by the audit trigger.
  await sql`update activity_logs a set tenant_id = p.tenant_id from profiles p where a.user_id = p.user_id`;
  for (const company of companies) company.records = await h.operations(company.admin);
  return { sql, h, companies };
}

test("F01 workspace isolation with both organizations populated", async (t) => {
  const { h, sql, companies } = await workspaceFixture(t);
  const snapshot = async () => {
    const tables = [
      "organizations", "profiles", "sites", "assignments", "checkins", "boq_items", "tasks",
      "site_blockers", "site_reports", "expenses", "evidence_photos", "activity_logs", "notifications",
    ];
    const rows = await Promise.all(
      tables.map((table) => sql.query("select * from " + table + " order by 1, 2, 3", [])),
    );
    return { rows, pushes: [...h.pushes] };
  };
  const denied = async (call, reason) => {
    const before = await snapshot();
    await assert.rejects(call, reason);
    assert.deepEqual(await snapshot(), before, "Denied request changed records, audit or delivery");
  };

  for (const local of companies) {
    const foreign = companies.find((company) => company !== local);
    const { admin, worker, name, site } = local;
    const other = foreign.records;
    const save = (owner, action, fields) =>
      h.saveOperation(owner, { owner, action, site: String(site), ...fields });

    await t.test(name + " reads only its own workspace and evidence", async () => {
      for (const user of [admin, worker]) {
        const view = await h.operations(user);
        assert.equal(view.admin, user === admin);
        assert.deepEqual(view.sites.map((s) => s.id), [site]);
        assert.deepEqual(view.team.map((person) => person.user_id), [worker]);
        assert.deepEqual(view.items.map((item) => item.description), [name + " cable"]);
        assert.deepEqual(view.orders.map((task) => task.title), [name + " inspection"]);
        assert.deepEqual(view.blocks.map((block) => block.title), [name + " access"]);
        assert.deepEqual(view.reports.map((report) => report.snapshot.work), [name + " installation"]);
        assert.deepEqual(view.reports[0].snapshot.team, view.team);
        assert.deepEqual(view.reports[0].snapshot.items, view.items);
        assert.deepEqual(view.reports[0].snapshot.issues, [name + " access"]);
        assert.deepEqual(view.expenses.map((expense) => expense.amount), [Number(local.amount)]);
        assert.equal(view.photos.length, 2);
        assert.equal(view.activity.length, user === admin ? 5 : 0);
        assert.ok(!JSON.stringify(view).toLowerCase().includes(foreign.name.toLowerCase()));
        for (const photo of view.photos) assert.equal(await h.sitePhoto(user, photo.id), local.photo);
        for (const photo of other.photos) await denied(() => h.sitePhoto(user, photo.id), /FORBIDDEN/);
      }
    });

    await t.test(name + " rejects foreign sites, workers and record IDs without side effects", async () => {
      await denied(() => save(admin, "project", {
        site: String(foreign.site), phase: "installation", project_status: "in_progress", priority: "normal",
      }), /FORBIDDEN/);
      await denied(() => save(worker, "expense", {
        site: String(foreign.site), amount: "1.00", category: "fuel", description: "Foreign site",
        photo: local.photo, event: randomUUID(),
      }), /FORBIDDEN/);
      await denied(() => save(admin, "order", {
        assignee_id: foreign.worker, title: "Foreign assignment", priority: "normal",
      }), /STALE/);
      await denied(() => save(worker, "task", {
        owner: foreign.worker, id: String(local.records.orders[0].id), previous: "open", status: "done",
      }), /FORBIDDEN/);
      for (const user of [admin, worker]) {
        await denied(() => save(user, "task", {
          id: String(other.orders[0].id), previous: "open", status: "done", photo: local.photo,
        }), /STALE/);
        await denied(() => save(user, "quantity", {
          id: String(other.items[0].id), revision: "1", installed: "4", tested: "1",
          ...(user === admin && { ordered: "10", delivered: "8", weight: "1" }),
        }), /STALE/);
        await denied(() => save(user, "resolve", {
          id: String(other.blocks[0].id), status: "resolved", resolution: "Closed",
        }), /STALE/);
      }
      for (const [action, record] of [["reviewReport", other.reports[0]], ["reviewExpense", other.expenses[0]]]) {
        await denied(() => save(admin, action, { id: String(record.id), status: "approved" }), /STALE/);
      }
      await denied(() => save(worker, "reviewExpense", {
        id: String(local.records.expenses[0].id), status: "approved",
      }), /FORBIDDEN/);
    });
  }

  for (const local of companies) {
    const foreign = companies.find((company) => company !== local);
    await t.test(local.name + " permits local changes and rejects stale revisions", async () => {
      const before = await h.operations(foreign.admin);
      const update = {
        owner: local.worker, site: String(local.site), action: "quantity",
        id: String(local.records.items[0].id), revision: "1", installed: "4", tested: "1",
      };
      assert.equal(await h.saveOperation(local.worker, update), true);
      const [item] = (await h.operations(local.worker)).items;
      assert.deepEqual([item.installed, item.tested, item.revision], [4, 1, 2]);
      await denied(() => h.saveOperation(local.worker, update), /STALE/);
      assert.deepEqual(await h.operations(foreign.admin), before);
    });
  }

  await t.test("inactive workers and suspended organizations lose workspace and photo access", async () => {
    const [first, second] = companies;
    await sql`update profiles set active = false where user_id = ${first.worker}`;
    await sql`update organizations set status = 'suspended' where id = ${second.tenant}`;
    for (const company of companies) {
      const users = company === first ? [first.worker] : [second.worker, second.admin];
      for (const user of users) {
        await denied(() => h.operations(user), /Unauthorized/);
        await denied(() => h.sitePhoto(user, company.records.photos[0].id), /Unauthorized/);
        await denied(() => h.saveOperation(user, {
          owner: user, action: "task", site: String(company.site), id: String(company.records.orders[0].id),
          previous: "open", status: "done",
        }), /Unauthorized/);
      }
    }
    assert.equal((await h.operations(first.admin)).sites.length, 1);
  });
});

test("F01.1 lifecycle preserves identity and work across both organizations", async (t) => {
  const { pg, sql } = await setupTenants();
  t.after(() => pg.close());
  const h = handlers(pg, sql);
  const cases = [
    { admin: "htn_admin", other: "acme_admin", tenant: 1, site: 1 },
    { admin: "acme_admin", other: "htn_admin", tenant: 2, site: 501 },
  ];
  const create = async (admin, pendingApproval = false) => {
    const username = randomUUID();
    const { userId } = await h.createWorker(admin, {
      username, fullName: username, pendingApproval,
    });
    await sql`update profiles set must_change_password=false where user_id=${userId}`;
    return userId;
  };
  const request = async (admin, userId, action) => {
    const { user } = await h.workerDetail(admin, { userId });
    return { userId, action, expectedState: user.account_state, expectedVersion: user.token_version };
  };
  const change = async (admin, userId, action) =>
    h.changeWorkerState(admin, await request(admin, userId, action));
  const session = async (userId) => {
    const id = randomUUID();
    await sql`insert into "session" (id, "userId", token, "updatedAt", "expiresAt")
      values (${id}, ${userId}, ${id}, now(), now() + interval '1 day')`;
  };
  const retained = async (userId) => ({
    identity: await sql`select id,email from "user" where id=${userId}`,
    credential: await sql`select id,password from "account" where "userId"=${userId}`,
    punches: await sql`select * from checkins where user_id=${userId} order by id`,
    reports: await sql`select * from reports where user_id=${userId}`,
    daily: await sql`select * from site_reports where user_id=${userId}`,
    expenses: await sql`select * from expenses where user_id=${userId}`,
    evidence: await sql`select * from evidence_photos where user_id=${userId} order by id`,
    assignments: await sql`select * from assignments where user_id=${userId}`,
    devices: await sql`select device_id, device_public_key, pending_device_id, device_approved
      from profiles where user_id=${userId}`,
  });

  for (const { admin, other, tenant, site } of cases) {
    await t.test("registration decisions and disabled access for tenant " + tenant, async () => {
      const pending = await create(admin, true);
      const rejected = await create(admin, true);
      const inactive = (await h.listWorkers(admin, { includeInactive: true })).rows;
      assert.equal(inactive.find((row) => row.user_id === pending).account_state, "pending");
      assert.ok(!(await h.listWorkers(admin, { includeInactive: false })).rows.some((row) => row.user_id === pending));
      assert.equal(await canCreateSession(sql, pending), false);
      await assert.rejects(h.bootstrap(pending), /ACCOUNT_DEACTIVATED/);
      const queue = (await h.listFlagged(admin)).pendingPeople;
      assert.ok(queue.some((row) => row.user_id === pending));
      assert.ok(!queue.some((row) => row.user_id === "acme_gone"));
      const approve = await request(admin, pending, "approve");
      await assert.rejects(h.changeWorkerState(other, approve), /WORKER_NOT_FOUND/);
      await assert.rejects(h.changeWorkerState(pending, approve), /Unauthorized/);
      await session(rejected);
      const before = await retained(rejected);
      await change(admin, rejected, "reject");
      assert.deepEqual(await retained(rejected), before);
      assert.equal(await canCreateSession(sql, rejected), false);
      assert.deepEqual(await sql`select id from "session" where "userId"=${rejected}`, []);
      await assert.rejects(change(admin, rejected, "approve"), /INVALID_ACCOUNT_TRANSITION/);
      await h.changeWorkerState(admin, approve);
      assert.equal(await canCreateSession(sql, pending), true);
      await assert.rejects(h.changeWorkerState(admin, approve), /ACCOUNT_STATE_CHANGED/);
      assert.ok(!(await h.listFlagged(admin)).pendingPeople.some((row) => [pending, rejected].includes(row.user_id)));
      for (const action of ["suspend", "archive"]) {
        await assert.rejects(change(admin, admin, action), /SELF_ACCOUNT_ACTION/);
      }
      await assert.rejects(h.setWorkerRole(admin, { userId: admin, role: "employee" }), /cannot demote yourself/);
      await assert.rejects(h.changeWorkerState(pending, await request(admin, rejected, "approve")), /FORBIDDEN/);
      const [count] = await sql`select count(*)::int as n from profiles
        where tenant_id=${tenant} and active and role='admin'`;
      assert.equal(count.n, 1);
      await assert.rejects(h.saveAssignment(admin, {
        siteId: site, userId: rejected, startDate: "2026-03-01", endDate: "2026-03-01",
      }), /EMPLOYEE_INACTIVE/);
    });

    await t.test("suspension, archive and restoration for tenant " + tenant, async () => {
      const userId = await create(admin);
      const empty = await create(admin);
      const save = (action, fields) => h.saveOperation(userId, { owner: userId, site: String(site), action, ...fields });
      await sql`update profiles set device_id='phone', pending_device_id='next-phone' where user_id=${userId}`;
      await sql`insert into assignments (site_id,user_id,start_date,end_date)
        values (${site},${userId},current_date-1,current_date+1)`;
      await sql`insert into reports (user_id,site_id,title,body) values (${userId},${site},'Field','Retain')`;
      await sql`insert into checkins (user_id,site_id,type,client_event_id,device_id,lat,lng,distance_meters,status,actual_time)
        values (${userId},${site},'check_in','start','phone',30,31,0,'inside','2026-03-10 08:00+02'),
               (${userId},${site},'check_out','end','phone',30,31,0,'inside','2026-03-10 16:00+02')`;
      const photo = "data:image/jpeg;base64,/9j/4AAQSkZJRgAB";
      await save("report", { version: "0", status: "submitted", work: "Retain", photo });
      await save("expense", { category: "fuel", amount: "50.00", description: "Retain", event: randomUUID(), photo });
      const before = await retained(userId);
      assert.equal(before.evidence.length, 2);
      const range = { from: "2026-03-10", to: "2026-03-10" };
      const payroll = await h.exportPayrollCsv(admin, range);
      const audit = () => sql`select * from activity_logs order by id`;
      const originalAudit = await audit();
      const pushes = h.pushes.length;
      for (const target of [empty, userId]) {
        for (const force of [false, true]) {
          await assert.rejects(h.deleteWorker(admin, { userId: target, force }), /ACCOUNT_DELETION_DISABLED/);
        }
        await assert.rejects(h.setWorkerActive(admin, { userId: target, active: false }), /ACCOUNT_ACTION_RETIRED/);
      }
      assert.deepEqual(await audit(), originalAudit);
      assert.equal(h.pushes.length, pushes);
      await session(userId);
      const suspend = { ...await request(admin, userId, "suspend"), reason: "temporary_absence" };
      await assert.rejects(h.changeWorkerState(admin, { ...suspend, reason: "invalid" }), /INVALID_ACCOUNT_REASON/);
      await assert.rejects(h.changeWorkerState(other, suspend), /WORKER_NOT_FOUND/);
      await assert.rejects(h.changeWorkerState(userId, suspend), /FORBIDDEN/);
      await h.changeWorkerState(admin, suspend);
      assert.deepEqual(await sql`select id from "session" where "userId"=${userId}`, []);
      assert.equal(await canCreateSession(sql, userId), false);
      await assert.rejects(h.refreshHome(userId), /Unauthorized/);
      await assert.rejects(h.bootstrap(userId), /ACCOUNT_DEACTIVATED/);
      await assert.rejects(h.setWorkerActive(admin, { userId, active: true }), /ACCOUNT_ACTION_RETIRED/);
      await assert.rejects(h.changeWorkerState(admin, suspend), /ACCOUNT_STATE_CHANGED/);
      assert.ok(!(await h.listFlagged(admin)).pendingPeople.some((row) => row.user_id === userId));
      assert.deepEqual(await h.exportPayrollCsv(admin, range), payroll);

      const owner = { userId, tenantId: tenant };
      const rows = new Map();
      const queue = attendanceQueue(async (key, edit) => {
        const id = JSON.stringify([key.tenantId, key.userId]);
        const [next, result] = edit(rows.get(id));
        rows.set(id, next);
        return result;
      });
      const attempt = { ...owner, kind: "punch", payload: { type: "check_in", siteId: site, clientEventId: randomUUID() } };
      await queue.save(attempt);
      await queue.sync(owner, (data) => h.syncAttendance(userId, data));
      assert.equal((await queue.read(owner)).receipt.code, "SESSION");
      assert.equal(await queue.acknowledge(owner, attempt.payload.clientEventId), false);
      assert.equal(await queue.read({ ...owner, userId: empty }), undefined);
      assert.equal((await h.syncAttendance(empty, attempt)).code, "SESSION");

      await change(admin, userId, "archive");
      assert.equal(await canCreateSession(sql, userId), false);
      await assert.rejects(h.refreshHome(userId), /Unauthorized/);
      const archived = await h.workerDetail(admin, { userId });
      assert.equal(archived.user.account_state, "archived");
      assert.equal(archived.tasks.length, 1);
      const dates = { startDate: range.from, endDate: range.to };
      await assert.rejects(h.saveAssignment(admin, { userId, siteId: site, ...dates }), /EMPLOYEE_INACTIVE/);
      await assert.rejects(h.upsertAssignment(admin, { userId, siteId: site, ...dates }), /EMPLOYEE_INACTIVE/);
      await assert.rejects(h.bulkAssignSite(admin, { siteId: site, userIds: [userId], date: range.from }), /EMPLOYEE_INACTIVE/);
      await assert.rejects(change(admin, userId, "reinstate"), /INVALID_ACCOUNT_TRANSITION/);
      await change(admin, userId, "restore");
      assert.equal(await canCreateSession(sql, userId), false);
      assert.equal((await h.workerDetail(admin, { userId })).user.account_state, "review");
      await assert.rejects(h.refreshHome(userId), /Unauthorized/);
      await change(admin, userId, "reinstate");
      assert.equal(await canCreateSession(sql, userId), true);
      await assert.rejects(h.changeWorkerState(admin, suspend), /ACCOUNT_STATE_CHANGED/);
      assert.deepEqual((await queue.read(owner)).attempt, attempt);
      assert.deepEqual(await retained(userId), before);
      assert.deepEqual(await h.exportPayrollCsv(admin, range), payroll);
      assert.equal(h.pushes.length, pushes);
      const events = await audit();
      assert.deepEqual(events.slice(0, originalAudit.length), originalAudit);
      const decisions = events.slice(originalAudit.length);
      assert.deepEqual(decisions.map((event) => JSON.parse(event.detail).action), ["suspend", "archive", "restore", "reinstate"]);
      assert.equal(JSON.parse(decisions[0].detail).reason, "temporary_absence");
      for (const event of decisions) {
        const detail = JSON.parse(event.detail);
        assert.equal(event.user_id, admin);
        assert.equal(event.tenant_id, tenant);
        assert.equal(event.kind, "account_lifecycle");
        assert.equal(detail.target, userId);
        assert.ok(event.created_at && detail.previous && detail.next && detail.reason);
      }
    });
  }
  await t.test("competing administrators cannot suspend both active administrators", async () => {
    const caller = "htn_admin";
    const peer = await create(caller);
    await sql`update profiles set role='admin' where user_id=${peer}`;
    const suspendPeer = await request(caller, peer, "suspend");
    const suspendCaller = await request(peer, caller, "suspend");
    const results = await Promise.allSettled([
      h.changeWorkerState(caller, suspendPeer),
      h.changeWorkerState(peer, suspendCaller),
    ]);
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    const active = await sql`select user_id from profiles where tenant_id=1 and role='admin' and active`;
    assert.equal(active.length, 1);
    const survivor = active[0].user_id;
    await assert.rejects(change(survivor, survivor, "archive"), /SELF_ACCOUNT_ACTION/);
    await assert.rejects(h.setWorkerRole(survivor, { userId: survivor, role: "employee" }), /cannot demote yourself/);
    assert.equal((await sql`select user_id from profiles where tenant_id=1 and role='admin' and active`).length, 1);
  });

  await t.test("failed audit rolls back state and session changes", async () => {
    const admin = "acme_admin";
    const userId = await create(admin);
    await session(userId);
    const before = await request(admin, userId, "suspend");
    await pg.exec("alter table activity_logs add check (kind <> 'account_lifecycle') not valid");
    await assert.rejects(h.changeWorkerState(admin, before), { code: "23514" });
    assert.deepEqual(await request(admin, userId, "suspend"), before);
    assert.equal((await sql`select id from "session" where "userId"=${userId}`).length, 1);
  });
});

test("F01.2 recovery issues a temporary password and blocks chosen secrets", async (t) => {
  const { pg, sql } = await setupTenants();
  t.after(() => pg.close());
  const h = handlers(pg, sql);
  await assert.rejects(
    h.createWorker("htn_admin", { username: "chosen", fullName: "Chosen", password: "synthetic-only" }),
    /PASSWORD_NOT_ACCEPTED/,
  );
  await sql`insert into profiles (user_id, full_name, role, active, tenant_id)
    values ('htn_admin2', 'HTN Admin Two', 'admin', true, 1)`;
  const boss = await h.createWorker("htn_admin", { username: "boss", fullName: "Boss", role: "admin" });
  assert.equal(boss.temporaryPassword.length >= 8, true);
  assert.equal((await sql`select role from profiles where user_id=${boss.userId}`)[0].role, "employee");
  await assert.rejects(h.decidePrivilegeRequest("htn_admin", { requestId: boss.privilegeRequestId, decision: "approved" }), /SELF_APPROVAL/);
  await h.decidePrivilegeRequest("htn_admin2", { requestId: boss.privilegeRequestId, decision: "approved" });
  assert.equal((await sql`select role, must_change_password from profiles where user_id=${boss.userId}`)[0].role, "admin");
  await assert.rejects(h.resetWorkerPassword("htn_admin", { userId: boss.userId }), /PRIVILEGED_ACCOUNT_RESET/);
  const created = await h.createWorker("htn_admin", { username: "recover-me", fullName: "Recover Me" });
  assert.equal(created.temporaryPassword.length >= 8, true);
  assert.equal(
    (await sql`select must_change_password from profiles where user_id=${created.userId}`)[0].must_change_password,
    true,
  );
  await assert.rejects(h.refreshHome(created.userId), /PASSWORD_CHANGE_REQUIRED/);
  assert.equal((await h.enforceMobileLogin(created.userId)).ok, true);
  await assert.rejects(
    h.resetWorkerPassword("htn_admin", { userId: created.userId, newPassword: "synthetic-only" }),
    /PASSWORD_NOT_ACCEPTED/,
  );
  await assert.rejects(h.resetWorkerPassword("htn_admin", { userId: "htn_admin" }), /PRIVILEGED_ACCOUNT_RESET/);
  await assert.rejects(h.resetWorkerPassword("acme_admin", { userId: created.userId }), /WORKER_NOT_FOUND/);
  const issued = await h.resetWorkerPassword("htn_admin", { userId: created.userId });
  assert.equal(issued.temporaryPassword.length >= 8, true);
  const audits = await sql`select kind, detail from activity_logs where kind in ('create_user','reset_password','password_changed')`;
  assert.equal(JSON.stringify(audits).includes(issued.temporaryPassword), false);
  await assert.rejects(
    h.changeOwnPassword(created.userId, { currentPassword: "wrong-password", newPassword: "permanent-ok" }),
    /PASSWORD_MISMATCH/,
  );
  await h.changeOwnPassword(created.userId, { currentPassword: "temporary-ok", newPassword: "permanent-ok" });
  assert.equal(
    (await sql`select must_change_password from profiles where user_id=${created.userId}`)[0].must_change_password,
    false,
  );
  assert.equal((await h.refreshHome(created.userId)).me.user_id, created.userId);
  await t.test("foreign denial leaves credentials unchanged", async () => {
    const before = await sql`select password from "account" where "userId"=${created.userId}`;
    await assert.rejects(h.resetWorkerPassword("acme_admin", { userId: created.userId }), /WORKER_NOT_FOUND/);
    assert.deepEqual(await sql`select password from "account" where "userId"=${created.userId}`, before);
  });
});

test("F01.3 admins can grant roles and still cannot approve their own requests", async (t) => {
  const { pg, sql } = await setupTenants();
  t.after(() => pg.close());
  const h = handlers(pg, sql);
  const created = await h.createWorker("htn_admin", { username: "grant-me", fullName: "Grant Me" });
  await sql`update profiles set must_change_password=false where user_id=${created.userId}`;
  await sql`insert into profiles (user_id, full_name, role, active, tenant_id)
    values ('htn_admin2', 'HTN Admin Two', 'admin', true, 1)`;
  const pending = await h.setWorkerRole("htn_admin", { userId: created.userId, role: "ceo" });
  assert.equal(pending.pending, true);
  assert.equal((await sql`select role from profiles where user_id=${created.userId}`)[0].role, "employee");
  await assert.rejects(h.decidePrivilegeRequest("htn_admin", { requestId: pending.privilegeRequestId, decision: "approved" }), /SELF_APPROVAL/);
  await h.decidePrivilegeRequest("htn_admin2", { requestId: pending.privilegeRequestId, decision: "approved" });
  assert.equal((await sql`select role from profiles where user_id=${created.userId}`)[0].role, "ceo");
  await assert.rejects(h.setWorkerRole("acme_admin", { userId: created.userId, role: "admin" }), /WORKER_NOT_FOUND/);
  await h.setWorkerRole("htn_admin", { userId: created.userId, role: "employee" });
  assert.equal((await sql`select role from profiles where user_id=${created.userId}`)[0].role, "employee");
  await h.setWorkerRole("htn_admin", { userId: created.userId, role: "manager" });
  assert.equal((await sql`select role from profiles where user_id=${created.userId}`)[0].role, "manager");
  await h.setWorkerRole("htn_admin", { userId: created.userId, role: "senior" });
  assert.equal((await sql`select role from profiles where user_id=${created.userId}`)[0].role, "senior");

  await sql`insert into leave_requests(user_id,kind,start_date,end_date,status) values ('htn_admin','annual','2026-03-11','2026-03-11','pending')`;
  const [ownLeave] = await sql`select id, status from leave_requests where user_id='htn_admin' and start_date='2026-03-11'`;
  await assert.rejects(h.reviewLeave("htn_admin", { id: ownLeave.id, status: "approved" }), /SELF_APPROVAL/);
  assert.equal((await sql`select status from leave_requests where id=${ownLeave.id}`)[0].status, "pending");

  await sql`insert into leave_requests(user_id,kind,start_date,end_date,status) values (${created.userId},'annual','2026-03-12','2026-03-12','pending')`;
  const [workerLeave] = await sql`select id from leave_requests where user_id=${created.userId}`;
  await h.reviewLeave("htn_admin", { id: workerLeave.id, status: "approved" });
  assert.equal((await sql`select status from leave_requests where id=${workerLeave.id}`)[0].status, "approved");
  await assert.rejects(h.reviewLeave("htn_admin", { id: workerLeave.id, status: "denied" }), /Not found/);
});

test("CEO can read company records and cannot write", async (t) => {
  const { pg, sql } = await setupTenants();
  t.after(() => pg.close());
  const h = handlers(pg, sql);
  await sql`insert into profiles (user_id, full_name, role, active, tenant_id)
    values ('htn_ceo', 'HTN CEO', 'ceo', true, 1)`;
  assert.equal((await h.listWorkers("htn_ceo")).total, 3);
  assert.equal((await h.adminOverview("htn_ceo")).flagged >= 0, true);
  await h.adminListLeave("htn_ceo");
  await h.liveMap("htn_ceo");
  await h.exportPayrollCsv("htn_ceo", { from: "2026-03-10", to: "2026-03-10" });
  const listed = await h.listWorkers("htn_ceo", { q: "Acme" });
  assert.equal(JSON.stringify(listed).includes("Acme"), false);
  await assert.rejects(h.createWorker("htn_ceo", { username: "nope", fullName: "Nope" }), /FORBIDDEN/);
  await assert.rejects(h.setWorkerRole("htn_ceo", { userId: "htn_eng", role: "admin" }), /FORBIDDEN/);
  await assert.rejects(h.reviewLeave("htn_ceo", { id: 1, status: "approved" }), /FORBIDDEN/);
  await assert.rejects(h.listWorkers("htn_eng"), /FORBIDDEN/);
  assert.equal((await h.enforceMobileLogin("htn_ceo")).role, "ceo");
  const ops = await h.operations("htn_ceo");
  assert.equal(ops.seeAll, true);
  assert.equal(ops.admin, false);
  assert.ok(ops.sites.length > 0);
  await assert.rejects(
    h.saveOperation("htn_ceo", {
      owner: "htn_ceo",
      site: String(ops.sites[0].id),
      action: "block",
      title: "CEO write",
      responsible: "Owner",
      category: "other",
      priority: "normal",
    }),
    /FORBIDDEN/,
  );
  await assert.rejects(
    h.checkInOut("htn_ceo", {
      siteId: ops.sites[0].id,
      lat: 30,
      lng: 31,
      deviceId: "ceo-phone",
      type: "check_in",
      clientEventId: randomUUID(),
    }),
    /FORBIDDEN/,
  );
});
