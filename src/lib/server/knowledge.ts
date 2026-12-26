import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, withTransaction, type Sql } from "@/lib/db";
import { cairoDate } from "@/lib/geo";
import { requireActor, type Actor } from "./tenant";
import { canSeeAll } from "./types";
import { hasGrant } from "./grants";
import { requireModule, writeAudit } from "./platform";

type KnowledgeActor = { sql: Sql; actor: Actor };

async function knowledgeActor(userId: string): Promise<KnowledgeActor> {
  const sql = await getSql();
  const actor = await requireActor(sql, userId);
  await requireModule(sql, actor.tenantId, "knowledge");
  return { sql, actor };
}

async function canReview(sql: Sql, actor: Actor) {
  return actor.role === "admin" || (await hasGrant(sql, actor.tenantId, actor.userId, "knowledge_review"));
}

async function canReadRestricted(sql: Sql, actor: Actor) {
  return canSeeAll(actor.role) || (await hasGrant(sql, actor.tenantId, actor.userId, "knowledge_review"));
}

function escapeLike(value: string) {
  return value.replace(/!/g, "!!").replace(/%/g, "!%").replace(/_/g, "!_");
}

function clip(value: string | undefined, max: number) {
  return (value ?? "").trim().slice(0, max);
}

async function lockManual(sql: Sql, tenantId: number, manualId: number) {
  const [manual] = await sql<{ id: number }>`
    select id from manuals where tenant_id = ${tenantId} and id = ${manualId} for update`;
  if (!manual) throw new Error("MANUAL_NOT_FOUND");
  return manual;
}

async function currentApproved(sql: Sql, tenantId: number, manualId: number) {
  const [row] = await sql<{ id: number; revision: number }>`
    select id, revision from manual_revisions
    where tenant_id = ${tenantId} and manual_id = ${manualId}
      and approved = true and superseded_by is null`;
  return row ?? null;
}

async function supersedeCurrent(sql: Sql, tenantId: number, manualId: number, revisionId: number) {
  await sql`update manual_revisions set superseded_by = ${revisionId}
    where tenant_id = ${tenantId} and manual_id = ${manualId}
      and approved = true and superseded_by is null and id <> ${revisionId}`;
}

async function assertCurrentApprovedCount(sql: Sql, tenantId: number, manualId: number) {
  const rows = await sql<{ n: number }>`
    select count(*)::int as n from manual_revisions
    where tenant_id = ${tenantId} and manual_id = ${manualId}
      and approved = true and superseded_by is null`;
  if ((rows[0]?.n ?? 0) > 1) throw new Error("MANUAL_CURRENT_CONFLICT");
}

export const createManual = createServerFn({ method: "POST" })
  .validator((d: {
    title: string;
    productModel: string;
    language?: "en" | "ar";
    accessScope?: "internal" | "restricted";
  }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await knowledgeActor(context.userId);
    if (!(await canReview(sql, actor))) throw new Error("FORBIDDEN");
    const title = data.title.trim();
    const productModel = data.productModel.trim();
    if (!title || !productModel) throw new Error("INVALID_NAME");
    const [row] = await sql<{ id: number }>`
      insert into manuals (tenant_id, title, product_model, language, access_scope, custodian_id)
      values (${actor.tenantId}, ${title}, ${productModel}, ${data.language === "ar" ? "ar" : "en"},
        ${data.accessScope === "restricted" ? "restricted" : "internal"}, ${actor.userId})
      returning id`;
    await writeAudit(sql, actor.tenantId, actor.userId, "manual_create", "manual", String(row.id), "allowed", productModel);
    return { id: row.id };
  });

export const addManualRevision = createServerFn({ method: "POST" })
  .validator((d: {
    manualId: number;
    body: string;
    firmware?: string;
    section?: string;
    pageRef?: string;
    sourceFile?: string;
    approve?: boolean;
  }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await knowledgeActor(context.userId);
    if (!(await canReview(sql, actor))) throw new Error("FORBIDDEN");
    const body = data.body.trim();
    if (!body) throw new Error("INVALID_NAME");
    return withTransaction(async (tx) => {
      await lockManual(tx, actor.tenantId, data.manualId);
      const [latest] = await tx<{ revision: number }>`
        select coalesce(max(revision), 0)::int as revision from manual_revisions
        where tenant_id = ${actor.tenantId} and manual_id = ${data.manualId}`;
      const revision = (latest?.revision ?? 0) + 1;
      const approveNow = data.approve === true;
      const [row] = await tx<{ id: number }>`
        insert into manual_revisions (
          tenant_id, manual_id, revision, firmware_or_software, section, page_ref, source_file, body, approved, created_by
        )
        values (
          ${actor.tenantId}, ${data.manualId}, ${revision}, ${clip(data.firmware, 80)}, ${clip(data.section, 80)},
          ${clip(data.pageRef, 40)}, ${clip(data.sourceFile, 160)}, ${body}, ${false}, ${actor.userId}
        )
        returning id`;
      if (approveNow) {
        await supersedeCurrent(tx, actor.tenantId, data.manualId, row.id);
        await tx`update manual_revisions set approved = true
          where tenant_id = ${actor.tenantId} and id = ${row.id}`;
      }
      await writeAudit(tx, actor.tenantId, actor.userId, "manual_revision", "manual", String(data.manualId), "allowed", String(revision));
      await assertCurrentApprovedCount(tx, actor.tenantId, data.manualId);
      return { id: row.id, revision };
    });
  });

