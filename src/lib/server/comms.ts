import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { requireAdmin, requireDesk } from "./admin-guard";
import { notifyAndPush } from "./notify";
import type { Profile } from "./types";

export const loadSurveys = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const rows = await sql<{
      id: number;
      title: string;
      body: string;
      answered: boolean;
    }>`
      select s.id, s.title, s.body,
             exists (
               select 1 from survey_answers a
               where a.survey_id = s.id and a.user_id = ${context.userId}
             ) as answered
      from surveys s
      where s.tenant_id = ${context.tenantId} and s.active = true
      order by s.created_at desc`;
    return { rows };
  });

export const answerSurvey = createServerFn({ method: "POST" })
  .validator((d: { surveyId: number; answer: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const answer = data.answer.trim();
    if (!answer || answer.length > 2000) throw new Error("Answer is required (max 2000 chars).");
    const sql = await getSql();
    const me = await sql<Profile>`select * from profiles where user_id = ${context.userId}`;
    if (!me[0]?.active) throw new Error("ACCOUNT_PENDING");
    const saved = await sql`
      insert into survey_answers (survey_id, user_id, answer)
      select id, ${context.userId}, ${answer} from surveys
      where id = ${data.surveyId} and tenant_id = ${context.tenantId} and active
      on conflict (survey_id, user_id) do update set answer = excluded.answer returning id`;
    if (!saved.length) throw new Error("SURVEY_UNAVAILABLE");
    return { ok: true };
  });

export const loadAnnouncements = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const me = await sql<Profile>`select * from profiles where user_id = ${context.userId}`;
    if (!me[0]) throw new Error("NO_PROFILE");
    const rows = await sql<{
      id: number;
      title: string;
      body: string;
      created_at: string;
    }>`
      select id, title, body, created_at::text as created_at
      from announcements
      where tenant_id = ${me[0].tenant_id}
      order by created_at desc
      limit 20`;
    return { rows };
  });

export const adminListSurveys = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await requireDesk(context.userId);
    const sql = await getSql();
    const surveys = await sql<{
      id: number;
      title: string;
      body: string;
      active: boolean;
      created_at: string;
      answers: number;
    }>`
      select s.id, s.title, s.body, s.active, s.created_at::text as created_at,
             (select count(*)::int from survey_answers a where a.survey_id = s.id) as answers
      from surveys s
      where s.tenant_id = ${context.tenantId}
      order by s.created_at desc`;
    const replies = await sql<{
      survey_id: number;
      full_name: string;
      answer: string;
      created_at: string;
    }>`
      select a.survey_id, p.full_name, a.answer, a.created_at::text as created_at
      from survey_answers a
      join profiles p on p.user_id = a.user_id
      join surveys s on s.id = a.survey_id and s.tenant_id = p.tenant_id
      where p.tenant_id = ${context.tenantId}
      order by a.created_at desc
      limit 200`;
    return { surveys, replies };
  });

export const createSurvey = createServerFn({ method: "POST" })
  .validator((d: { title: string; body: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const title = data.title.trim();
    const body = data.body.trim();
    if (!title || !body) throw new Error("Title and body are required.");
    const sql = await getSql();
    await sql`insert into surveys (title, body, created_by, tenant_id)
      values (${title}, ${body}, ${context.userId}, ${context.tenantId})`;
    await sql`insert into activity_logs (user_id, kind, detail)
      values (${context.userId}, ${"survey"}, ${title})`;
    return { ok: true };
  });

export const closeSurvey = createServerFn({ method: "POST" })
  .validator((d: { id: number; active: boolean }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const sql = await getSql();
    const changed = await sql`update surveys set active = ${data.active} where tenant_id = ${context.tenantId} and id = ${data.id} returning id`;
    if (!changed.length) throw new Error("SURVEY_UNAVAILABLE");
    return { ok: true };
  });

export const createAnnouncement = createServerFn({ method: "POST" })
  .validator((d: { title: string; body: string }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const admin = await requireAdmin(context.userId);
    const title = data.title.trim();
    const body = data.body.trim();
    if (!title || !body) throw new Error("Title and body are required.");
    const sql = await getSql();
    await sql`insert into announcements (title, body, created_by, tenant_id)
      values (${title}, ${body}, ${context.userId}, ${admin.tenant_id})`;
    // Broadcast only to the admin's own organization.
    const people = await sql<{ user_id: string }>`
      select user_id from profiles where active = true and tenant_id = ${admin.tenant_id}`;
    await notifyAndPush(
      sql, context.tenantId,
      people.map((p) => p.user_id),
      title,
      body,
      "announcement",
    );
    await sql`insert into activity_logs (user_id, kind, detail)
      values (${context.userId}, ${"announcement"}, ${title})`;
    return { ok: true };
  });

export const adminListAnnouncements = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const admin = await requireDesk(context.userId);
    const sql = await getSql();
    const rows = await sql<{
      id: number;
      title: string;
      body: string;
      created_at: string;
    }>`
      select id, title, body, created_at::text as created_at
      from announcements where tenant_id = ${admin.tenant_id}
      order by created_at desc limit 40`;
    return { rows };
  });
