import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, withTransaction } from "@/lib/db";
import { requireAdmin, requireDesk } from "./admin-guard";
import { requireSite } from "./access";
import { requireModule, writeAudit } from "./platform";

export const listProjects = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await requireDesk(context.userId);
    const sql = await getSql();
    await requireModule(sql, context.tenantId, "projects");
    const customers = await sql<{ id: number; name: string }>`
      select id, name from customers where tenant_id = ${context.tenantId} and archived_at is null order by name`;
    const contacts = await sql<{ id: number; customer_id: number; full_name: string; phone: string | null }>`
      select id, customer_id, full_name, phone from contacts where tenant_id = ${context.tenantId} order by full_name`;
    const projects = await sql<{
      id: number;
      name: string;
      status: string;
      customer_id: number | null;
      quotation_revision_id: number | null;
    }>`select id, name, status, customer_id, quotation_revision_id
      from projects where tenant_id = ${context.tenantId} order by id desc`;
    const links = await sql<{ project_id: number; site_id: number; site_name: string }>`
      select ps.project_id, ps.site_id, s.name as site_name
      from project_sites ps join sites s on s.tenant_id = ps.tenant_id and s.id = ps.site_id
      where ps.tenant_id = ${context.tenantId}`;
    const quotes = await sql<{ id: number; customer_id: number; revision_code: string; status: string }>`
      select id, customer_id, revision_code, status from quotation_revisions
      where tenant_id = ${context.tenantId} order by id desc`;
    return { customers, contacts, projects, links, quotes };
  });

