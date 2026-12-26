import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, type Sql } from "@/lib/db";
import { cairoDate } from "@/lib/geo";
import { requireAdmin, requireDesk } from "./admin-guard";
import { requireActor } from "./tenant";
import { canSeeAll } from "./types";

export const MODULE_KEYS = [
  "field_operations",
  "workforce",
  "projects",
  "contracts",
  "knowledge",
] as const;

export type ModuleKey = (typeof MODULE_KEYS)[number];

export async function writeAudit(
  sql: Sql,
  tenantId: number,
  actorId: string | null,
  kind: string,
  targetKind: string | null,
  targetId: string | null,
  outcome: "allowed" | "denied",
  reason: string,
) {
  await sql`insert into audit_events (tenant_id, actor_id, kind, target_kind, target_id, outcome, reason)
    values (${tenantId}, ${actorId}, ${kind}, ${targetKind}, ${targetId}, ${outcome}, ${reason.slice(0, 240)})`;
}

export async function moduleEnabled(sql: Sql, tenantId: number, key: ModuleKey) {
  const [row] = await sql<{ enabled: boolean }>`
    select enabled from module_settings where tenant_id = ${tenantId} and module_key = ${key}`;
  return row?.enabled ?? true;
}

export async function requireModule(sql: Sql, tenantId: number, key: ModuleKey) {
  if (!(await moduleEnabled(sql, tenantId, key))) throw new Error("MODULE_DISABLED");
}

export const listAuditEvents = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await requireDesk(context.userId);
    const sql = await getSql();
    const rows = await sql<{
      id: number;
      actor_id: string | null;
      kind: string;
      target_kind: string | null;
      target_id: string | null;
      outcome: string;
      reason: string;
      created_at: string;
    }>`select id, actor_id, kind, target_kind, target_id, outcome, reason, created_at::text as created_at
      from audit_events where tenant_id = ${context.tenantId}
      order by id desc limit 200`;
    return { rows };
  });

export const listModules = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await requireDesk(context.userId);
    const sql = await getSql();
    const overrides = await sql<{ module_key: string; enabled: boolean }>`
      select module_key, enabled from module_settings where tenant_id = ${context.tenantId}`;
    const map = new Map(overrides.map((r) => [r.module_key, r.enabled]));
    return {
      modules: MODULE_KEYS.map((key) => ({ key, enabled: map.get(key) ?? true })),
    };
  });

export const setModuleEnabled = createServerFn({ method: "POST" })
  .validator((d: { key: ModuleKey; enabled: boolean }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    if (!MODULE_KEYS.includes(data.key)) throw new Error("UNKNOWN_MODULE");
    const sql = await getSql();
    await sql`insert into module_settings (tenant_id, module_key, enabled, updated_at)
      values (${context.tenantId}, ${data.key}, ${data.enabled}, now())
      on conflict (tenant_id, module_key) do update set enabled = excluded.enabled, updated_at = now()`;
    await writeAudit(sql, context.tenantId, context.userId, "module_set", "module", data.key, "allowed", String(data.enabled));
    return { ok: true };
  });

