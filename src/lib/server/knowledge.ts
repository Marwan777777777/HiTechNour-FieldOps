import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { cairoDate } from "@/lib/geo";
import { requireAdmin } from "./admin-guard";
import { requireActor } from "./tenant";
import { canSeeAll } from "./types";
import { hasGrant } from "./grants";
import { requireModule, writeAudit } from "./platform";

async function knowledgeActor(userId: string) {
  const sql = await getSql();
  const actor = await requireActor(sql, userId);
  await requireModule(sql, actor.tenantId, "knowledge");
  return { sql, actor };
}

export const createManual = createServerFn({ method: "POST" })
  .validator((d: { title: string; productModel: string; language?: "en" | "ar"; accessScope?: "internal" | "restricted" }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await knowledgeActor(context.userId);
    if (actor.role !== "admin" && !(await hasGrant(sql, actor.tenantId, actor.userId, "knowledge_review"))) {
      throw new Error("FORBIDDEN");
    }
    const title = data.title.trim();
    const productModel = data.productModel.trim();
    if (!title || !productModel) throw new Error("INVALID_NAME");
    const [row] = await sql<{ id: number }>`
      insert into manuals (tenant_id, title, product_model, language, access_scope, custodian_id)
      values (${actor.tenantId}, ${title}, ${productModel}, ${data.language === "ar" ? "ar" : "en"},
        ${data.accessScope === "restricted" ? "restricted" : "internal"}, ${actor.userId})
      returning id`;
    return { id: row.id };
  });

export const addManualRevision = createServerFn({ method: "POST" })
  .validator((d: { manualId: number; body: string; firmware?: string; section?: string; approve?: boolean }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await knowledgeActor(context.userId);
    if (actor.role !== "admin" && !(await hasGrant(sql, actor.tenantId, actor.userId, "knowledge_review"))) {
      throw new Error("FORBIDDEN");
    }
    const [manual] = await sql<{ id: number }>`
      select id from manuals where tenant_id = ${actor.tenantId} and id = ${data.manualId}`;
    if (!manual) throw new Error("MANUAL_NOT_FOUND");
    const [latest] = await sql<{ revision: number }>`
      select coalesce(max(revision), 0)::int as revision from manual_revisions
      where tenant_id = ${actor.tenantId} and manual_id = ${data.manualId}`;
    const revision = (latest?.revision ?? 0) + 1;
    const approved = data.approve === true && (actor.role === "admin" || (await hasGrant(sql, actor.tenantId, actor.userId, "knowledge_review")));
    const [row] = await sql<{ id: number }>`
      insert into manual_revisions (tenant_id, manual_id, revision, firmware_or_software, section, body, approved, created_by)
      values (${actor.tenantId}, ${data.manualId}, ${revision}, ${data.firmware?.trim() || ""}, ${data.section?.trim() || ""},
        ${data.body.trim()}, ${approved}, ${actor.userId})
      returning id`;
    if (revision > 1) {
      await sql`update manual_revisions set superseded_by = ${row.id}
        where tenant_id = ${actor.tenantId} and manual_id = ${data.manualId} and revision = ${revision - 1}`;
    }
    await writeAudit(sql, actor.tenantId, actor.userId, "manual_revision", "manual", String(data.manualId), "allowed", String(revision));
    return { id: row.id, revision };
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
  }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await knowledgeActor(context.userId);
    const symptom = data.symptom.trim();
    if (!symptom) throw new Error("INVALID_NAME");
    const [row] = await sql<{ id: number }>`
      insert into incidents (tenant_id, symptom, error_code, product_model, software_version, context, observations, failed_attempts, created_by)
      values (${actor.tenantId}, ${symptom}, ${data.errorCode?.trim() || ""}, ${data.productModel?.trim() || ""},
        ${data.softwareVersion?.trim() || ""}, ${data.context?.trim() || ""}, ${data.observations?.trim() || ""},
        ${data.failedAttempts?.trim() || ""}, ${actor.userId})
      returning id`;
    return { id: row.id };
  });

export const resolveIncident = createServerFn({ method: "POST" })
  .validator((d: { incidentId: number; status: "resolved" | "verified"; evidence?: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const sql = await getSql();
    if (data.status === "verified" && !data.evidence?.trim()) throw new Error("VERIFICATION_REQUIRED");
    const updated = await sql<{ id: number }>`
      update incidents set resolution_status = ${data.status},
        verification_evidence = ${data.evidence?.trim() || ""},
        reviewer_id = ${context.userId}
      where tenant_id = ${context.tenantId} and id = ${data.incidentId}
      returning id`;
    if (!updated[0]) throw new Error("NOT_FOUND");
    return { ok: true };
  });

export const searchKnowledge = createServerFn({ method: "GET" })
  .validator((d: { q: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await knowledgeActor(context.userId);
    const q = data.q.trim().toLowerCase();
    if (q.length < 1) return { manuals: [], incidents: [], count: 0 };
    const reviewer = canSeeAll(actor.role) || (await hasGrant(sql, actor.tenantId, actor.userId, "knowledge_review"));
    const manuals = await sql<{
      manual_id: number;
      revision_id: number;
      title: string;
      product_model: string;
      revision: number;
      section: string;
      language: string;
    }>`select m.id as manual_id, r.id as revision_id, m.title, m.product_model, r.revision, r.section, m.language
      from manuals m
      join manual_revisions r on r.tenant_id = m.tenant_id and r.manual_id = m.id
      where m.tenant_id = ${actor.tenantId}
        and r.approved = true and r.superseded_by is null
        and (${reviewer} or m.access_scope = 'internal')
        and (
          lower(m.product_model) like ${"%" + q + "%"}
          or lower(m.title) like ${"%" + q + "%"}
          or lower(r.body) like ${"%" + q + "%"}
          or lower(r.section) like ${"%" + q + "%"}
        )
      order by m.product_model, r.revision desc`;
    const incidents = await sql<{
      id: number;
      symptom: string;
      error_code: string;
      product_model: string;
      resolution_status: string;
    }>`select id, symptom, error_code, product_model, resolution_status
      from incidents
      where tenant_id = ${actor.tenantId}
        and (
          lower(error_code) = ${q}
          or lower(product_model) like ${"%" + q + "%"}
          or lower(symptom) like ${"%" + q + "%"}
          or lower(observations) like ${"%" + q + "%"}
        )
      order by id desc`;
    return { manuals, incidents, count: manuals.length + incidents.length, asOf: cairoDate() };
  });

export const openManualRevision = createServerFn({ method: "GET" })
  .validator((d: { revisionId: number }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await knowledgeActor(context.userId);
    const reviewer = canSeeAll(actor.role) || (await hasGrant(sql, actor.tenantId, actor.userId, "knowledge_review"));
    const [row] = await sql<{
      id: number;
      title: string;
      product_model: string;
      revision: number;
      section: string;
      body: string;
      approved: boolean;
      superseded_by: number | null;
      access_scope: string;
    }>`select r.id, m.title, m.product_model, r.revision, r.section, r.body, r.approved, r.superseded_by, m.access_scope
      from manual_revisions r
      join manuals m on m.tenant_id = r.tenant_id and m.id = r.manual_id
      where r.tenant_id = ${actor.tenantId} and r.id = ${data.revisionId}`;
    if (!row) throw new Error("NOT_FOUND");
    if (!row.approved || row.superseded_by) throw new Error("NOT_FOUND");
    if (row.access_scope === "restricted" && !reviewer) throw new Error("FORBIDDEN");
    return row;
  });
