import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pendingMigrations } from "./migration-plan.mjs";
import { toSql } from "./tenant-test-db.mjs";
import { provisionOrganization } from "../src/lib/server/provision.server.ts";
import { requireActor } from "../src/lib/server/tenant.ts";
import { bootstrapLocalAdmin } from "../src/lib/server/access.ts";

test("populated upgrade, interrupted migration, retry and snapshot restore", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const dir = new URL("../migrations/", import.meta.url);
  const files = readdirSync(dir);
  await pg.exec("create table _migrations (name text primary key)");
  async function applyThrough(last, interrupt = false) {
    const done = (await pg.query("select name from _migrations")).rows.map((r) => r.name);
    const next = pendingMigrations(files, done).filter(
      ({ name }) => Number(name.slice(0, 4)) <= last,
    );
    for (const { name } of next) {
      await pg.transaction(async (tx) => {
        await tx.exec(readFileSync(new URL(name, dir), "utf8"));
        if (interrupt) throw new Error("simulate interruption");
        await tx.query("insert into _migrations values ($1)", [name]);
      });
    }
    return next.length;
  }
  await applyThrough(13);
  await pg.exec(`
    insert into profiles (user_id,full_name,active,role) values ('original','Original',true,'admin');
    insert into activity_logs (user_id,kind) values ('original','login'),('removed','login');
    insert into daily_report_log (report_date,status) values ('2026-03-10','sent');
    insert into reports (user_id,site_id,title,body) values ('original',1,'legacy','retained');
    insert into surveys (title,body) values ('legacy','survey');
    insert into survey_answers (survey_id,user_id,answer) values (1,'original','yes');
  `);
  const snapshot = await pg.dumpDataDir();
  await applyThrough(16);
  await assert.rejects(applyThrough(17, true), /simulate interruption/);
  const sql = toSql(pg);
  assert.deepEqual(await sql`select tenant_id,status from daily_report_log`, [
    { tenant_id: 1, status: "sent" },
  ]);
  assert.equal(await applyThrough(17), 1);
  assert.equal(await applyThrough(17), 0);
  assert.deepEqual(await sql`select tenant_id,body from reports`, [
    { tenant_id: 1, body: "retained" },
  ]);
  assert.deepEqual(await sql`select tenant_id from activity_logs order by id`, [
    { tenant_id: 1 },
    { tenant_id: null },
  ]);
  assert.deepEqual(await sql`select tenant_id from survey_answers`, [{ tenant_id: 1 }]);
  await applyThrough(18);
  await pg.exec(`
    insert into profiles (user_id,full_name,active) values
      ('inactive-empty','Inactive',false), ('inactive-history','Inactive',false);
    insert into checkins (user_id,site_id,type,client_event_id,device_id,lat,lng,distance_meters,status)
      values ('inactive-history',1,'check_in','legacy-punch','legacy-phone',30,31,0,'inside');
  `);
  await assert.rejects(applyThrough(19, true), /simulate interruption/);
  assert.equal(await applyThrough(19), 1);
  assert.equal(await applyThrough(19), 0);
  assert.deepEqual(await sql`select user_id, account_state, active from profiles order by user_id`, [
    { user_id: "inactive-empty", account_state: "review", active: false },
    { user_id: "inactive-history", account_state: "review", active: false },
    { user_id: "original", account_state: "active", active: true },
  ]);
  assert.equal((await sql`select id from checkins where user_id='inactive-history'`).length, 1);
  await assert.rejects(applyThrough(20, true), /simulate interruption/);
  assert.equal(await applyThrough(20), 1);
  assert.equal(await applyThrough(20), 0);
  assert.deepEqual(await sql`select user_id, must_change_password from profiles order by user_id`, [
    { user_id: "inactive-empty", must_change_password: false },
    { user_id: "inactive-history", must_change_password: false },
    { user_id: "original", must_change_password: false },
  ]);
  assert.equal((await requireActor(sql, "original")).role, "admin");
  await assert.rejects(requireActor(sql, "inactive-empty"));
  await assert.rejects(sql`update profiles set active=true where user_id='inactive-history'`, { code: "23514" });
  await assert.rejects(applyThrough(21, true), /simulate interruption/);
  assert.equal(await applyThrough(21), 1);
  assert.equal(await applyThrough(21), 0);
  await sql`update profiles set role='ceo' where user_id='original'`;
  assert.equal((await requireActor(sql, "original")).role, "ceo");
  await assert.rejects(sql`update profiles set role='owner' where user_id='original'`, { code: "23514" });
  await sql`update profiles set role='admin' where user_id='original'`;
  await applyThrough(31);
  assert.equal((await sql`select count(*)::int as n from departments`)[0].n, 0);
  assert.equal((await sql`select count(*)::int as n from projects`)[0].n, 0);
  assert.equal((await sql`select count(*)::int as n from boards`)[0].n, 0);
  await sql`update profiles set role='manager' where user_id='original'`;
  await sql`update profiles set role='admin' where user_id='original'`;
  await applyThrough(31);
  assert.equal((await sql`select count(*)::int as n from manuals`)[0].n, 0);
  assert.equal((await sql`select count(*)::int as n from incidents`)[0].n, 0);
  await applyThrough(32);
  assert.equal((await sql`select count(*)::int as n from staffing_requests`)[0].n, 0);
  await sql`insert into manuals (tenant_id, title, product_model, custodian_id)
    values (1, 'Upgrade manual', 'UPG-1', 'original')`;
  await sql`insert into manual_revisions (tenant_id, manual_id, revision, body, approved, created_by)
    values (1, 1, 1, 'first approved', true, 'original'), (1, 1, 2, 'second approved', true, 'original')`;
  await applyThrough(33);
  assert.equal((await sql`select count(*)::int as n from privilege_requests`)[0].n, 0);
  assert.equal((await sql`select count(*)::int as n from manual_revisions where approved = true and superseded_by is null`)[0].n, 1);
  assert.equal((await sql`select revision from manual_revisions where approved = true and superseded_by is null`)[0].revision, 2);
  await applyThrough(35);
  await sql`insert into attendance_requests (user_id, site_id, type, attempted_at, reason, device_id, client_event_id, request_kind, status, tenant_id)
    values ('original', 1, 'check_in', now(), 'forgot punch', 'manual', 'upgrade-missed-1', 'missed_punch', 'pending', 1)`;
  assert.equal((await sql`select request_kind from attendance_requests where request_kind='missed_punch'`)[0].request_kind, "missed_punch");
  await sql`insert into checkins (user_id, site_id, type, client_event_id, device_id, lat, lng, distance_meters, status)
    values ('original', 1, 'check_in', 'manual-null-gps', 'manual', null, null, 0, 'inside')`;
  assert.equal((await sql`select lat, lng from checkins where client_event_id='manual-null-gps'`)[0].lat, null);
  const restored = new PGlite({ loadDataDir: snapshot });
  try {
    assert.deepEqual((await restored.query("select body from reports")).rows, [
      { body: "retained" },
    ]);
    assert.equal((await restored.query("select count(*)::int n from _migrations")).rows[0].n, 13);
  } finally {
    await restored.close();
  }
});