export const createCustomer = createServerFn({ method: "POST" })
  .validator((d: { name: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const name = data.name.trim();
    if (name.length < 1 || name.length > 120) throw new Error("INVALID_NAME");
    const sql = await getSql();
    await requireModule(sql, context.tenantId, "projects");
    const [row] = await sql<{ id: number }>`
      insert into customers (tenant_id, name) values (${context.tenantId}, ${name}) returning id`;
    await writeAudit(sql, context.tenantId, context.userId, "customer_create", "customer", String(row.id), "allowed", name);
    return { id: row.id };
  });

export const createContact = createServerFn({ method: "POST" })
  .validator((d: { customerId: number; fullName: string; phone?: string; email?: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const fullName = data.fullName.trim();
    if (fullName.length < 1) throw new Error("INVALID_NAME");
    const sql = await getSql();
    const [customer] = await sql`select id from customers
      where tenant_id = ${context.tenantId} and id = ${data.customerId}`;
    if (!customer) throw new Error("CUSTOMER_NOT_FOUND");
    const [row] = await sql<{ id: number }>`
      insert into contacts (tenant_id, customer_id, full_name, phone, email)
      values (${context.tenantId}, ${data.customerId}, ${fullName}, ${data.phone?.trim() || null}, ${data.email?.trim() || null})
      returning id`;
    return { id: row.id };
  });

export const createQuotationRevision = createServerFn({ method: "POST" })
  .validator((d: { customerId: number; revisionCode: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const code = data.revisionCode.trim();
    if (!code) throw new Error("INVALID_REVISION");
    const sql = await getSql();
    const [customer] = await sql`select id from customers
      where tenant_id = ${context.tenantId} and id = ${data.customerId}`;
    if (!customer) throw new Error("CUSTOMER_NOT_FOUND");
    const [row] = await sql<{ id: number }>`
      insert into quotation_revisions (tenant_id, customer_id, revision_code)
      values (${context.tenantId}, ${data.customerId}, ${code}) returning id`;
    return { id: row.id };
  });

export const approveQuotationRevision = createServerFn({ method: "POST" })
  .validator((d: { quotationId: number }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const sql = await getSql();
    const updated = await sql<{ id: number }>`
      update quotation_revisions set status = 'approved', approved_at = now()
      where tenant_id = ${context.tenantId} and id = ${data.quotationId} and status = 'draft'
      returning id`;
    if (!updated[0]) throw new Error("QUOTE_NOT_DRAFT");
    await writeAudit(sql, context.tenantId, context.userId, "quote_approve", "quotation", String(data.quotationId), "allowed", "");
    return { ok: true };
  });

export const convertQuotationToProject = createServerFn({ method: "POST" })
  .validator((d: { quotationId: number; name: string; siteId?: number | null }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const name = data.name.trim();
    if (!name) throw new Error("INVALID_NAME");
    return withTransaction(async (sql) => {
      await requireModule(sql, context.tenantId, "projects");
      const [quote] = await sql<{ id: number; customer_id: number; status: string }>`
        select id, customer_id, status from quotation_revisions
        where tenant_id = ${context.tenantId} and id = ${data.quotationId} for update`;
      if (!quote) throw new Error("QUOTE_NOT_FOUND");
      if (quote.status !== "approved") throw new Error("QUOTE_NOT_APPROVED");
      const [existing] = await sql<{ id: number }>`
        select id from projects where tenant_id = ${context.tenantId} and quotation_revision_id = ${quote.id}`;
      if (existing) return { id: existing.id, reused: true };
      const [project] = await sql<{ id: number }>`
        insert into projects (tenant_id, customer_id, quotation_revision_id, name, status)
        values (${context.tenantId}, ${quote.customer_id}, ${quote.id}, ${name}, 'active')
        returning id`;
      if (data.siteId) {
        await requireSite(sql, context.tenantId, data.siteId);
        await sql`insert into project_sites (tenant_id, project_id, site_id)
          values (${context.tenantId}, ${project.id}, ${data.siteId})`;
      }
      await writeAudit(sql, context.tenantId, context.userId, "project_convert", "project", String(project.id), "allowed", String(quote.id));
      return { id: project.id, reused: false };
    });
  });

export const createProject = createServerFn({ method: "POST" })
  .validator((d: { name: string; customerId?: number | null; siteId?: number | null }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const name = data.name.trim();
    if (!name) throw new Error("INVALID_NAME");
    return withTransaction(async (sql) => {
      await requireModule(sql, context.tenantId, "projects");
      if (data.customerId) {
        const [customer] = await sql`select id from customers
          where tenant_id = ${context.tenantId} and id = ${data.customerId}`;
        if (!customer) throw new Error("CUSTOMER_NOT_FOUND");
      }
      const [project] = await sql<{ id: number }>`
        insert into projects (tenant_id, customer_id, name, status)
        values (${context.tenantId}, ${data.customerId ?? null}, ${name}, 'planned')
        returning id`;
      if (data.siteId) {
        await requireSite(sql, context.tenantId, data.siteId);
        await sql`insert into project_sites (tenant_id, project_id, site_id)
          values (${context.tenantId}, ${project.id}, ${data.siteId})`;
      }
      return { id: project.id };
    });
  });

export const linkProjectSite = createServerFn({ method: "POST" })
  .validator((d: { projectId: number; siteId: number }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const sql = await getSql();
    const [project] = await sql`select id from projects
      where tenant_id = ${context.tenantId} and id = ${data.projectId}`;
    if (!project) throw new Error("PROJECT_NOT_FOUND");
    await requireSite(sql, context.tenantId, data.siteId);
    await sql`insert into project_sites (tenant_id, project_id, site_id)
      values (${context.tenantId}, ${data.projectId}, ${data.siteId})
      on conflict do nothing`;
    return { ok: true };
  });

export const setAssignmentProject = createServerFn({ method: "POST" })
  .validator((d: { assignmentId: number; projectId: number | null }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const sql = await getSql();
    if (data.projectId) {
      const [project] = await sql`select id from projects
        where tenant_id = ${context.tenantId} and id = ${data.projectId}`;
      if (!project) throw new Error("PROJECT_NOT_FOUND");
    }
    const updated = await sql<{ id: number }>`
      update assignments set project_id = ${data.projectId}
      where tenant_id = ${context.tenantId} and id = ${data.assignmentId}
      returning id`;
    if (!updated[0]) throw new Error("ASSIGNMENT_NOT_FOUND");
    return { ok: true };
  });