export const approveManualRevision = createServerFn({ method: "POST" })
  .validator((d: { revisionId: number }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await knowledgeActor(context.userId);
    if (!(await canReview(sql, actor))) throw new Error("FORBIDDEN");
    return withTransaction(async (tx) => {
      const [found] = await tx<{ id: number; manual_id: number }>`
        select id, manual_id from manual_revisions
        where tenant_id = ${actor.tenantId} and id = ${data.revisionId}`;
      if (!found) throw new Error("NOT_FOUND");
      await lockManual(tx, actor.tenantId, found.manual_id);
      const [row] = await tx<{
        id: number;
        manual_id: number;
        revision: number;
        approved: boolean;
        superseded_by: number | null;
      }>`select id, manual_id, revision, approved, superseded_by from manual_revisions
        where tenant_id = ${actor.tenantId} and id = ${data.revisionId} for update`;
      if (!row) throw new Error("NOT_FOUND");
      const current = await currentApproved(tx, actor.tenantId, row.manual_id);
      if (row.superseded_by || (current && current.revision > row.revision)) {
        throw new Error("OBSOLETE_DRAFT");
      }
      if (row.approved && current?.id === row.id) return { ok: true, reused: true };
      await supersedeCurrent(tx, actor.tenantId, row.manual_id, row.id);
      if (!row.approved) {
        await tx`update manual_revisions set approved = true
          where tenant_id = ${actor.tenantId} and id = ${row.id}`;
      }
      await writeAudit(tx, actor.tenantId, actor.userId, "manual_approve", "manual_revision", String(row.id), "allowed", "");
      await assertCurrentApprovedCount(tx, actor.tenantId, row.manual_id);
      return { ok: true, reused: false };
    });
  });

export const listManuals = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { sql, actor } = await knowledgeActor(context.userId);
    const reviewer = await canReview(sql, actor);
    const restricted = await canReadRestricted(sql, actor);
    const manuals = await sql<{
      id: number;
      title: string;
      product_model: string;
      language: string;
      access_scope: string;
      current_revision: number | null;
      current_revision_id: number | null;
    }>`select m.id, m.title, m.product_model, m.language, m.access_scope,
        r.revision as current_revision, r.id as current_revision_id
      from manuals m
      left join manual_revisions r
        on r.tenant_id = m.tenant_id and r.manual_id = m.id and r.approved = true and r.superseded_by is null
      where m.tenant_id = ${actor.tenantId}
        and (${restricted} or m.access_scope = 'internal')
      order by m.product_model, m.title`;
    const drafts = reviewer
      ? await sql<{
          id: number;
          manual_id: number;
          revision: number;
          title: string;
          product_model: string;
        }>`select r.id, r.manual_id, r.revision, m.title, m.product_model
          from manual_revisions r
          join manuals m on m.tenant_id = r.tenant_id and m.id = r.manual_id
          where r.tenant_id = ${actor.tenantId} and r.approved = false
          order by r.id desc`
      : [];
    return { manuals, drafts, count: manuals.length };
  });

export const listManualRevisions = createServerFn({ method: "GET" })
  .validator((d: { manualId: number }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await knowledgeActor(context.userId);
    const reviewer = await canReview(sql, actor);
    const restricted = await canReadRestricted(sql, actor);
    const [manual] = await sql<{ id: number; access_scope: string; title: string; product_model: string }>`
      select id, access_scope, title, product_model from manuals
      where tenant_id = ${actor.tenantId} and id = ${data.manualId}`;
    if (!manual) throw new Error("NOT_FOUND");
    if (manual.access_scope === "restricted" && !restricted) throw new Error("FORBIDDEN");
    const revisions = await sql<{
      id: number;
      revision: number;
      firmware_or_software: string;
      section: string;
      page_ref: string;
      source_file: string;
      approved: boolean;
      superseded_by: number | null;
    }>`select id, revision, firmware_or_software, section, page_ref, source_file, approved, superseded_by
      from manual_revisions
      where tenant_id = ${actor.tenantId} and manual_id = ${data.manualId}
        and (${reviewer} or (approved = true and superseded_by is null))
      order by revision desc`;
    return { manual, revisions };
  });

