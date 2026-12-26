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
    ...["org-structure", "grants", "platform", "projects", "contracts", "knowledge", "people", "login-resolve"].map(
      (name) => load("server/" + name),
    ),
  );
}

test("F02-F10 platform foundation", async (t) => {
  const { pg, sql } = await setupTenants();
  t.after(() => pg.close());
  const h = handlers(pg, sql);
  const today = new Date().toISOString().slice(0, 10);

  await sql`insert into profiles (user_id, full_name, role, active, tenant_id, username, email) values
    ('htn_ceo', 'HTN CEO', 'ceo', true, 1, 'htnceo', 'htnceo@hitechnour.local'),
    ('htn_mgr', 'Shared Manager', 'employee', true, 1, 'sharedmgr', 'sharedmgr@hitechnour.local'),
    ('htn_other', 'Unrelated Manager', 'employee', true, 1, 'othermgr', 'othermgr@hitechnour.local'),
    ('htn_hr', 'Staffing Reader', 'employee', true, 1, 'staffing', 'staffing@hitechnour.local'),
    ('htn_pre', 'Presales Writer', 'employee', true, 1, 'presales', 'presales@hitechnour.local'),
    ('htn_inst', 'Install Reviewer', 'employee', true, 1, 'install', 'install@hitechnour.local'),
    ('acme_mgr', 'Acme Manager', 'employee', true, 2, 'sharedmgr', 'sharedmgr@acme.local')`;
  await sql`insert into sites (id, name, lat, lng, radius_meters, tenant_id)
    values (1, 'HQ Nasr City', 30.05, 31.33, 200, 1)
    on conflict (id) do nothing`;
  await sql`insert into assignments (user_id, site_id, start_date, end_date, status, tenant_id) values
    ('htn_eng', 1, ${today}::date, ${today}::date, 'published', 1),
    ('acme_eng', 501, ${today}::date, ${today}::date, 'published', 2)`;

  await t.test("F02 worker in two departments and two teams", async () => {
    const sales = await h.createDepartment("htn_admin", { name: "Sales desk" });
    const install = await h.createDepartment("htn_admin", { name: "Install desk" });
    const teamA = await h.createTeam("htn_admin", { name: "Crew A", departmentId: sales.id });
    const teamB = await h.createTeam("htn_admin", { name: "Crew B" });
    await h.addDepartmentMember("htn_admin", { departmentId: sales.id, userId: "htn_eng", primary: true });
    await h.addDepartmentMember("htn_admin", { departmentId: install.id, userId: "htn_eng" });
    await h.addTeamMember("htn_admin", { teamId: teamA.id, userId: "htn_eng" });
    await h.addTeamMember("htn_admin", { teamId: teamB.id, userId: "htn_eng" });
    await h.addReportingLine("htn_admin", { managerId: "htn_mgr", memberId: "htn_eng" });
    await assert.rejects(h.addReportingLine("htn_admin", { managerId: "htn_eng", memberId: "htn_mgr" }), /REPORTING_CYCLE/);
    await assert.rejects(h.createDepartment("acme_admin", { name: "Sales desk" }).then(async (created) => {
      await h.addDepartmentMember("htn_admin", { departmentId: created.id, userId: "htn_eng" });
    }), /DEPARTMENT_NOT_FOUND/);
    const dir = await h.listOrgDirectory("htn_ceo");
    assert.equal(dir.departmentMembers.filter((m) => m.user_id === "htn_eng").length, 2);
    assert.equal(dir.teamMembers.filter((m) => m.user_id === "htn_eng").length, 2);
    assert.equal(dir.unmatched.some((p) => p.user_id === "htn_admin"), true);
    await assert.rejects(h.createDepartment("htn_ceo", { name: "Nope" }), /FORBIDDEN/);
    const preview = await h.previewDepartmentArchive("htn_admin", { departmentId: sales.id });
    assert.equal(preview.members.length >= 1, true);
    await h.archiveDepartment("htn_admin", { departmentId: sales.id });
    await h.restoreDepartment("htn_admin", { departmentId: sales.id });
    t.sales = sales.id;
    t.install = install.id;
  });

  await t.test("F03 scoped published assignments and zero rows for unrelated manager", async () => {
    await h.createGrant("htn_admin", { userId: "htn_mgr", grantKind: "department_assignments_read", departmentId: t.sales });
    await h.createGrant("htn_admin", { userId: "htn_mgr", grantKind: "department_assignments_read", departmentId: t.install });
    await assert.rejects(h.createGrant("htn_admin", { userId: "htn_admin", grantKind: "department_assignments_read" }), /SELF_GRANT/);
    const manager = await h.listScopedAssignments("htn_mgr", { from: today, to: today });
    assert.equal(manager.count, 1);
    assert.equal(manager.rows[0].user_id, "htn_eng");
    const unrelated = await h.listScopedAssignments("htn_other", { from: today, to: today });
    assert.equal(unrelated.count, 0);
    const ceo = await h.listScopedAssignments("htn_ceo", { from: today, to: today });
    assert.equal(ceo.count, 1);
    const foreign = await h.listScopedAssignments("acme_admin", { from: today, to: today });
    assert.equal(foreign.rows.some((r) => r.user_id === "htn_eng"), false);
    await sql`insert into reporting_lines (tenant_id, manager_id, member_id, starts_on)
      values (1, 'htn_other', 'htn_eng', ${today}::date)`;
    const stillZero = await h.listScopedAssignments("htn_other", { from: today, to: today });
    assert.equal(stillZero.count, 0);
  });

  await t.test("F04 expired delegation is recorded and named owners stay unset", async () => {
    const created = await h.createDelegation("htn_admin", {
      workflow: "contract",
      toUserId: "htn_mgr",
      startsOn: "2020-01-01",
      endsOn: "2020-01-02",
    });
    const listed = await h.listDelegations("htn_ceo");
    assert.equal(listed.rows.some((r) => r.id === created.id && r.ends_on === "2020-01-02"), true);
    await assert.rejects(h.createDelegation("htn_admin", { workflow: "privilege", toUserId: "htn_admin" }), /SELF_DELEGATION/);
  });

  await t.test("F05 module disable and structured audit", async () => {
    await h.setModuleEnabled("htn_admin", { key: "projects", enabled: false });
    await assert.rejects(h.listProjects("htn_admin"), /MODULE_DISABLED/);
    await h.setModuleEnabled("htn_admin", { key: "projects", enabled: true });
    const audit = await h.listAuditEvents("htn_ceo");
    assert.equal(audit.rows.some((r) => r.kind === "module_set"), true);
    await assert.rejects(h.setModuleEnabled("htn_ceo", { key: "knowledge", enabled: false }), /FORBIDDEN/);
  });

  await t.test("F06 two projects can share a site and quote conversion is idempotent", async () => {
    const customer = await h.createCustomer("htn_admin", { name: "Synthetic customer" });
    const quote = await h.createQuotationRevision("htn_admin", { customerId: customer.id, revisionCode: "Q-1" });
    await assert.rejects(h.convertQuotationToProject("htn_admin", { quotationId: quote.id, name: "Too soon" }), /QUOTE_NOT_APPROVED/);
    await h.approveQuotationRevision("htn_admin", { quotationId: quote.id });
    const first = await h.convertQuotationToProject("htn_admin", { quotationId: quote.id, name: "Project A", siteId: 1 });
    const again = await h.convertQuotationToProject("htn_admin", { quotationId: quote.id, name: "Project A retry", siteId: 1 });
    assert.equal(again.reused, true);
    assert.equal(again.id, first.id);
    const second = await h.createProject("htn_admin", { name: "Project B", customerId: customer.id, siteId: 1 });
    const listed = await h.listProjects("htn_ceo");
    assert.equal(listed.links.filter((l) => l.site_id === 1).length >= 2, true);
    assert.equal(listed.projects.some((p) => p.id === second.id), true);
    await assert.rejects(h.createCustomer("acme_admin", { name: "Synthetic customer" }).then(async () => {
      await h.linkProjectSite("htn_admin", { projectId: first.id, siteId: 501 });
    }), /SITE_NOT_FOUND/);
  });

  await t.test("F07 tenant-specific username resolution keeps existing credentials", async () => {
    const htn = await h.lookupLoginEmail(sql, { username: "sharedmgr", slug: "hitechnour" });
    const acme = await h.lookupLoginEmail(sql, { username: "sharedmgr", slug: "acme" });
    assert.equal(htn.email, "sharedmgr@hitechnour.local");
    assert.equal(acme.email, "sharedmgr@acme.local");
    const created = await h.createWorker("acme_admin", { username: "sharedmgr2", fullName: "Acme Two" });
    const [profile] = await sql`select email, tenant_id from profiles where user_id=${created.userId}`;
    assert.equal(profile.tenant_id, 2);
    assert.equal(profile.email, "sharedmgr2@acme.local");
    const legacy = await h.lookupLoginEmail(sql, { username: "nobody-here", slug: "hitechnour" });
    assert.equal(legacy.email, "nobody-here@hitechnour.local");
  });

  await t.test("F09 HR sees staffing after acceptance and not commercial notes", async () => {
    await h.createGrant("htn_admin", { userId: "htn_pre", grantKind: "contract_presales" });
    await h.createGrant("htn_admin", { userId: "htn_inst", grantKind: "contract_installation" });
    await h.createGrant("htn_admin", { userId: "htn_hr", grantKind: "hr_staffing_read" });
    await h.createGrant("htn_admin", { userId: "htn_mgr", grantKind: "contract_status_read" });
    const created = await h.createContractCase("htn_pre", {
      title: "Synthetic contract",
      siteId: 1,
      scope: "Install controllers",
      prerequisites: "Power available",
      openQuestions: "Rack space",
      commercialNote: "PRICE-SECRET",
    });
    await assert.rejects(h.submitContractCase("htn_hr", { caseId: created.id }), /FORBIDDEN/);
    await h.submitContractCase("htn_pre", { caseId: created.id });
    const installNotice = await sql`select title, body from notifications where user_id = 'htn_inst' and kind = 'contract'`;
    assert.equal(installNotice.length >= 1, true);
    assert.equal(JSON.stringify(installNotice).includes("PRICE-SECRET"), false);
    await assert.rejects(h.reviewContractCase("htn_pre", { caseId: created.id, decision: "accepted", expectedRevision: 1, expectedStatus: "submitted" }), /FORBIDDEN|SELF_APPROVAL/);
    await assert.rejects(h.reviewContractCase("htn_inst", { caseId: created.id, decision: "returned", expectedRevision: 1, expectedStatus: "submitted" }), /ISSUES_REQUIRED/);
    await h.reviewContractCase("htn_inst", { caseId: created.id, decision: "returned", issues: "Need power survey", expectedRevision: 1, expectedStatus: "submitted" });
    const returned = await h.listContractCases("htn_pre");
    assert.equal(returned.reviews.some((r) => r.issues === "Need power survey"), true);
    await assert.rejects(h.submitContractCase("htn_pre", { caseId: created.id }), /REVISION_REQUIRED/);
    await h.reviseContractCase("htn_pre", {
      caseId: created.id, scope: "Install controllers", prerequisites: "Power surveyed", commercialNote: "PRICE-SECRET",
    });
    await h.submitContractCase("htn_pre", { caseId: created.id });
    await h.reviewContractCase("htn_inst", { caseId: created.id, decision: "accepted", expectedRevision: 2, expectedStatus: "submitted" });
    const beforeHr = await h.listStaffingRequests("htn_hr");
    assert.equal(beforeHr.count, 0);
    const hrBefore = await h.listContractCases("htn_hr");
    assert.equal(hrBefore.count, 0);
    const before = await h.listStaffingRequests("htn_admin");
    assert.equal(before.count, 0);
    await assert.rejects(h.requestStaffing("htn_hr", {
      caseId: created.id, startsOn: today, endsOn: today, headcount: 2, skills: "cabling",
    }), /FORBIDDEN/);
    const first = await h.requestStaffing("htn_pre", {
      caseId: created.id, startsOn: today, endsOn: today, headcount: 2, skills: "cabling",
      accessRequirements: "Site induction",
    });
    const retry = await h.requestStaffing("htn_admin", {
      caseId: created.id, startsOn: today, endsOn: today, headcount: 2, skills: "cabling",
    });
    assert.equal(retry.reused, true);
    assert.equal(retry.id, first.id);
    const hr = await h.listStaffingRequests("htn_hr");
    assert.equal(hr.count, 1);
    assert.equal(hr.rows[0].status, "requested");
    assert.equal(JSON.stringify(hr).includes("PRICE-SECRET"), false);
    const hrCases = await h.listContractCases("htn_hr");
    assert.equal(hrCases.count, 1);
    assert.equal(hrCases.revisions.length, 0);
    assert.equal(JSON.stringify(hrCases).includes("PRICE-SECRET"), false);
    const hrExport = await h.exportContracts("htn_hr");
    assert.equal(JSON.stringify(hrExport).includes("PRICE-SECRET"), false);
    const hrSearch = await h.searchContracts("htn_hr", { q: "PRICE-SECRET" });
    assert.equal(hrSearch.count, 0);
    const hrNotice = await sql`select title, body from notifications where user_id = 'htn_hr' and kind = 'contract'`;
    assert.equal(hrNotice.length >= 1, true);
    assert.equal(JSON.stringify(hrNotice).includes("PRICE-SECRET"), false);
    const status = await h.listContractCases("htn_mgr");
    assert.equal(status.count, 1);
    assert.equal(JSON.stringify(status).includes("PRICE-SECRET"), false);
    const ceo = await h.listContractCases("htn_ceo");
    assert.equal(ceo.revisions.some((r) => r.commercial_note === "PRICE-SECRET"), true);
    const adminSearch = await h.searchContracts("htn_admin", { q: "PRICE-SECRET" });
    assert.equal(adminSearch.count >= 1, true);
    await assert.rejects(h.listStaffingRequests("htn_other"), /FORBIDDEN/);
    await assert.rejects(h.listContractCases("htn_other"), /FORBIDDEN/);
    await h.reviseContractCase("htn_pre", {
      caseId: created.id, scope: "Install controllers and readers", commercialNote: "PRICE-SECRET",
    });
    const reopened = await h.listContractCases("htn_pre");
    assert.equal(reopened.cases[0].status, "draft");
    assert.equal(reopened.cases[0].current_revision, 3);
    const afterRevise = await h.listStaffingRequests("htn_hr");
    assert.equal(afterRevise.count, 0);
    await h.submitContractCase("htn_pre", { caseId: created.id });
    await h.reviewContractCase("htn_inst", { caseId: created.id, decision: "accepted", expectedRevision: 3, expectedStatus: "submitted" });
    const second = await h.requestStaffing("htn_pre", {
      caseId: created.id, startsOn: today, endsOn: today, headcount: 3, skills: "cabling",
    });
    assert.equal(second.reused, false);
    const foreign = await h.listContractCases("acme_admin");
    assert.equal(foreign.cases.some((c) => c.id === created.id), false);
  });

  await t.test("F10 exact search hides restricted and superseded manuals", async () => {
    const open = await h.createManual("htn_admin", { title: "Controller guide", productModel: "JPS-CTRL" });
    const first = await h.addManualRevision("htn_admin", {
      manualId: open.id, body: "Check address jumpers", section: "Power", pageRef: "4", sourceFile: "controller-r1.pdf", approve: true,
    });
    const second = await h.addManualRevision("htn_admin", {
      manualId: open.id, body: "Updated jumper map", firmware: "1.4.2", section: "Network", pageRef: "12",
      sourceFile: "controller-r2.pdf", approve: true,
    });
    const draft = await h.addManualRevision("htn_admin", {
      manualId: open.id, body: "Unapproved draft jumpers", approve: false,
    });
    const arabic = await h.createManual("htn_admin", {
      title: "دليل المكتب", productModel: "OFFICE-APP", language: "ar",
    });
    await h.addManualRevision("htn_admin", {
      manualId: arabic.id, body: "أعد تشغيل التطبيق بعد ظهور رمز الخطأ", approve: true,
    });
    const restricted = await h.createManual("htn_admin", {
      title: "Restricted drawing", productModel: "JPS-CTRL", accessScope: "restricted",
    });
    const restrictedRev = await h.addManualRevision("htn_admin", {
      manualId: restricted.id, body: "Restricted wiring diagram", approve: true,
    });
    await sql`insert into tasks (tenant_id, title) values (1, 'HQ restore'), (2, 'Acme restore')`;
    const [htnTask] = await sql`select id from tasks where tenant_id = 1 and title = 'HQ restore'`;
    const [acmeTask] = await sql`select id from tasks where tenant_id = 2 and title = 'Acme restore'`;
    const incident = await h.createIncident("htn_eng", {
      symptom: "Controller unreachable after address change",
      errorCode: "JPS-UNREACH",
      productModel: "JPS-CTRL",
      softwareVersion: "1.4.2",
      observations: "Ping fails after address change",
      relatedTaskId: htnTask.id,
    });
    const office = await h.createIncident("htn_eng", {
      symptom: "Office app shows AUTH-LOCK",
      errorCode: "AUTH-LOCK",
      productModel: "OFFICE-APP",
    });
    await assert.rejects(h.createIncident("htn_eng", {
      symptom: "Foreign work order", relatedTaskId: acmeTask.id,
    }), /TASK_NOT_FOUND/);
    const worker = await h.searchKnowledge("htn_eng", { q: "jps-ctrl" });
    assert.equal(worker.manuals.some((m) => m.title === "Restricted drawing"), false);
    assert.equal(worker.manuals.some((m) => m.revision_id === first.id), false);
    assert.equal(worker.manuals.some((m) => m.revision_id === second.id), true);
    assert.equal(worker.manuals.some((m) => m.revision_id === draft.id), false);
    assert.equal(worker.manuals.find((m) => m.revision_id === second.id).page_ref, "12");
    assert.equal(worker.incidents.some((i) => i.id === incident.id), true);
    assert.equal(worker.incidents.find((i) => i.id === incident.id).resolution_status, "unresolved");
    assert.equal(worker.incidents.find((i) => i.id === incident.id).verified_remedy, false);
    const partial = await h.searchKnowledge("htn_eng", { q: "jps-ctr" });
    assert.equal(partial.manuals.some((m) => m.product_model === "JPS-CTRL"), false);
    const wrong = await h.searchKnowledge("htn_eng", { q: "OTHER-CTRL" });
    assert.equal(wrong.manuals.length, 0);
    const wildcard = await h.searchKnowledge("htn_eng", { q: "%" });
    assert.equal(wildcard.manuals.length, 0);
    const arabicHit = await h.searchKnowledge("htn_eng", { q: "رمز الخطأ", language: "ar" });
    assert.equal(arabicHit.manuals.some((m) => m.product_model === "OFFICE-APP"), true);
    const ceo = await h.searchKnowledge("htn_ceo", { q: "JPS-UNREACH" });
    assert.equal(ceo.incidents.length, 1);
    const ceoRestricted = await h.searchKnowledge("htn_ceo", { q: "jps-ctrl" });
    assert.equal(ceoRestricted.manuals.some((m) => m.title === "Restricted drawing"), true);
    await assert.rejects(h.openManualRevision("htn_eng", { revisionId: first.id }), /NOT_FOUND/);
    await assert.rejects(h.openManualRevision("htn_eng", { revisionId: restrictedRev.id }), /FORBIDDEN/);
    const opened = await h.openManualRevision("htn_eng", { revisionId: second.id });
    assert.equal(opened.source_file, "controller-r2.pdf");
    const openedIncident = await h.openIncident("htn_eng", { incidentId: incident.id });
    assert.equal(openedIncident.related_task_id, htnTask.id);
    assert.equal(openedIncident.resolution_status, "unresolved");
    const foreign = await h.searchKnowledge("acme_eng", { q: "jps-ctrl" });
    assert.equal(foreign.count, 0);
    await assert.rejects(h.openIncident("acme_eng", { incidentId: incident.id }), /NOT_FOUND/);
    await assert.rejects(h.createManual("htn_eng", { title: "Nope", productModel: "X" }), /FORBIDDEN/);
    await assert.rejects(h.resolveIncident("htn_eng", { incidentId: incident.id, status: "resolved" }), /FORBIDDEN/);
    await assert.rejects(h.resolveIncident("htn_admin", { incidentId: incident.id, status: "verified" }), /VERIFICATION_REQUIRED/);
    const grant = await h.createGrant("htn_admin", { userId: "htn_inst", grantKind: "knowledge_review" });
    const reviewer = await h.searchKnowledge("htn_inst", { q: "jps-ctrl" });
    assert.equal(reviewer.manuals.some((m) => m.title === "Restricted drawing"), true);
    await h.revokeGrant("htn_admin", { grantId: grant.id });
    const revoked = await h.searchKnowledge("htn_inst", { q: "jps-ctrl" });
    assert.equal(revoked.manuals.some((m) => m.title === "Restricted drawing"), false);
    await assert.rejects(h.openManualRevision("htn_inst", { revisionId: restrictedRev.id }), /FORBIDDEN/);
    await h.approveManualRevision("htn_admin", { revisionId: draft.id });
    const afterApprove = await h.searchKnowledge("htn_eng", { q: "jps-ctrl" });
    assert.equal(afterApprove.manuals.some((m) => m.revision_id === draft.id), true);
    assert.equal(afterApprove.manuals.some((m) => m.revision_id === second.id), false);
    await assert.rejects(
      sql`update manual_revisions set body = 'mutated' where id = ${second.id}`,
      /MANUAL_REVISION_IMMUTABLE/,
    );
    await h.resolveIncident("htn_admin", {
      incidentId: office.id, status: "verified", evidence: "Unlock confirmed on synthetic tenant",
    });
    const verified = await h.openIncident("htn_admin", { incidentId: office.id });
    assert.equal(verified.verified_remedy, true);
    const stillOpen = await h.openIncident("htn_eng", { incidentId: incident.id });
    assert.equal(stillOpen.resolution_status, "unresolved");
    const listed = await h.listIncidents("htn_ceo", { resolutionStatus: "unresolved" });
    assert.equal(listed.rows.some((r) => r.id === incident.id), true);
    assert.equal(listed.rows.some((r) => r.id === office.id), false);
  });
});