test("controlled provisioning and database ownership constraints", async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const dir = new URL("../migrations/", import.meta.url);
  for (const { name } of pendingMigrations(readdirSync(dir), [])) {
    await pg.exec(readFileSync(new URL(name, dir), "utf8"));
  }
  const sql = toSql(pg);
  const bootstrap = (id) => pg.transaction((tx) => bootstrapLocalAdmin(toSql(tx), id, {}));
  await bootstrap("first");
  await assert.rejects(bootstrap("second"));
  const provision = () =>
    pg.transaction((tx) =>
      provisionOrganization(toSql(tx), { name: "Second", slug: "second", adminUserId: "second" }),
    );
  await assert.rejects(provision(), /VERIFIED_IDENTITY_REQUIRED/);
  await sql`insert into "user" (id,name,email,"emailVerified") values ('second','Admin','second@example.invalid',true)`;
  const tenantId = await provision();
  assert.equal((await requireActor(sql, "second")).tenantId, tenantId);
  await assert.rejects(provision(), /ALREADY_ASSIGNED/);
  await sql`insert into site_groups(name,tenant_id) values ('Second group',${tenantId})`;
  await sql`insert into assignments (user_id,site_id,start_date,end_date) values ('first',1,current_date,current_date)`;
  await sql`insert into surveys (title,body) values ('First','Question')`;
  await sql`insert into tasks (tenant_id,title) values (1,'First')`;
  await assert.rejects(sql`update assignments set user_id='second'`, { code: "23503" });
  await assert.rejects(sql`update sites set group_id=1 where id=1`, { code: "23503" });
  await assert.rejects(
    sql`update profiles set tenant_id=1 where user_id='second'`,
    /TENANT_MISMATCH/,
  );
  await assert.rejects(
    sql`insert into survey_answers (survey_id,user_id,answer) values (1,'second','No')`,
    { code: "23503" },
  );
  await assert.rejects(
    sql`insert into evidence_photos
    (user_id,purpose,task_id,sha256,mime_type,byte_size,data_url)
    values ('second','task',1,repeat('a',64),'image/jpeg',1,'synthetic')`,
    { code: "23503" },
  );
  assert.deepEqual(await sql`select user_id from assignments`, [{ user_id: "first" }]);
});
