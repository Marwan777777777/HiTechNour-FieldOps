import { randomUUID, timingSafeEqual } from "node:crypto";
import type { Sql } from "../db.ts";
import { DEFAULT_TENANT_ID } from "./tenant.ts";
import {
  buildReport,
  renderHtml,
  renderText,
  reportSubject,
  type DailyReport,
  type LeaveRow,
  type PunchRow,
  type Worker,
} from "../daily-report-core.ts";

export async function loadDailyReport(
  sql: Sql,
  tenantId: number,
  date: string,
): Promise<DailyReport> {
  const [org] = await sql`
    select id from organizations where id = ${tenantId} and status in ('active', 'trial')`;
  if (!org) throw new Error("TENANT_UNAVAILABLE");
  const workers = await sql<Worker>`
    select user_id, full_name from profiles
    where tenant_id = ${tenantId} and role in ('employee', 'manager', 'senior') and active = true
    order by full_name`;
  const punches = await sql<PunchRow>`
    select c.user_id, c.type, s.name as site_name, c.distance_meters,
           c.accuracy_meters, c.status, c.source, c.is_manual, c.flagged, c.flag_reason, c.auto_closed,
           (extract(epoch from c.actual_time) * 1000)::bigint as at_ms
    from checkins c join sites s on s.id = c.site_id and s.tenant_id = c.tenant_id
    where c.tenant_id = ${tenantId} and c.is_reversed = false
      and (c.actual_time at time zone 'Africa/Cairo')::date = ${date}::date
    order by c.actual_time asc`;
  const leaves = await sql<LeaveRow>`
    select user_id, kind from leave_requests
    where tenant_id = ${tenantId} and status = 'approved'
      and start_date <= ${date}::date and end_date >= ${date}::date`;
  return buildReport({ date, workers, punches, leaves });
}

export function secretMatches(header: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

function recipients(tenantId: number, env: Record<string, string | undefined>): string[] {
  const key =
    tenantId === DEFAULT_TENANT_ID ? "REPORT_RECIPIENTS" : `REPORT_RECIPIENTS_${tenantId}`;
  return (env[key] ?? "")
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.includes("@"));
}

async function sendMail(report: DailyReport, to: string[]) {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) throw new Error("SMTP_HOST / SMTP_USER / SMTP_PASS are not set");
  const { default: nodemailer } = await import("nodemailer");
  const port = Number(process.env.SMTP_PORT ?? 465);
  const transport = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
  await transport.sendMail({
    from: process.env.REPORT_FROM || user,
    to,
    subject: reportSubject(report),
    text: renderText(report),
    html: renderHtml(report),
  });
}

// A failed or expired claim can be retried. An older sender cannot overwrite
// the newer attempt's result. SMTP itself cannot guarantee exactly-once delivery.
async function sendOne(
  sql: Sql,
  tenantId: number,
  date: string,
  to: string[],
  force: boolean,
  deliver: typeof sendMail,
) {
  const claim = randomUUID();
  if (!force) {
    const claimed = await sql`
      insert into daily_report_log (tenant_id, report_date, status, claim_id)
      values (${tenantId}, ${date}::date, 'sending', ${claim})
      on conflict (tenant_id, report_date) do update
        set status = 'sending', detail = null, updated_at = now(), claim_id = excluded.claim_id
        where daily_report_log.status = 'failed'
           or (daily_report_log.status = 'sending'
               and daily_report_log.updated_at < now() - interval '10 minutes')
      returning report_date`;
    if (!claimed.length) return { skipped: "already sent or in progress" as const };
  }
  const finish = async (status: "sent" | "failed") => {
    if (force) return;
    await sql`update daily_report_log set status = ${status}, updated_at = now()
      where tenant_id = ${tenantId} and report_date = ${date}::date and claim_id = ${claim}`;
  };
  try {
    const report = await loadDailyReport(sql, tenantId, date);
    await deliver(report, to);
    await finish("sent");
    return { sent: true as const, to: to.length, subject: reportSubject(report) };
  } catch (err) {
    await finish("failed");
    throw err;
  }
}

export async function sendDailyReports(
  sql: Sql,
  date: string,
  opts: { tenantId?: number; force?: boolean } = {},
  env: Record<string, string | undefined> = process.env,
  deliver = sendMail,
) {
  // A manual resend must never fan out to unrelated companies.
  const target = opts.tenantId ?? (opts.force ? DEFAULT_TENANT_ID : null);
  const tenants = await sql<{ id: number }>`
    select id from organizations where status in ('active', 'trial')
      and (${target}::integer is null or id = ${target}) order by id`;
  if (target !== null && !tenants.length) throw new Error("TENANT_UNAVAILABLE");
  const results = [];
  let failed = false;
  for (const { id } of tenants) {
    const to = recipients(id, env);
    if (!to.length) {
      // Secondary organizations opt in individually. Preserve the original
      // missing-configuration error for the legacy and explicitly targeted runs.
      if (id === DEFAULT_TENANT_ID || target !== null) failed = true;
      continue;
    }
    try {
      results.push({ tenantId: id, ...(await sendOne(sql, id, date, to, !!opts.force, deliver)) });
    } catch {
      // Complete other tenants before asking the scheduler to retry. Never
      // expose raw SMTP errors containing addresses or server configuration.
      failed = true;
    }
  }
  if (failed) throw new Error("REPORT_DELIVERY_FAILED");
  return results.length === 1 ? results[0] : { results };
}

export { renderHtml };