export const addRecordComment = createServerFn({ method: "POST" })
  .validator((d: { recordKind: string; recordId: string; body: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const actor = await requireActor(sql, context.userId);
    const body = data.body.trim();
    if (body.length < 1 || body.length > 2000) throw new Error("INVALID_COMMENT");
    await assertCommentTarget(sql, actor.tenantId, actor.userId, actor.role, data.recordKind, data.recordId);
    const [row] = await sql<{ id: number }>`
      insert into record_comments (tenant_id, record_kind, record_id, author_id, body)
      values (${actor.tenantId}, ${data.recordKind}, ${data.recordId}, ${actor.userId}, ${body})
      returning id`;
    return { id: row.id };
  });

export const listRecordComments = createServerFn({ method: "GET" })
  .validator((d: { recordKind: string; recordId: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const actor = await requireActor(sql, context.userId);
    await assertCommentTarget(sql, actor.tenantId, actor.userId, actor.role, data.recordKind, data.recordId);
    const rows = await sql<{ id: number; author_id: string; body: string; created_at: string }>`
      select id, author_id, body, created_at::text as created_at from record_comments
      where tenant_id = ${actor.tenantId} and record_kind = ${data.recordKind} and record_id = ${data.recordId}
      order by id`;
    return { rows };
  });

async function assertCommentTarget(
  sql: Sql,
  tenantId: number,
  userId: string,
  role: string,
  kind: string,
  id: string,
) {
  if (kind === "contract_case") {
    const [row] = await sql`select id from contract_cases where tenant_id = ${tenantId} and id = ${Number(id)}`;
    if (!row) throw new Error("NOT_FOUND");
    if (canSeeAll(role)) return;
    const [grant] = await sql`select id from scoped_grants
      where tenant_id = ${tenantId} and user_id = ${userId} and revoked_at is null
        and grant_kind in ('contract_presales','contract_installation','contract_status_read','hr_staffing_read')
        and starts_on <= ${cairoDate()}::date
        and (ends_on is null or ends_on >= ${cairoDate()}::date)`;
    if (!grant) throw new Error("FORBIDDEN");
    return;
  }
  if (kind === "incident") {
    const [row] = await sql`select id from incidents where tenant_id = ${tenantId} and id = ${Number(id)}`;
    if (!row) throw new Error("NOT_FOUND");
    return;
  }
  throw new Error("UNKNOWN_RECORD");
}

export const createDelegation = createServerFn({ method: "POST" })
  .validator((d: { workflow: string; toUserId: string; startsOn?: string; endsOn?: string | null }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    if (!["leave", "expense", "report", "contract", "privilege"].includes(data.workflow)) {
      throw new Error("UNKNOWN_WORKFLOW");
    }
    if (data.toUserId === context.userId) throw new Error("SELF_DELEGATION");
    const sql = await getSql();
    const [target] = await sql`select user_id from profiles
      where tenant_id = ${context.tenantId} and user_id = ${data.toUserId} and active = true`;
    if (!target) throw new Error("WORKER_NOT_FOUND");
    const startsOn = data.startsOn && /^\d{4}-\d{2}-\d{2}$/.test(data.startsOn) ? data.startsOn : cairoDate();
    const endsOn = data.endsOn && /^\d{4}-\d{2}-\d{2}$/.test(data.endsOn) ? data.endsOn : null;
    const [row] = await sql<{ id: number }>`
      insert into approval_delegations (tenant_id, workflow, from_user_id, to_user_id, starts_on, ends_on)
      values (${context.tenantId}, ${data.workflow}, ${context.userId}, ${data.toUserId}, ${startsOn}::date, ${endsOn}::date)
      returning id`;
    await writeAudit(sql, context.tenantId, context.userId, "delegation_create", "delegation", String(row.id), "allowed", data.workflow);
    return { id: row.id };
  });

export const listDelegations = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await requireDesk(context.userId);
    const sql = await getSql();
    const rows = await sql<{
      id: number;
      workflow: string;
      from_user_id: string;
      to_user_id: string;
      starts_on: string;
      ends_on: string | null;
      revoked_at: string | null;
    }>`select id, workflow, from_user_id, to_user_id, starts_on::text as starts_on,
        ends_on::text as ends_on, revoked_at::text as revoked_at
      from approval_delegations where tenant_id = ${context.tenantId} order by id desc`;
    return { rows };
  });

export async function activeDelegation(
  sql: Sql,
  tenantId: number,
  workflow: string,
  actorId: string,
  on: string,
) {
  const [row] = await sql<{ id: number }>`
    select id from approval_delegations
    where tenant_id = ${tenantId} and workflow = ${workflow} and to_user_id = ${actorId}
      and revoked_at is null and starts_on <= ${on}::date
      and (ends_on is null or ends_on >= ${on}::date)
    limit 1`;
  return row ?? null;
}