export const createIncident = createServerFn({ method: "POST" })
  .validator((d: {
    symptom: string;
    errorCode?: string;
    productModel?: string;
    softwareVersion?: string;
    context?: string;
    observations?: string;
    failedAttempts?: string;
    relatedTaskId?: number | null;
  }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await knowledgeActor(context.userId);
    const symptom = data.symptom.trim();
    if (!symptom) throw new Error("INVALID_NAME");
    let relatedTaskId: number | null = data.relatedTaskId ?? null;
    if (relatedTaskId != null) {
      const [task] = await sql<{ id: number }>`
        select id from tasks where tenant_id = ${actor.tenantId} and id = ${relatedTaskId}`;
      if (!task) throw new Error("TASK_NOT_FOUND");
    } else {
      relatedTaskId = null;
    }
    const [row] = await sql<{ id: number }>`
      insert into incidents (
        tenant_id, symptom, error_code, product_model, software_version, context, observations,
        failed_attempts, related_task_id, created_by
      )
      values (
        ${actor.tenantId}, ${symptom}, ${clip(data.errorCode, 80)}, ${clip(data.productModel, 80)},
        ${clip(data.softwareVersion, 80)}, ${clip(data.context, 500)}, ${clip(data.observations, 2000)},
        ${clip(data.failedAttempts, 2000)}, ${relatedTaskId}, ${actor.userId}
      )
      returning id`;
    await writeAudit(sql, actor.tenantId, actor.userId, "incident_create", "incident", String(row.id), "allowed", clip(data.errorCode, 80));
    return { id: row.id };
  });

