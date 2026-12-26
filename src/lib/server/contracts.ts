import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, withTransaction, type Sql } from "@/lib/db";
import { denySelfApproval } from "./access";
import { requireActor } from "./tenant";
import { canSeeAll } from "./types";
import { activeGrantHolders, hasGrant } from "./grants";
import { requireModule, writeAudit } from "./platform";
import { notifyAndPush } from "./notify";
import { t, type Locale } from "@/lib/i18n";

type Access = {
  commercial: boolean;
  presales: boolean;
  installation: boolean;
  status: boolean;
  hr: boolean;
  staffing: boolean;
  allowed: boolean;
  canWrite: boolean;
  canReview: boolean;
  canRequestStaffing: boolean;
};

type CaseRow = {
  id: number;
  title: string;
  status: string;
  current_revision: number;
  site_id: number | null;
  project_id: number | null;
  created_by: string;
};

type StatusCase = {
  id: number;
  title: string;
  status: string;
  current_revision: number;
};

type RevisionRow = {
  case_id: number;
  revision: number;
  scope: string;
  prerequisites: string;
  open_questions: string;
  commercial_note: string;
  created_by: string;
};

type ReviewRow = {
  case_id: number;
  revision: number;
  reviewer_id: string;
  decision: string;
  issues: string;
};

type StaffingRow = {
  id: number;
  case_id: number;
  revision: number;
  starts_on: string;
  ends_on: string;
  headcount: number;
  skills: string;
  site_id: number | null;
  access_requirements: string;
  status: string;
};

const STATUS_ONLY_CASE_KEYS = ["id", "title", "status", "current_revision"] as const;

async function actorOf(userId: string) {
  const sql = await getSql();
  return { sql, actor: await requireActor(sql, userId) };
}

async function contractAccessOf(
  sql: Sql,
  tenantId: number,
  userId: string,
  role: string,
): Promise<Access> {
  if (canSeeAll(role)) {
    const admin = role === "admin";
    return {
      commercial: true,
      presales: admin,
      installation: admin,
      status: true,
      hr: false,
      staffing: true,
      allowed: true,
      canWrite: admin,
      canReview: admin,
      canRequestStaffing: admin,
    };
  }
  const presales = await hasGrant(sql, tenantId, userId, "contract_presales");
  const installation = await hasGrant(sql, tenantId, userId, "contract_installation");
  const status = await hasGrant(sql, tenantId, userId, "contract_status_read");
  const hr = await hasGrant(sql, tenantId, userId, "hr_staffing_read");
  const allowed = presales || installation || status || hr;
  return {
    commercial: presales,
    presales,
    installation,
    status,
    hr,
    staffing: presales || installation || hr || canSeeAll(role),
    allowed,
    canWrite: presales,
    canReview: installation,
    canRequestStaffing: presales,
  };
}

async function requireContractAccess(sql: Sql, tenantId: number, userId: string, role: string) {
  await requireModule(sql, tenantId, "contracts");
  const access = await contractAccessOf(sql, tenantId, userId, role);
  if (!access.allowed) throw new Error("FORBIDDEN");
  return access;
}

function hrOnly(access: Access, role: string) {
  return access.hr && !access.commercial && !access.installation && !access.status && !canSeeAll(role);
}

function statusOnly(access: Access, role: string) {
  return access.status && !access.commercial && !access.installation && !access.hr && !canSeeAll(role);
}

function statusHrCombined(access: Access, role: string) {
  return access.status && access.hr && !access.commercial && !access.installation && !canSeeAll(role);
}

function allowlistedStatusCase(row: CaseRow): StatusCase {
  const projected = {
    id: row.id,
    title: row.title,
    status: row.status,
    current_revision: row.current_revision,
  };
  for (const key of Object.keys(projected)) {
    if (!STATUS_ONLY_CASE_KEYS.includes(key as (typeof STATUS_ONLY_CASE_KEYS)[number])) {
      throw new Error("FORBIDDEN");
    }
  }
  return projected;
}

function localeOf(value: string | null | undefined): Locale {
  return value === "ar" ? "ar" : "en";
}

