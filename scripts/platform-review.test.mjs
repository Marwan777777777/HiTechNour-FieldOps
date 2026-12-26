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
    ...["org-structure", "grants", "platform", "projects", "contracts", "knowledge", "people"].map(
      (name) => load("server/" + name),
    ),
  );
}

function payloadHas(value, marker) {
  return JSON.stringify(value).includes(marker);
}

test("platform review regressions across two tenants", async (t) => {
  const { pg, sql } = await setupTenants();
  t.after(() => pg.close());
  const h = handlers(pg, sql);
  const today = new Date().toISOString().slice(0, 10);

  await sql`insert into profiles (user_id, full_name, role, active, tenant_id, username, email) values
    ('htn_admin2', 'HTN Admin Two', 'admin', true, 1, 'htnadmin2', 'htnadmin2@hitechnour.local'),
    ('htn_ceo', 'HTN CEO', 'ceo', true, 1, 'htnceo', 'htnceo@hitechnour.local'),
    ('htn_pre', 'Presales Writer', 'employee', true, 1, 'presales', 'presales@hitechnour.local'),
    ('htn_inst', 'Install Reviewer', 'employee', true, 1, 'install', 'install@hitechnour.local'),
    ('htn_dual', 'Dual Role', 'employee', true, 1, 'dualrole', 'dualrole@hitechnour.local'),
    ('htn_status', 'Status Reader', 'employee', true, 1, 'statusread', 'statusread@hitechnour.local'),
    ('htn_hr', 'Staffing Reader', 'employee', true, 1, 'staffing', 'staffing@hitechnour.local'),
    ('htn_scoped', 'Scoped Installer', 'employee', true, 1, 'scopedinst', 'scopedinst@hitechnour.local'),
    ('htn_expired', 'Expired Installer', 'employee', true, 1, 'expiredinst', 'expiredinst@hitechnour.local'),
    ('htn_inactive', 'Inactive Installer', 'employee', true, 1, 'inactiveinst', 'inactiveinst@hitechnour.local'),
    ('htn_know', 'Knowledge Reviewer', 'employee', true, 1, 'knowrev', 'knowrev@hitechnour.local'),
    ('acme_pre', 'Acme Presales', 'employee', true, 2, 'acmepre', 'acmepre@acme.local'),
    ('acme_inst', 'Acme Install', 'employee', true, 2, 'acmeinst', 'acmeinst@acme.local')`;
  await sql`insert into sites (id, name, lat, lng, radius_meters, tenant_id)
    values (1, 'HQ Nasr City', 30.05, 31.33, 200, 1)
    on conflict (id) do nothing`;

  const sales = await h.createDepartment("htn_admin", { name: "Scoped desk" });
  await h.createGrant("htn_admin", { userId: "htn_pre", grantKind: "contract_presales" });
  await h.createGrant("htn_admin", { userId: "htn_inst", grantKind: "contract_installation" });
  await h.createGrant("htn_admin", { userId: "htn_dual", grantKind: "contract_presales" });
  await h.createGrant("htn_admin", { userId: "htn_dual", grantKind: "contract_installation" });
  await h.createGrant("htn_admin", { userId: "htn_status", grantKind: "contract_status_read" });
  await h.createGrant("htn_admin", { userId: "htn_hr", grantKind: "hr_staffing_read" });
  await h.createGrant("htn_admin", {
    userId: "htn_scoped", grantKind: "contract_installation", departmentId: sales.id,
  });
  await h.createGrant("htn_admin", {
    userId: "htn_expired", grantKind: "contract_installation", startsOn: "2020-01-01", endsOn: "2020-01-02",
  });
  await h.createGrant("htn_admin", { userId: "htn_inactive", grantKind: "contract_installation" });
  await sql`update profiles set active=false, account_state='suspended' where user_id='htn_inactive'`;
  await h.createGrant("htn_admin", {
    userId: "htn_know", grantKind: "knowledge_review", departmentId: sales.id,
  });
  await h.createGrant("acme_admin", { userId: "acme_pre", grantKind: "contract_presales" });
  await h.createGrant("acme_admin", { userId: "acme_inst", grantKind: "contract_installation" });

  const created = await h.createContractCase("htn_pre", {
    title: "STATUS-TITLE-ZX",
    siteId: 1,
    scope: "SCOPE-MARKER-ZX",
    prerequisites: "Power available",
    openQuestions: "Rack space",
    commercialNote: "COMMERCIAL-SECRET-ZX",
  });

  await t.test("stale review cannot decide a later submission", async () => {
    await h.submitContractCase("htn_pre", { caseId: created.id });
    await h.reviewContractCase("htn_inst", {
      caseId: created.id, decision: "returned", issues: "REVIEW-ISSUE-ZX",
      expectedRevision: 1, expectedStatus: "submitted",
    });
    await h.reviseContractCase("htn_pre", {
      caseId: created.id, scope: "SCOPE-MARKER-ZX revised", commercialNote: "COMMERCIAL-SECRET-ZX",
    });
    await h.submitContractCase("htn_pre", { caseId: created.id });
    const before = {
      reviews: (await sql`select count(*)::int as n from contract_reviews where case_id=${created.id}`)[0].n,
      audits: (await sql`select count(*)::int as n from audit_events where kind='contract_review' and target_id=${String(created.id)}`)[0].n,
      notices: (await sql`select count(*)::int as n from notifications where kind='contract'`)[0].n,
      staffing: (await sql`select count(*)::int as n from staffing_requests where case_id=${created.id}`)[0].n,
      status: (await sql`select status, current_revision from contract_cases where id=${created.id}`)[0],
    };
    await assert.rejects(
      h.reviewContractCase("htn_inst", {
        caseId: created.id, decision: "returned", issues: "stale reject",
        expectedRevision: 1, expectedStatus: "submitted",
      }),
      /STALE_REVIEW/,
    );
    const after = {
      reviews: (await sql`select count(*)::int as n from contract_reviews where case_id=${created.id}`)[0].n,
      audits: (await sql`select count(*)::int as n from audit_events where kind='contract_review' and target_id=${String(created.id)}`)[0].n,
      notices: (await sql`select count(*)::int as n from notifications where kind='contract'`)[0].n,
      staffing: (await sql`select count(*)::int as n from staffing_requests where case_id=${created.id}`)[0].n,
      status: (await sql`select status, current_revision from contract_cases where id=${created.id}`)[0],
    };
    assert.deepEqual(after, before);
    assert.equal(after.status.status, "submitted");
    assert.equal(after.status.current_revision, 2);
  });

  await t.test("identical review retry is safe and author cannot self-review", async () => {
    const dualCase = await h.createContractCase("htn_dual", {
      title: "Dual authored", siteId: 1, scope: "Dual scope", commercialNote: "COMMERCIAL-SECRET-ZX",
    });
    await h.submitContractCase("htn_dual", { caseId: dualCase.id });
    await assert.rejects(
      h.reviewContractCase("htn_dual", {
        caseId: dualCase.id, decision: "accepted", expectedRevision: 1, expectedStatus: "submitted",
      }),
      /SELF_APPROVAL/,
    );
    const first = await h.reviewContractCase("htn_inst", {
      caseId: created.id, decision: "accepted", expectedRevision: 2, expectedStatus: "submitted",
    });
    assert.equal(first.reused, false);
    const retry = await h.reviewContractCase("htn_inst", {
      caseId: created.id, decision: "accepted", expectedRevision: 2, expectedStatus: "submitted",
    });
    assert.equal(retry.reused, true);
    const reviews = await sql`select count(*)::int as n from contract_reviews where case_id=${created.id} and revision=2`;
    assert.equal(reviews[0].n, 1);
    const audits = await sql`select count(*)::int as n from audit_events
      where kind='contract_review' and target_id=${String(created.id)} and reason='accepted'`;
    assert.equal(audits[0].n, 1);
  });

  await t.test("scoped, expired and inactive grants fail closed", async () => {
    await assert.rejects(h.listContractCases("htn_scoped"), /FORBIDDEN/);
    await assert.rejects(
      h.reviewContractCase("htn_scoped", {
        caseId: created.id, decision: "accepted", expectedRevision: 2, expectedStatus: "submitted",
      }),
      /FORBIDDEN/,
    );
    await assert.rejects(h.listContractCases("htn_expired"), /FORBIDDEN/);
    await assert.rejects(h.createManual("htn_know", { title: "Nope", productModel: "X" }), /FORBIDDEN/);
    const notices = await sql`select user_id from notifications where kind='contract'`;
    assert.equal(notices.some((n) => n.user_id === "htn_scoped"), false);
    assert.equal(notices.some((n) => n.user_id === "htn_expired"), false);
    assert.equal(notices.some((n) => n.user_id === "htn_inactive"), false);
    assert.equal(notices.some((n) => n.user_id === "htn_inst"), true);
  });

  await t.test("status-only allowlist hides markers from lists, search, counts and export", async () => {
    await h.requestStaffing("htn_pre", {
      caseId: created.id, startsOn: today, endsOn: today, headcount: 2,
      skills: "STAFF-SKILL-ZX", accessRequirements: "STAFF-ACCESS-ZX",
    });
    const listed = await h.listContractCases("htn_status");
    assert.equal(listed.count, listed.cases.length);
    assert.equal(listed.revisions.length, 0);
    assert.equal(listed.reviews.length, 0);
    assert.equal(listed.staffing.length, 0);
    assert.deepEqual(Object.keys(listed.cases[0]).sort(), ["current_revision", "id", "status", "title"]);
    assert.equal(payloadHas(listed, "SCOPE-MARKER-ZX"), false);
    assert.equal(payloadHas(listed, "COMMERCIAL-SECRET-ZX"), false);
    assert.equal(payloadHas(listed, "REVIEW-ISSUE-ZX"), false);
    assert.equal(payloadHas(listed, "STAFF-SKILL-ZX"), false);
    const searchTitle = await h.searchContracts("htn_status", { q: "STATUS-TITLE-ZX" });
    assert.equal(searchTitle.count, 1);
    const searchScope = await h.searchContracts("htn_status", { q: "SCOPE-MARKER-ZX" });
    assert.equal(searchScope.count, 0);
    const searchStaff = await h.searchContracts("htn_status", { q: "STAFF-SKILL-ZX" });
    assert.equal(searchStaff.count, 0);
    await assert.rejects(h.listStaffingRequests("htn_status"), /FORBIDDEN/);
    const exported = await h.exportContracts("htn_status");
    assert.equal(exported.count, listed.count);
    assert.equal(exported.revisions.length, 0);
    assert.equal(exported.reviews.length, 0);
    assert.equal(exported.staffing.length, 0);
    assert.equal(payloadHas(exported, "SCOPE-MARKER-ZX"), false);
    assert.equal(payloadHas(exported, "STAFF-SKILL-ZX"), false);
    const hr = await h.listContractCases("htn_hr");
    assert.equal(hr.cases.every((c) => c.status === "staffing_requested"), true);
    assert.equal(hr.revisions.length, 0);
    assert.equal(payloadHas(hr, "COMMERCIAL-SECRET-ZX"), false);
    const hrExport = await h.exportContracts("htn_hr");
    assert.equal(payloadHas(hrExport, "COMMERCIAL-SECRET-ZX"), false);
    const foreign = await h.listContractCases("acme_admin");
    assert.equal(foreign.cases.some((c) => c.id === created.id), false);
    const foreignWriter = await h.listContractCases("acme_pre");
    assert.equal(foreignWriter.cases.some((c) => c.id === created.id), false);
  });

  await t.test("notifications omit commercial and scoped recipients", async () => {
    const notices = await sql`select user_id, title, body from notifications where kind='contract'`;
    assert.equal(payloadHas(notices, "COMMERCIAL-SECRET-ZX"), false);
    const hrNotice = notices.filter((n) => n.user_id === "htn_hr");
    assert.equal(hrNotice.length >= 1, true);
    assert.equal(payloadHas(hrNotice, "STAFF-SKILL-ZX"), false);
  });

  await t.test("manual publication serializes, rejects obsolete drafts and rolls back", async () => {
    const manual = await h.createManual("htn_admin", { title: "Publish guide", productModel: "PUB-CTRL" });
    const first = await h.addManualRevision("htn_admin", {
      manualId: manual.id, body: "first body", approve: true,
    });
    const draftA = await h.addManualRevision("htn_admin", {
      manualId: manual.id, body: "draft A", approve: false,
    });
    const draftB = await h.addManualRevision("htn_admin", {
      manualId: manual.id, body: "draft B", approve: false,
    });
    const raced = await Promise.allSettled([
      h.approveManualRevision("htn_admin", { revisionId: draftA.id }),
      h.approveManualRevision("htn_admin2", { revisionId: draftB.id }),
    ]);
    assert.equal(raced.some((r) => r.status === "fulfilled"), true);
    const current = await sql`select id, revision from manual_revisions
      where tenant_id=1 and manual_id=${manual.id} and approved=true and superseded_by is null`;
    assert.equal(current.length, 1);
    await assert.rejects(h.approveManualRevision("htn_admin", { revisionId: first.id }), /OBSOLETE_DRAFT/);
    const leftover = [draftA.id, draftB.id].find((id) => id !== current[0].id);
    if (leftover) {
      const leftoverRow = (await sql`select approved, superseded_by, revision from manual_revisions where id=${leftover}`)[0];
      if (!leftoverRow.approved || leftoverRow.superseded_by || leftoverRow.revision < current[0].revision) {
        await assert.rejects(h.approveManualRevision("htn_admin", { revisionId: leftover }), /OBSOLETE_DRAFT/);
      }
    }
    const rollbackDraft = await h.addManualRevision("htn_admin", {
      manualId: manual.id, body: "rollback draft", approve: false,
    });
    await sql`alter table audit_events rename to audit_events_bak`;
    await assert.rejects(h.approveManualRevision("htn_admin", { revisionId: rollbackDraft.id }));
    await sql`alter table audit_events_bak rename to audit_events`;
    const stillDraft = (await sql`select approved from manual_revisions where id=${rollbackDraft.id}`)[0];
    assert.equal(stillDraft.approved, false);
    const afterRollback = await sql`select count(*)::int as n from manual_revisions
      where tenant_id=1 and manual_id=${manual.id} and approved=true and superseded_by is null`;
    assert.equal(afterRollback[0].n, 1);
    const acmeManual = await h.createManual("acme_admin", { title: "Acme guide", productModel: "PUB-CTRL" });
    await h.addManualRevision("acme_admin", { manualId: acmeManual.id, body: "acme body", approve: true });
    const htnSearch = await h.searchKnowledge("htn_eng", { q: "pub-ctrl" });
    assert.equal(htnSearch.manuals.some((m) => m.title === "Acme guide"), false);
  });

  await t.test("privilege approval rechecks target role and token version", async () => {
    const pending = await h.setWorkerRole("htn_admin", { userId: "htn_eng", role: "admin" });
    assert.equal(pending.pending, true);
    await h.setWorkerRole("htn_admin", { userId: "htn_eng", role: "manager" });
    await assert.rejects(
      h.decidePrivilegeRequest("htn_admin2", { requestId: pending.privilegeRequestId, decision: "approved" }),
      /STALE_PRIVILEGE/,
    );
    assert.equal((await sql`select role from profiles where user_id='htn_eng'`)[0].role, "manager");
    assert.equal((await sql`select status from privilege_requests where id=${pending.privilegeRequestId}`)[0].status, "pending");
    await sql`update privilege_requests set status='rejected', decided_by='htn_admin2', decided_at=now()
      where id=${pending.privilegeRequestId}`;
    await h.setWorkerRole("htn_admin", { userId: "htn_eng", role: "employee" });
    const again = await h.setWorkerRole("htn_admin", { userId: "htn_eng", role: "ceo" });
    await h.decidePrivilegeRequest("htn_admin2", { requestId: again.privilegeRequestId, decision: "approved" });
    assert.equal((await sql`select role from profiles where user_id='htn_eng'`)[0].role, "ceo");
  });

  await t.test("superseded staffing replaces the HR notification", async () => {
    const created = await h.createContractCase("htn_pre", {
      title: "Withdrawn staffing ZX", siteId: 1, scope: "Install readers", commercialNote: "COMMERCIAL-SECRET-ZX",
    });
    await h.submitContractCase("htn_pre", { caseId: created.id });
    await h.reviewContractCase("htn_inst", {
      caseId: created.id, decision: "accepted", expectedRevision: 1, expectedStatus: "submitted",
    });
    await h.requestStaffing("htn_pre", {
      caseId: created.id, startsOn: today, endsOn: today, headcount: 4, skills: "readers",
    });
    const before = await sql`select title, body from notifications
      where user_id='htn_hr' and kind='contract' and body like 'Withdrawn staffing ZX:%'`;
    assert.equal(before.length, 1);
    assert.equal(before[0].title, "Staffing request");
    await h.reviseContractCase("htn_pre", {
      caseId: created.id, scope: "Install readers revised", commercialNote: "COMMERCIAL-SECRET-ZX",
    });
    const hrDesk = await h.listContractCases("htn_hr");
    assert.equal(hrDesk.cases.some((c) => c.id === created.id), false);
    const after = await sql`select title, body from notifications
      where user_id='htn_hr' and kind='contract' and body like 'Withdrawn staffing ZX:%'`;
    assert.equal(after.length, 1);
    assert.equal(after[0].title, "Staffing request withdrawn");
    assert.equal(after.some((n) => n.title === "Staffing request"), false);
    const foreign = await sql`select n.title from notifications n
      join profiles p on p.user_id = n.user_id
      where p.tenant_id=2 and n.kind='contract' and n.body like 'Withdrawn staffing ZX:%'`;
    assert.equal(foreign.length, 0);
  });

  await t.test("Arabic sessions receive Arabic contract notifications", async () => {
    await sql`update profiles set locale='ar' where user_id in ('htn_inst', 'htn_hr', 'htn_pre')`;
    const created = await h.createContractCase("htn_pre", {
      title: "Arabic notice ZX", siteId: 1, scope: "Install panels", commercialNote: "COMMERCIAL-SECRET-ZX",
    });
    await h.submitContractCase("htn_pre", { caseId: created.id });
    const inst = await sql`select title, body from notifications
      where user_id='htn_inst' and kind='contract' and body='Arabic notice ZX'`;
    assert.equal(inst.length >= 1, true);
    assert.equal(inst.at(-1).title, "طُلبت مراجعة فنية");
    await h.reviewContractCase("htn_inst", {
      caseId: created.id, decision: "accepted", expectedRevision: 1, expectedStatus: "submitted",
    });
    const accepted = await sql`select title, body from notifications
      where user_id='htn_pre' and kind='contract' and body='Arabic notice ZX'`;
    assert.equal(accepted.some((n) => n.title === "قُبلت المراجعة الفنية"), true);
    await h.requestStaffing("htn_pre", {
      caseId: created.id, startsOn: today, endsOn: today, headcount: 2, skills: "panels",
    });
    const hr = await sql`select title, body from notifications
      where user_id='htn_hr' and kind='contract' and body like 'Arabic notice ZX:%'`;
    assert.equal(hr.length, 1);
    assert.equal(hr[0].title, "طلب توظيف");
    assert.equal(hr[0].body.includes("مطلوب، وليس تكليفاً مؤكداً"), true);
    assert.equal(JSON.stringify(hr).includes("COMMERCIAL-SECRET-ZX"), false);
    await h.reviseContractCase("htn_pre", {
      caseId: created.id, scope: "Install panels revised", commercialNote: "COMMERCIAL-SECRET-ZX",
    });
    const withdrawn = await sql`select title, body from notifications
      where user_id='htn_hr' and kind='contract' and body like 'Arabic notice ZX:%'`;
    assert.equal(withdrawn.length, 1);
    assert.equal(withdrawn[0].title, "سُحب طلب التوظيف");
  });
});
