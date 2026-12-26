import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, withTransaction } from "@/lib/db";
import { requireAdmin } from "./admin-guard";
import { denySelfApproval } from "./access";
import { requireActor } from "./tenant";
import { canSeeAll } from "./types";
import { hasGrant } from "./grants";
import { requireModule, writeAudit } from "./platform";

async function actorOf(userId: string) {
  const sql = await getSql();
  return { sql, actor: await requireActor(sql, userId) };
}

async function canReadCase(sql: Awaited<ReturnType<typeof getSql>>, tenantId: number, userId: string, role: string) {
  if (canSeeAll(role)) return { commercial: true, staffing: true };
  const presales = await hasGrant(sql, tenantId, userId, "contract_presales");
  const installation = await hasGrant(sql, tenantId, userId, "contract_installation");
  const status = await hasGrant(sql, tenantId, userId, "contract_status_read");
  const hr = await hasGrant(sql, tenantId, userId, "hr_staffing_read");
  if (!presales && !installation && !status && !hr) throw new Error("FORBIDDEN");
  return { commercial: presales || canSeeAll(role), staffing: hr || status || installation || presales };
}

export const listContractCases = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { sql, actor } = await actorOf(context.userId);
    await requireModule(sql, actor.tenantId, "contracts");
    const access = await canReadCase(sql, actor.tenantId, actor.userId, actor.role);
    const cases = await sql<{
      id: number;
      title: string;
      status: string;
      current_revision: number;
      site_id: number | null;
      project_id: number | null;
    }>`select id, title, status, current_revision, site_id, project_id
      from contract_cases where tenant_id = ${actor.tenantId} order by id desc`;
    const visible = access.staffing && !access.commercial && !(await hasGrant(sql, actor.tenantId, actor.userId, "contract_installation"))
      && !(await hasGrant(sql, actor.tenantId, actor.userId, "contract_status_read"))
      && !canSeeAll(actor.role)
      ? cases.filter((c) => c.status === "staffing_requested" || c.status === "accepted")
      : cases;
    const staffing = await sql<{
      id: number;
      case_id: number;
      starts_on: string;
      ends_on: string;
      headcount: number;
      skills: string;
      site_id: number | null;
      access_requirements: string;
    }>`select id, case_id, starts_on::text as starts_on, ends_on::text as ends_on, headcount, skills, site_id, access_requirements
      from staffing_requests where tenant_id = ${actor.tenantId}`;
    const revisions = access.commercial
      ? await sql<{ case_id: number; revision: number; scope: string; commercial_note: string }>`
          select case_id, revision, scope, commercial_note from contract_revisions
          where tenant_id = ${actor.tenantId}`
      : await sql<{ case_id: number; revision: number; scope: string; commercial_note: string }>`
          select case_id, revision, scope, '' as commercial_note from contract_revisions
          where tenant_id = ${actor.tenantId}`;
    return { cases: visible, staffing, revisions, count: visible.length };
  });