function staffingNoticeBody(locale: Locale, title: string, headcount: number) {
  return `${title}: ${headcount} ${t(locale, "notifyStaffingBody")}`.slice(0, 240);
}

function staffingWithdrawnBody(locale: Locale, title: string) {
  return `${title}: ${t(locale, "notifyStaffingWithdrawnBody")}`.slice(0, 240);
}

async function notifyContract(
  sql: Sql,
  tenantId: number,
  userIds: string[],
  kind: string,
  render: (locale: Locale) => { title: string; body: string },
) {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (!unique.length) return;
  const recipients = await sql<{ user_id: string; locale: string }>`
    select user_id, locale from profiles
    where tenant_id = ${tenantId} and user_id = any(${unique}::text[])`;
  const grouped = new Map<Locale, string[]>();
  for (const row of recipients) {
    const locale = localeOf(row.locale);
    grouped.set(locale, [...(grouped.get(locale) ?? []), row.user_id]);
  }
  for (const [locale, ids] of grouped) {
    const payload = render(locale);
    await notifyAndPush(sql, tenantId, ids, payload.title, payload.body, kind);
  }
}

async function replaceStaffingNotifications(
  sql: Sql,
  tenantId: number,
  title: string,
  headcount: number,
) {
  const recipients = await sql<{ id: number; locale: string }>`
    select n.id, p.locale
    from notifications n
    join profiles p on p.user_id = n.user_id
    where p.tenant_id = ${tenantId} and n.kind = 'contract'
      and n.title in (${t("en", "notifyStaffingRequest")}, ${t("ar", "notifyStaffingRequest")})
      and n.body in (${staffingNoticeBody("en", title, headcount)}, ${staffingNoticeBody("ar", title, headcount)})`;
  for (const row of recipients) {
    const locale = localeOf(row.locale);
    await sql`update notifications
      set title = ${t(locale, "notifyStaffingWithdrawn")},
          body = ${staffingWithdrawnBody(locale, title)},
          read = false
      where id = ${row.id}`;
  }
}

async function requireSite(sql: Sql, tenantId: number, siteId: number | null | undefined) {
  if (siteId == null) return null;
  const [site] = await sql<{ id: number }>`select id from sites where tenant_id = ${tenantId} and id = ${siteId}`;
  if (!site) throw new Error("SITE_NOT_FOUND");
  return site.id;
}

async function loadContractDesk(sql: Sql, tenantId: number, userId: string, role: string) {
  const access = await requireContractAccess(sql, tenantId, userId, role);
  const limitedHr = hrOnly(access, role);
  const limitedStatus = statusOnly(access, role);
  const combinedStatusHr = statusHrCombined(access, role);
  const cases = await sql<CaseRow>`select id, title, status, current_revision, site_id, project_id, created_by
    from contract_cases where tenant_id = ${tenantId} order by id desc`;
  const visible = limitedHr
    ? cases.filter((c) => c.status === "staffing_requested")
    : access.installation && !access.commercial && !access.status && !canSeeAll(role)
      ? cases.filter((c) => c.status !== "draft")
      : cases;
  const visibleIds = new Set(visible.map((c) => c.id));
  const projectedCases = limitedStatus || combinedStatusHr ? visible.map(allowlistedStatusCase) : visible;
  const staffing = limitedStatus
    ? []
    : (await sql<StaffingRow>`select id, case_id, revision, starts_on::text as starts_on, ends_on::text as ends_on,
      headcount, skills, site_id, access_requirements, status
    from staffing_requests where tenant_id = ${tenantId} and status = 'requested'`)
    .filter((row) => visibleIds.has(row.case_id));
  const revisions = limitedStatus || combinedStatusHr || limitedHr
    ? []
    : (access.commercial
      ? await sql<RevisionRow>`select case_id, revision, scope, prerequisites, open_questions, commercial_note, created_by
          from contract_revisions where tenant_id = ${tenantId}`
      : await sql<RevisionRow>`select case_id, revision, scope, prerequisites, open_questions, '' as commercial_note, created_by
          from contract_revisions where tenant_id = ${tenantId}`
    ).filter((row) => visibleIds.has(row.case_id));
  const reviews = limitedHr || limitedStatus || combinedStatusHr
    ? []
    : (await sql<ReviewRow>`select case_id, revision, reviewer_id, decision, issues
        from contract_reviews where tenant_id = ${tenantId} order by id`).filter((row) => visibleIds.has(row.case_id));
  const sites = access.canWrite || access.canRequestStaffing || canSeeAll(role)
    ? await sql<{ id: number; name: string }>`
        select id, name from sites where tenant_id = ${tenantId} and active = true order by name`
    : [];
  return {
    cases: projectedCases,
    staffing,
    revisions,
    reviews,
    sites,
    access,
    actorId: userId,
    count: projectedCases.length,
  };
}