export const resolveIncident = createServerFn({ method: "POST" })
  .validator((d: { incidentId: number; status: "resolved" | "verified"; evidence?: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await knowledgeActor(context.userId);
    if (!(await canReview(sql, actor))) throw new Error("FORBIDDEN");
    if (data.status !== "resolved" && data.status !== "verified") throw new Error("INVALID_STATUS");
    const evidence = data.evidence?.trim() || "";
    if (data.status === "verified" && !evidence) throw new Error("VERIFICATION_REQUIRED");
    const updated = await sql<{ id: number }>`
      update incidents set resolution_status = ${data.status},
        verification_evidence = ${evidence},
        reviewer_id = ${actor.userId}
      where tenant_id = ${actor.tenantId} and id = ${data.incidentId}
      returning id`;
    if (!updated[0]) throw new Error("NOT_FOUND");
    await writeAudit(sql, actor.tenantId, actor.userId, "incident_resolve", "incident", String(data.incidentId), "allowed", data.status);
    return { ok: true };
  });

export const searchKnowledge = createServerFn({ method: "GET" })
  .validator((d: {
    q: string;
    language?: "en" | "ar" | "";
    productModel?: string;
    kind?: "all" | "manual" | "incident";
    resolutionStatus?: "unresolved" | "resolved" | "verified" | "";
  }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await knowledgeActor(context.userId);
    const q = data.q.trim().toLowerCase();
    const language = data.language === "ar" || data.language === "en" ? data.language : "";
    const productModel = (data.productModel ?? "").trim().toLowerCase();
    const kind = data.kind === "manual" || data.kind === "incident" ? data.kind : "all";
    const resolutionStatus =
      data.resolutionStatus === "unresolved" || data.resolutionStatus === "resolved" || data.resolutionStatus === "verified"
        ? data.resolutionStatus
        : "";
    if (q.length < 1 && !productModel) return { manuals: [], incidents: [], count: 0 };
    const restricted = await canReadRestricted(sql, actor);
    const like = q.length > 0 ? `%${escapeLike(q)}%` : "";
    const manuals = kind === "incident" ? [] : await sql<{
      manual_id: number;
      revision_id: number;
      title: string;
      product_model: string;
      revision: number;
      section: string;
      page_ref: string;
      source_file: string;
      firmware_or_software: string;
      language: string;
      access_scope: string;
    }>`select m.id as manual_id, r.id as revision_id, m.title, m.product_model, r.revision, r.section,
        r.page_ref, r.source_file, r.firmware_or_software, m.language, m.access_scope
      from manuals m
      join manual_revisions r on r.tenant_id = m.tenant_id and r.manual_id = m.id
      where m.tenant_id = ${actor.tenantId}
        and r.approved = true and r.superseded_by is null
        and (${restricted} or m.access_scope = 'internal')
        and (${language} = '' or m.language = ${language})
        and (${productModel} = '' or lower(m.product_model) = ${productModel})
        and (
          ${q} = ''
          or lower(m.product_model) = ${q}
          or lower(r.firmware_or_software) = ${q}
          or lower(m.title) like ${like} escape '!'
          or lower(r.body) like ${like} escape '!'
          or lower(r.section) like ${like} escape '!'
          or lower(r.page_ref) like ${like} escape '!'
          or lower(r.source_file) like ${like} escape '!'
        )
      order by m.product_model, r.revision desc`;
    const incidents = kind === "manual" ? [] : await sql<{
      id: number;
      symptom: string;
      error_code: string;
      product_model: string;
      software_version: string;
      resolution_status: string;
      related_task_id: number | null;
    }>`select id, symptom, error_code, product_model, software_version, resolution_status, related_task_id
      from incidents
      where tenant_id = ${actor.tenantId}
        and (${productModel} = '' or lower(product_model) = ${productModel})
        and (${resolutionStatus} = '' or resolution_status = ${resolutionStatus})
        and (
          ${q} = ''
          or lower(error_code) = ${q}
          or lower(product_model) = ${q}
          or lower(software_version) = ${q}
          or lower(symptom) like ${like} escape '!'
          or lower(observations) like ${like} escape '!'
          or lower(context) like ${like} escape '!'
        )
      order by id desc`;
    return {
      manuals: manuals.map((row) => ({ ...row, source: "manual" as const, official: true })),
      incidents: incidents.map((row) => ({
        ...row,
        source: "incident" as const,
        official: false,
        verified_remedy: row.resolution_status === "verified",
      })),
      count: manuals.length + incidents.length,
      asOf: cairoDate(),
    };
  });

export const openManualRevision = createServerFn({ method: "GET" })
  .validator((d: { revisionId: number }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await knowledgeActor(context.userId);
    const reviewer = await canReview(sql, actor);
    const restricted = await canReadRestricted(sql, actor);
    const [row] = await sql<{
      id: number;
      manual_id: number;
      title: string;
      product_model: string;
      revision: number;
      section: string;
      page_ref: string;
      source_file: string;
      firmware_or_software: string;
      language: string;
      body: string;
      approved: boolean;
      superseded_by: number | null;
      access_scope: string;
    }>`select r.id, r.manual_id, m.title, m.product_model, r.revision, r.section, r.page_ref, r.source_file,
        r.firmware_or_software, m.language, r.body, r.approved, r.superseded_by, m.access_scope
      from manual_revisions r
      join manuals m on m.tenant_id = r.tenant_id and m.id = r.manual_id
      where r.tenant_id = ${actor.tenantId} and r.id = ${data.revisionId}`;
    if (!row) throw new Error("NOT_FOUND");
    if (row.access_scope === "restricted" && !restricted) throw new Error("FORBIDDEN");
    if ((!row.approved || row.superseded_by) && !reviewer) throw new Error("NOT_FOUND");
    return { ...row, source: "manual" as const, official: true };
  });

export const openIncident = createServerFn({ method: "GET" })
  .validator((d: { incidentId: number }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await knowledgeActor(context.userId);
    const [row] = await sql<{
      id: number;
      symptom: string;
      error_code: string;
      product_model: string;
      software_version: string;
      context: string;
      observations: string;
      failed_attempts: string;
      resolution_status: string;
      verification_evidence: string;
      reviewer_id: string | null;
      related_task_id: number | null;
      created_by: string;
    }>`select id, symptom, error_code, product_model, software_version, context, observations, failed_attempts,
        resolution_status, verification_evidence, reviewer_id, related_task_id, created_by
      from incidents where tenant_id = ${actor.tenantId} and id = ${data.incidentId}`;
    if (!row) throw new Error("NOT_FOUND");
    return {
      ...row,
      source: "incident" as const,
      official: false,
      verified_remedy: row.resolution_status === "verified",
    };
  });

export const listIncidents = createServerFn({ method: "GET" })
  .validator((d: { resolutionStatus?: "unresolved" | "resolved" | "verified" | "" }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await knowledgeActor(context.userId);
    const resolutionStatus =
      data.resolutionStatus === "unresolved" || data.resolutionStatus === "resolved" || data.resolutionStatus === "verified"
        ? data.resolutionStatus
        : "";
    const rows = await sql<{
      id: number;
      symptom: string;
      error_code: string;
      product_model: string;
      resolution_status: string;
      related_task_id: number | null;
    }>`select id, symptom, error_code, product_model, resolution_status, related_task_id
      from incidents
      where tenant_id = ${actor.tenantId}
        and (${resolutionStatus} = '' or resolution_status = ${resolutionStatus})
      order by id desc`;
    return { rows, count: rows.length };
  });