export const createContractCase = createServerFn({ method: "POST" })
  .validator((d: { title: string; siteId?: number | null; scope?: string; prerequisites?: string; openQuestions?: string; commercialNote?: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await actorOf(context.userId);
    await requireModule(sql, actor.tenantId, "contracts");
    if (actor.role !== "admin" && !(await hasGrant(sql, actor.tenantId, actor.userId, "contract_presales"))) {
      throw new Error("FORBIDDEN");
    }
    const title = data.title.trim();
    if (!title) throw new Error("INVALID_NAME");
    return withTransaction(async (tx) => {
      const [row] = await tx<{ id: number }>`
        insert into contract_cases (tenant_id, title, site_id, created_by)
        values (${actor.tenantId}, ${title}, ${data.siteId ?? null}, ${actor.userId})
        returning id`;
      await tx`insert into contract_revisions (tenant_id, case_id, revision, scope, prerequisites, open_questions, commercial_note, created_by)
        values (${actor.tenantId}, ${row.id}, 1, ${data.scope?.trim() || ""}, ${data.prerequisites?.trim() || ""},
          ${data.openQuestions?.trim() || ""}, ${data.commercialNote?.trim() || ""}, ${actor.userId})`;
      await writeAudit(tx, actor.tenantId, actor.userId, "contract_create", "contract_case", String(row.id), "allowed", title);
      return { id: row.id };
    });
  });

export const submitContractCase = createServerFn({ method: "POST" })
  .validator((d: { caseId: number }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await actorOf(context.userId);
    if (actor.role !== "admin" && !(await hasGrant(sql, actor.tenantId, actor.userId, "contract_presales"))) {
      throw new Error("FORBIDDEN");
    }
    const updated = await sql<{ id: number }>`
      update contract_cases set status = 'submitted'
      where tenant_id = ${actor.tenantId} and id = ${data.caseId} and status in ('draft', 'returned')
      returning id`;
    if (!updated[0]) throw new Error("INVALID_TRANSITION");
    return { ok: true };
  });

export const reviewContractCase = createServerFn({ method: "POST" })
  .validator((d: { caseId: number; decision: "accepted" | "returned"; issues?: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await actorOf(context.userId);
    if (actor.role !== "admin" && !(await hasGrant(sql, actor.tenantId, actor.userId, "contract_installation"))) {
      throw new Error("FORBIDDEN");
    }
    return withTransaction(async (tx) => {
      const [row] = await tx<{ id: number; status: string; current_revision: number; created_by: string }>`
        select id, status, current_revision, created_by from contract_cases
        where tenant_id = ${actor.tenantId} and id = ${data.caseId} for update`;
      if (!row) throw new Error("NOT_FOUND");
      denySelfApproval(actor.userId, row.created_by);
      if (row.status !== "submitted") throw new Error("INVALID_TRANSITION");
      await tx`insert into contract_reviews (tenant_id, case_id, revision, reviewer_id, decision, issues)
        values (${actor.tenantId}, ${row.id}, ${row.current_revision}, ${actor.userId}, ${data.decision}, ${data.issues?.trim() || ""})`;
      await tx`update contract_cases set status = ${data.decision === "accepted" ? "accepted" : "returned"}
        where tenant_id = ${actor.tenantId} and id = ${row.id}`;
      await writeAudit(tx, actor.tenantId, actor.userId, "contract_review", "contract_case", String(row.id), "allowed", data.decision);
      return { ok: true };
    });
  });

export const reviseContractCase = createServerFn({ method: "POST" })
  .validator((d: { caseId: number; scope?: string; prerequisites?: string; openQuestions?: string; commercialNote?: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await actorOf(context.userId);
    if (actor.role !== "admin" && !(await hasGrant(sql, actor.tenantId, actor.userId, "contract_presales"))) {
      throw new Error("FORBIDDEN");
    }
    return withTransaction(async (tx) => {
      const [row] = await tx<{ id: number; status: string; current_revision: number }>`
        select id, status, current_revision from contract_cases
        where tenant_id = ${actor.tenantId} and id = ${data.caseId} for update`;
      if (!row) throw new Error("NOT_FOUND");
      const next = row.current_revision + 1;
      await tx`insert into contract_revisions (tenant_id, case_id, revision, scope, prerequisites, open_questions, commercial_note, created_by)
        values (${actor.tenantId}, ${row.id}, ${next}, ${data.scope?.trim() || ""}, ${data.prerequisites?.trim() || ""},
          ${data.openQuestions?.trim() || ""}, ${data.commercialNote?.trim() || ""}, ${actor.userId})`;
      await tx`update contract_cases set current_revision = ${next}, status = 'draft'
        where tenant_id = ${actor.tenantId} and id = ${row.id}`;
      return { revision: next };
    });
  });

export const requestStaffing = createServerFn({ method: "POST" })
  .validator((d: { caseId: number; startsOn: string; endsOn: string; headcount: number; skills?: string; siteId?: number | null; accessRequirements?: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.startsOn) || !/^\d{4}-\d{2}-\d{2}$/.test(data.endsOn)) {
      throw new Error("INVALID_DATE");
    }
    return withTransaction(async (sql) => {
      const [row] = await sql<{ id: number; status: string; current_revision: number; site_id: number | null }>`
        select id, status, current_revision, site_id from contract_cases
        where tenant_id = ${context.tenantId} and id = ${data.caseId} for update`;
      if (!row) throw new Error("NOT_FOUND");
      if (row.status !== "accepted" && row.status !== "staffing_requested") throw new Error("TECHNICAL_ACCEPTANCE_REQUIRED");
      const [existing] = await sql<{ id: number }>`
        select id from staffing_requests where tenant_id = ${context.tenantId} and case_id = ${row.id}`;
      if (existing) return { id: existing.id, reused: true };
      const [created] = await sql<{ id: number }>`
        insert into staffing_requests (tenant_id, case_id, revision, starts_on, ends_on, headcount, skills, site_id, access_requirements, created_by)
        values (${context.tenantId}, ${row.id}, ${row.current_revision}, ${data.startsOn}::date, ${data.endsOn}::date,
          ${data.headcount}, ${data.skills?.trim() || ""}, ${data.siteId ?? row.site_id}, ${data.accessRequirements?.trim() || ""}, ${context.userId})
        returning id`;
      await sql`update contract_cases set status = 'staffing_requested'
        where tenant_id = ${context.tenantId} and id = ${row.id}`;
      await writeAudit(sql, context.tenantId, context.userId, "staffing_request", "contract_case", String(row.id), "allowed", "");
      return { id: created.id, reused: false };
    });
  });

export const listStaffingRequests = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { sql, actor } = await actorOf(context.userId);
    if (!canSeeAll(actor.role) && !(await hasGrant(sql, actor.tenantId, actor.userId, "hr_staffing_read"))) {
      throw new Error("FORBIDDEN");
    }
    const rows = await sql<{
      id: number;
      case_id: number;
      title: string;
      starts_on: string;
      ends_on: string;
      headcount: number;
      skills: string;
      site_id: number | null;
      access_requirements: string;
    }>`select r.id, r.case_id, c.title, r.starts_on::text as starts_on, r.ends_on::text as ends_on,
        r.headcount, r.skills, r.site_id, r.access_requirements
      from staffing_requests r
      join contract_cases c on c.tenant_id = r.tenant_id and c.id = r.case_id
      where r.tenant_id = ${actor.tenantId}
      order by r.id desc`;
    return { rows, count: rows.length };
  });