async function loadStaffingRows(sql: Sql, tenantId: number) {
  return sql<{
    id: number;
    case_id: number;
    title: string;
    starts_on: string;
    ends_on: string;
    headcount: number;
    skills: string;
    site_id: number | null;
    site_name: string | null;
    access_requirements: string;
    status: string;
  }>`select r.id, r.case_id, c.title, r.starts_on::text as starts_on, r.ends_on::text as ends_on,
      r.headcount, r.skills, r.site_id, s.name as site_name, r.access_requirements, r.status
    from staffing_requests r
    join contract_cases c on c.tenant_id = r.tenant_id and c.id = r.case_id
    left join sites s on s.tenant_id = r.tenant_id and s.id = r.site_id
    where r.tenant_id = ${tenantId} and r.status = 'requested'
    order by r.id desc`;
}

export const contractAccess = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { sql, actor } = await actorOf(context.userId);
    await requireModule(sql, actor.tenantId, "contracts");
    return contractAccessOf(sql, actor.tenantId, actor.userId, actor.role);
  });

export const listContractCases = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { sql, actor } = await actorOf(context.userId);
    return loadContractDesk(sql, actor.tenantId, actor.userId, actor.role);
  });

export const createContractCase = createServerFn({ method: "POST" })
  .validator((d: {
    title: string;
    siteId?: number | null;
    scope?: string;
    prerequisites?: string;
    openQuestions?: string;
    commercialNote?: string;
  }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await actorOf(context.userId);
    await requireModule(sql, actor.tenantId, "contracts");
    if (actor.role !== "admin" && !(await hasGrant(sql, actor.tenantId, actor.userId, "contract_presales"))) {
      throw new Error("FORBIDDEN");
    }
    const title = data.title.trim();
    if (!title) throw new Error("INVALID_NAME");
    const siteId = await requireSite(sql, actor.tenantId, data.siteId ?? null);
    return withTransaction(async (tx) => {
      const [row] = await tx<{ id: number }>`
        insert into contract_cases (tenant_id, title, site_id, created_by)
        values (${actor.tenantId}, ${title}, ${siteId}, ${actor.userId})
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
    await requireModule(sql, actor.tenantId, "contracts");
    if (actor.role !== "admin" && !(await hasGrant(sql, actor.tenantId, actor.userId, "contract_presales"))) {
      throw new Error("FORBIDDEN");
    }
    return withTransaction(async (tx) => {
      const [row] = await tx<{ id: number; title: string; status: string; current_revision: number }>`
        select id, title, status, current_revision from contract_cases
        where tenant_id = ${actor.tenantId} and id = ${data.caseId} for update`;
      if (!row) throw new Error("NOT_FOUND");
      if (row.status !== "draft" && row.status !== "returned") throw new Error("INVALID_TRANSITION");
      const [revision] = await tx<{ scope: string }>`
        select scope from contract_revisions
        where tenant_id = ${actor.tenantId} and case_id = ${row.id} and revision = ${row.current_revision}`;
      if (!revision?.scope.trim()) throw new Error("SCOPE_REQUIRED");
      const [reviewed] = await tx<{ id: number }>`
        select id from contract_reviews
        where tenant_id = ${actor.tenantId} and case_id = ${row.id} and revision = ${row.current_revision}`;
      if (reviewed) throw new Error("REVISION_REQUIRED");
      await tx`update contract_cases set status = 'submitted'
        where tenant_id = ${actor.tenantId} and id = ${row.id}`;
      await writeAudit(tx, actor.tenantId, actor.userId, "contract_submit", "contract_case", String(row.id), "allowed", "");
      const recipients = (await activeGrantHolders(tx, actor.tenantId, "contract_installation")).filter((id) => id !== actor.userId);
      await notifyContract(tx, actor.tenantId, recipients, "contract", (locale) => ({
        title: t(locale, "notifyReviewRequested"),
        body: row.title,
      }));
      return { ok: true };
    });
  });

export const reviewContractCase = createServerFn({ method: "POST" })
  .validator((d: {
    caseId: number;
    decision: "accepted" | "returned";
    issues?: string;
    expectedRevision: number;
    expectedStatus: string;
  }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await actorOf(context.userId);
    await requireModule(sql, actor.tenantId, "contracts");
    if (actor.role !== "admin" && !(await hasGrant(sql, actor.tenantId, actor.userId, "contract_installation"))) {
      throw new Error("FORBIDDEN");
    }
    if (!Number.isInteger(data.expectedRevision) || data.expectedRevision < 1) throw new Error("STALE_REVIEW");
    if (data.expectedStatus !== "submitted") throw new Error("STALE_REVIEW");
    const issues = data.issues?.trim() || "";
    if (data.decision === "returned" && !issues) throw new Error("ISSUES_REQUIRED");
    return withTransaction(async (tx) => {
      const [row] = await tx<{ id: number; title: string; status: string; current_revision: number; created_by: string }>`
        select id, title, status, current_revision, created_by from contract_cases
        where tenant_id = ${actor.tenantId} and id = ${data.caseId} for update`;
      if (!row) throw new Error("NOT_FOUND");
      const [revision] = await tx<{ created_by: string }>`
        select created_by from contract_revisions
        where tenant_id = ${actor.tenantId} and case_id = ${row.id} and revision = ${row.current_revision}`;
      if (!revision) throw new Error("NOT_FOUND");
      denySelfApproval(actor.userId, revision.created_by);
      denySelfApproval(actor.userId, row.created_by);
      const [existing] = await tx<{ id: number; decision: string; issues: string }>`
        select id, decision, issues from contract_reviews
        where tenant_id = ${actor.tenantId} and case_id = ${row.id} and revision = ${data.expectedRevision}`;
      const identicalRetry =
        existing &&
        row.current_revision === data.expectedRevision &&
        existing.decision === data.decision &&
        (data.decision === "accepted" ? row.status === "accepted" || row.status === "staffing_requested" : row.status === "returned") &&
        (data.decision === "accepted" || existing.issues === issues);
      if (identicalRetry) return { ok: true, reused: true };
      if (row.current_revision !== data.expectedRevision || row.status !== data.expectedStatus) {
        throw new Error("STALE_REVIEW");
      }
      if (row.status !== "submitted") throw new Error("INVALID_TRANSITION");
      if (existing) throw new Error("ALREADY_REVIEWED");
      await tx`insert into contract_reviews (tenant_id, case_id, revision, reviewer_id, decision, issues)
        values (${actor.tenantId}, ${row.id}, ${row.current_revision}, ${actor.userId}, ${data.decision}, ${issues})`;
      await tx`update contract_cases set status = ${data.decision === "accepted" ? "accepted" : "returned"}
        where tenant_id = ${actor.tenantId} and id = ${row.id}`;
      await writeAudit(tx, actor.tenantId, actor.userId, "contract_review", "contract_case", String(row.id), "allowed", data.decision);
      await notifyContract(tx, actor.tenantId, [row.created_by], "contract", (locale) => ({
        title: t(locale, data.decision === "accepted" ? "notifyReviewAccepted" : "notifyReviewReturned"),
        body: data.decision === "accepted" ? row.title : `${row.title}: ${issues}`.slice(0, 240),
      }));
      return { ok: true, reused: false };
    });
  });

export const reviseContractCase = createServerFn({ method: "POST" })
  .validator((d: { caseId: number; scope?: string; prerequisites?: string; openQuestions?: string; commercialNote?: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await actorOf(context.userId);
    await requireModule(sql, actor.tenantId, "contracts");
    if (actor.role !== "admin" && !(await hasGrant(sql, actor.tenantId, actor.userId, "contract_presales"))) {
      throw new Error("FORBIDDEN");
    }
    return withTransaction(async (tx) => {
      const [row] = await tx<{ id: number; title: string; status: string; current_revision: number }>`
        select id, title, status, current_revision from contract_cases
        where tenant_id = ${actor.tenantId} and id = ${data.caseId} for update`;
      if (!row) throw new Error("NOT_FOUND");
      if (!["draft", "returned", "accepted", "staffing_requested"].includes(row.status)) {
        throw new Error("INVALID_TRANSITION");
      }
      const [openStaffing] = await tx<{ headcount: number }>`
        select headcount from staffing_requests
        where tenant_id = ${actor.tenantId} and case_id = ${row.id} and status = 'requested'`;
      const next = row.current_revision + 1;
      await tx`insert into contract_revisions (tenant_id, case_id, revision, scope, prerequisites, open_questions, commercial_note, created_by)
        values (${actor.tenantId}, ${row.id}, ${next}, ${data.scope?.trim() || ""}, ${data.prerequisites?.trim() || ""},
          ${data.openQuestions?.trim() || ""}, ${data.commercialNote?.trim() || ""}, ${actor.userId})`;
      await tx`update staffing_requests set status = 'superseded'
        where tenant_id = ${actor.tenantId} and case_id = ${row.id} and status = 'requested'`;
      if (openStaffing) await replaceStaffingNotifications(tx, actor.tenantId, row.title, openStaffing.headcount);
      await tx`update contract_cases set current_revision = ${next}, status = 'draft'
        where tenant_id = ${actor.tenantId} and id = ${row.id}`;
      await writeAudit(tx, actor.tenantId, actor.userId, "contract_revise", "contract_case", String(row.id), "allowed", String(next));
      return { revision: next };
    });
  });

export const requestStaffing = createServerFn({ method: "POST" })
  .validator((d: {
    caseId: number;
    startsOn: string;
    endsOn: string;
    headcount: number;
    skills?: string;
    siteId?: number | null;
    accessRequirements?: string;
  }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await actorOf(context.userId);
    await requireModule(sql, actor.tenantId, "contracts");
    if (actor.role !== "admin" && !(await hasGrant(sql, actor.tenantId, actor.userId, "contract_presales"))) {
      throw new Error("FORBIDDEN");
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.startsOn) || !/^\d{4}-\d{2}-\d{2}$/.test(data.endsOn)) {
      throw new Error("INVALID_DATE");
    }
    if (!Number.isInteger(data.headcount) || data.headcount < 1 || data.headcount > 500) {
      throw new Error("INVALID_HEADCOUNT");
    }
    return withTransaction(async (tx) => {
      const [row] = await tx<{ id: number; title: string; status: string; current_revision: number; site_id: number | null }>`
        select id, title, status, current_revision, site_id from contract_cases
        where tenant_id = ${actor.tenantId} and id = ${data.caseId} for update`;
      if (!row) throw new Error("NOT_FOUND");
      if (row.status !== "accepted" && row.status !== "staffing_requested") throw new Error("TECHNICAL_ACCEPTANCE_REQUIRED");
      const [existing] = await tx<{ id: number }>`
        select id from staffing_requests
        where tenant_id = ${actor.tenantId} and case_id = ${row.id} and status = 'requested'`;
      if (existing) return { id: existing.id, reused: true };
      const siteId = await requireSite(tx, actor.tenantId, data.siteId ?? row.site_id);
      const [created] = await tx<{ id: number }>`
        insert into staffing_requests (tenant_id, case_id, revision, starts_on, ends_on, headcount, skills, site_id, access_requirements, created_by, status)
        values (${actor.tenantId}, ${row.id}, ${row.current_revision}, ${data.startsOn}::date, ${data.endsOn}::date,
          ${data.headcount}, ${data.skills?.trim() || ""}, ${siteId}, ${data.accessRequirements?.trim() || ""}, ${actor.userId}, 'requested')
        returning id`;
      await tx`update contract_cases set status = 'staffing_requested'
        where tenant_id = ${actor.tenantId} and id = ${row.id}`;
      await writeAudit(tx, actor.tenantId, actor.userId, "staffing_request", "contract_case", String(row.id), "allowed", "");
      const recipients = (await activeGrantHolders(tx, actor.tenantId, "hr_staffing_read")).filter((id) => id !== actor.userId);
      await notifyContract(tx, actor.tenantId, recipients, "contract", (locale) => ({
        title: t(locale, "notifyStaffingRequest"),
        body: staffingNoticeBody(locale, row.title, data.headcount),
      }));
      return { id: created.id, reused: false };
    });
  });

export const listStaffingRequests = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { sql, actor } = await actorOf(context.userId);
    const access = await requireContractAccess(sql, actor.tenantId, actor.userId, actor.role);
    if (!access.staffing) throw new Error("FORBIDDEN");
    const rows = await loadStaffingRows(sql, actor.tenantId);
    return { rows, count: rows.length };
  });

export const searchContracts = createServerFn({ method: "GET" })
  .validator((d: { q: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { sql, actor } = await actorOf(context.userId);
    const listed = await loadContractDesk(sql, actor.tenantId, actor.userId, actor.role);
    const q = data.q.trim().toLowerCase();
    if (!q) return { cases: [], staffing: [], count: 0 };
    const titleHits = listed.cases.filter((c) => c.title.toLowerCase().includes(q) || c.status.includes(q));
    const revisionCaseIds = new Set(
      listed.revisions
        .filter((r) => `${r.scope} ${r.prerequisites} ${r.open_questions} ${listed.access.commercial ? r.commercial_note : ""}`.toLowerCase().includes(q))
        .map((r) => r.case_id),
    );
    const cases = listed.cases.filter((c) => titleHits.some((hit) => hit.id === c.id) || revisionCaseIds.has(c.id));
    const staffing = listed.staffing.filter((r) => `${r.skills} ${r.access_requirements}`.toLowerCase().includes(q));
    return { cases, staffing, count: cases.length + staffing.length };
  });

export const exportContracts = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { sql, actor } = await actorOf(context.userId);
    const listed = await loadContractDesk(sql, actor.tenantId, actor.userId, actor.role);
    const limitedStatus = statusOnly(listed.access, actor.role) || statusHrCombined(listed.access, actor.role);
    const staffing = listed.access.staffing ? await loadStaffingRows(sql, actor.tenantId) : [];
    if (limitedStatus || statusOnly(listed.access, actor.role)) {
      return {
        count: listed.count,
        cases: listed.cases.map((c) => allowlistedStatusCase(c as CaseRow)),
        revisions: [],
        reviews: [],
        staffing: listed.access.hr
          ? staffing.map((r) => ({
              id: r.id,
              case_id: r.case_id,
              title: r.title,
              starts_on: r.starts_on,
              ends_on: r.ends_on,
              headcount: r.headcount,
              skills: r.skills,
              site_id: r.site_id,
              site_name: r.site_name,
              access_requirements: r.access_requirements,
              status: r.status,
              assignment: "requested" as const,
            }))
          : [],
      };
    }
    return {
      count: listed.count,
      cases: listed.cases.map((c) => ({
        id: c.id,
        title: c.title,
        status: c.status,
        revision: c.current_revision,
        site_id: "site_id" in c && typeof c.site_id === "number" ? c.site_id : null,
      })),
      revisions: listed.revisions.map((r) => ({
        case_id: r.case_id,
        revision: r.revision,
        scope: r.scope,
        prerequisites: r.prerequisites,
        open_questions: r.open_questions,
        commercial_note: listed.access.commercial ? r.commercial_note : "",
      })),
      reviews: listed.reviews,
      staffing: staffing.map((r) => ({
        id: r.id,
        case_id: r.case_id,
        title: r.title,
        starts_on: r.starts_on,
        ends_on: r.ends_on,
        headcount: r.headcount,
        skills: r.skills,
        site_id: r.site_id,
        site_name: r.site_name,
        access_requirements: r.access_requirements,
        status: r.status,
        assignment: "requested" as const,
      })),
    };
  });
