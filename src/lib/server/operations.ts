import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "../auth/middleware.ts";
import { getSql, withTransaction, type Sql } from "../db.ts";
import { requireActor, assertAdmin, type Actor } from "./tenant.ts";
import { canSeeAll } from "./types.ts";
import { denySelfApproval } from "./access.ts";
import { storeEvidence } from "./evidence.ts";
import { cairoDate } from "../geo.ts";

type Site = {
  id: number;
  name: string;
  address: string | null;
  client: string;
  priority: string;
  phase: string;
  project_status: string;
  target_date: string | null;
};
type Row = { id: number; site_id: number };
type Item = Row & {
  description: string;
  unit: string;
  ordered: number;
  delivered: number;
  installed: number;
  tested: number;
  weight: number;
  revision: number;
};
type Photo = { photo_id: number | null };
type Block = Row &
  Photo & {
    title: string;
    description: string;
    category: string;
    responsible: string;
    priority: string;
    raised_on: string;
    expected: string | null;
    affected: string;
    status: string;
    resolution: string;
  };
type Order = Row & {
  title: string;
  zone: string;
  description: string;
  priority: string;
  due_date: string | null;
  status: string;
  assignee_id: string;
  engineer: string;
  completion_notes: string;
};
type Person = {
  site_id: number;
  user_id: string;
  full_name: string;
  assigned: boolean;
  present: boolean;
  attended: boolean;
};
type Snapshot = {
  site: Site;
  engineer: string;
  work: string;
  problems: string;
  materials: string;
  tomorrow: string;
  notes: string;
  team: Person[];
  completed: string[];
  items: Item[];
  issues: string[];
};
type Report = Row &
  Photo & {
    user_id: string;
    day: string;
    version: number;
    status: string;
    feedback: string | null;
    snapshot: Snapshot;
  };
type Expense = Row &
  Photo & {
    amount: number;
    description: string;
    category: string;
    day: string;
    engineer: string;
    status: string;
    review_note: string | null;
  };

async function sitesFor(sql: Sql, a: Actor, day: string) {
  return sql<Site>`select id,name,address,client,priority,phase,project_status,target_date::text from sites s
 where tenant_id=${a.tenantId} and active and (${canSeeAll(a.role)} or exists(
 select 1 from assignments where tenant_id=s.tenant_id and site_id=s.id and user_id=${a.userId}
 and coalesce(status,'published')='published' and ${day}::date between start_date and end_date)) order by name`;
}
async function workforce(sql: Sql, t: number, ids: string, day: string) {
  return sql<Person>`with punches as (
 select distinct on(user_id) user_id,site_id,type from checkins where tenant_id=${t} and not is_reversed
 and (actual_time at time zone 'Africa/Cairo')::date=${day}::date order by user_id,actual_time desc,id desc
 ), team as (
 select site_id,user_id from assignments where tenant_id=${t} and coalesce(status,'published')='published' and ${day}::date between start_date and end_date
 union select site_id,user_id from checkins where tenant_id=${t} and not is_reversed and type='check_in' and (actual_time at time zone 'Africa/Cairo')::date=${day}::date)
 select a.site_id,a.user_id,p.full_name,exists(select 1 from assignments b where b.site_id=a.site_id and b.user_id=a.user_id and b.tenant_id=p.tenant_id and coalesce(b.status,'published')='published' and ${day}::date between b.start_date and b.end_date and p.active) assigned,coalesce(c.type='check_in',false) present,
 exists(select 1 from checkins k where k.tenant_id=p.tenant_id and k.user_id=a.user_id and k.site_id=a.site_id and not k.is_reversed and k.type='check_in' and (k.actual_time at time zone 'Africa/Cairo')::date=${day}::date) attended
 from team a join profiles p on p.user_id=a.user_id and p.tenant_id=${t}
 left join punches c on c.user_id=a.user_id and c.site_id=a.site_id
 where a.site_id=any(${ids}::int[]) order by p.full_name`;
}
function quantities(sql: Sql, t: number, ids: string) {
  return sql<Item>`select id,site_id,description,unit,ordered::float8,delivered::float8,installed::float8,tested::float8,weight::float8,revision from boq_items where tenant_id=${t} and site_id=any(${ids}::int[]) order by id`;
}
export const operations = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql(),
      actor = await requireActor(sql, context.userId),
      today = cairoDate();
    const { userId: u, tenantId: t } = actor,
      admin = actor.role === "admin",
      seeAll = canSeeAll(actor.role);
    const sites = await sitesFor(sql, actor, today),
      ids = "{" + sites.map((s) => s.id).join(",") + "}";
    const [team, items, orders, blocks, reports, expenses, photos, activity] = await Promise.all([
      workforce(sql, t, ids, today),
      quantities(sql, t, ids),
      sql<Order>`select x.id,x.site_id,x.title,x.zone,x.description,x.priority,x.due_date::text,x.status,x.assignee_id,p.full_name engineer,x.completion_notes
 from tasks x join profiles p on p.user_id=x.assignee_id and p.tenant_id=x.tenant_id where x.tenant_id=${t} and x.site_id=any(${ids}::int[]) and (${seeAll} or x.assignee_id=${u}) and x.status<>'cancelled' order by x.due_date,x.id desc`,
      sql<Block>`select id,site_id,title,description,category,responsible,priority,raised_on::text,expected::text,affected,status,resolution,photo_id from site_blockers where tenant_id=${t} and site_id=any(${ids}::int[]) order by id desc`,
      sql<Report>`select id,site_id,user_id,day::text,version,status,feedback,snapshot,photo_id from site_reports where tenant_id=${t} and (${seeAll} or user_id=${u}) order by day desc,id desc`,
      sql<
        Expense & { site_name: string }
      >`select x.id,x.site_id,s.name site_name,x.amount_minor::float8/100 amount,x.description,x.category,x.spent_on::text as day,p.full_name engineer,x.status,x.review_note,x.receipt_photo_id photo_id
 from expenses x join profiles p on p.user_id=x.user_id and p.tenant_id=x.tenant_id join sites s on s.id=x.site_id and s.tenant_id=x.tenant_id where x.tenant_id=${t} and currency='EGP' and (${seeAll} or x.user_id=${u}) order by x.id desc`,
      sql<
        Row & { purpose: string; task_id: number | null; day: string }
      >`select id,site_id,purpose,task_id,(received_at at time zone 'Africa/Cairo')::date::text as day from evidence_photos where tenant_id=${t} and site_id=any(${ids}::int[]) and (${seeAll} or user_id=${u}) order by id desc`,
      seeAll
        ? sql<{
            kind: string;
            full_name: string;
            detail: string;
            at: string;
          }>`select kind,full_name,detail,to_char(l.created_at at time zone 'Africa/Cairo','DD Mon HH24:MI') as at from activity_logs l join profiles p on p.user_id=l.user_id and p.tenant_id=l.tenant_id where l.tenant_id=${t} and kind like 'site:%' order by l.id desc limit 6`
        : [],
    ]);
    return {
      userId: u,
      admin,
      seeAll,
      today,
      sites,
      team,
      items,
      orders,
      blocks,
      reports,
      expenses,
      photos,
      activity,
    };
  });
export type Operations = Awaited<ReturnType<typeof operations>>;
export const sitePhoto = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((id: number) => id)
  .handler(async ({ context, data }) => {
    const sql = await getSql(),
      a = await requireActor(sql, context.userId);
    const [photo] = await sql<{
      data_url: string;
    }>`select data_url from evidence_photos where tenant_id=${a.tenantId} and id=${data} and (${canSeeAll(a.role)} or user_id=${a.userId})`;
    if (!photo) throw Error("FORBIDDEN");
    return photo.data_url;
  });
export const saveOperation = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: Record<string, string>) => d)
  .handler(async ({ context, data: d }) =>
    withTransaction(async (sql) => {
      const actor = await requireActor(sql, context.userId),
        today = cairoDate(),
        { tenantId: t, userId: u } = actor,
        admin = actor.role === "admin";
      if (actor.role === "ceo") throw Error("FORBIDDEN");
      const site = (await sitesFor(sql, actor, today)).find((s) => s.id === Number(d.site));
      if (!site || d.owner !== u) throw Error("FORBIDDEN");
      const s = site.id,
        id = Number(d.id || 0);
      function field(k: string, required = false) {
        const value = (d[k] ?? "").trim();
        if ((required && !value) || value.length > 3000) throw Error("INVALID");
        return value;
      }
      function choice(k: string, list: string) {
        const value = field(k, true);
        if (!list.split(" ").includes(value)) throw Error("INVALID");
        return value;
      }
      function qty(k: string) {
        const value = field(k, true);
        if (!/^\d+(\.\d{1,3})?$/.test(value)) throw Error("INVALID");
        return Number(value);
      }
      const priority = () => choice("priority", "low normal high urgent");
      const photo = async (purpose: "site" | "expense" | "task", fallback: number | null = null) =>
        d.photo
          ? (
              await storeEvidence(sql, actor, {
                siteId: s,
                purpose,
                dataUrl: d.photo,
                taskId: purpose === "task" ? id : null,
              })
            ).id
          : fallback;
      const changed = (rows: unknown[]) => {
        if (!rows.length) throw Error("STALE");
      };
      const day = field("day") || today;
      if (!/^\d{4}-\d\d-\d\d$/.test(day) || day > today) throw Error("INVALID");
      switch (d.action) {
        case "project":
          assertAdmin(actor);
          await sql`update sites set client=${field("client")},priority=${priority()},target_date=${field("target_date") || null},phase=${field("phase", true)},project_status=${field("project_status", true)} where id=${s} and tenant_id=${t}`;
          break;
        case "item":
          assertAdmin(actor);
          await sql`insert into boq_items(tenant_id,site_id,description,unit,ordered,delivered,weight) values(${t},${s},${field("description", true)},${field("unit", true)},${qty("ordered")},${qty("delivered")},${qty("weight")})`;
          break;
        case "quantity":
          if (!admin && (d.ordered != null || d.delivered != null || d.weight != null))
            throw Error("FORBIDDEN");
          changed(
            await sql`update boq_items set installed=${qty("installed")},tested=${qty("tested")},ordered=coalesce(${admin ? qty("ordered") : null},ordered),delivered=coalesce(${admin ? qty("delivered") : null},delivered),weight=coalesce(${admin ? qty("weight") : null},weight),revision=revision+1 where tenant_id=${t} and site_id=${s} and id=${id} and revision=${Number(d.revision)} returning id`,
          );
          break;
        case "order": {
          assertAdmin(actor);
          const assignee = field("assignee_id", true);
          changed(
            await sql`insert into tasks(tenant_id,site_id,assignee_id,title,zone,description,priority,due_date,created_by)
 select ${t},${s},${assignee},${field("title", true)},${field("zone")},${field("description")},${priority()},${field("due_date") || null},${u}
 where exists(select 1 from assignments a join profiles p on p.user_id=a.user_id and p.tenant_id=a.tenant_id where a.site_id=${s} and a.tenant_id=${t} and a.user_id=${assignee} and p.active and coalesce(a.status,'published')='published' and ${today}::date between start_date and end_date) returning id`,
          );
          break;
        }
        case "task": {
          const status = choice("status", "open in_progress blocked done");
          changed(
            await sql`update tasks set status=${status},completion_notes=${field("completion_notes")},updated_at=now(),completed_at=case when ${status}='done' then coalesce(completed_at,now()) else null end where site_id=${s} and id=${id} and tenant_id=${t} and (${admin} or assignee_id=${u}) and status=${field("previous", true)} and status<>'cancelled' returning id`,
          );
          await photo("task");
          break;
        }
        case "block":
          await sql`insert into site_blockers(tenant_id,site_id,user_id,title,description,category,responsible,priority,raised_on,expected,affected,photo_id)
 values(${t},${s},${u},${field("title", true)},${field("description")},${choice("category", "access materials approval civil technical safety other")},${field("responsible", true)},${priority()},${today},${field("expected") || null},${field("affected")},${await photo("site")})`;
          break;
        case "resolve": {
          const status = choice("status", "escalated resolved");
          changed(
            await sql`update site_blockers set status=${status},resolution=${field("resolution", status === "resolved")} where tenant_id=${t} and site_id=${s} and id=${id} and status<>'resolved' returning id`,
          );
          break;
        }
        case "expense": {
          const amount = field("amount", true);
          if (!/^\d+(\.\d{1,2})?$/.test(amount)) throw Error("INVALID");
          await sql`insert into expenses(tenant_id,site_id,user_id,category,description,amount_minor,spent_on,receipt_photo_id,client_event_id) values(${t},${s},${u},${field("category", true)},${field("description", true)},${Math.round(Number(amount) * 100)},${day},${await photo("expense")},${field("event", true)})`;
          break;
        }
        case "reviewExpense": {
          assertAdmin(actor);
          const [expense] = await sql<{ user_id: string }>`
            select user_id from expenses where tenant_id=${t} and site_id=${s} and id=${id}`;
          if (expense) denySelfApproval(u, expense.user_id);
          const status = choice("status", "approved rejected");
          changed(
            await sql`update expenses set status=${status},reviewed_by=${u},reviewed_at=now(),review_note=${field("feedback", status === "rejected")} where tenant_id=${t} and site_id=${s} and id=${id} and status='submitted' returning id`,
          );
          break;
        }
        case "report": {
          const [last] = await sql<{
            version: number;
            status: string;
            photo_id: number | null;
          }>`select version,status,photo_id from site_reports where tenant_id=${t} and site_id=${s} and user_id=${u} and day=${day} order by version desc limit 1`;
          if (
            (last?.version ?? 0) !== Number(d.version) ||
            (last && !["returned", "draft"].includes(last.status))
          )
            throw Error("STALE");
          const ids = "{" + s + "}",
            status = choice("status", "draft submitted");
          const snapshot: Snapshot = {
            site,
            engineer: actor.fullName,
            work: field("work", status === "submitted"),
            problems: field("problems"),
            materials: field("materials"),
            tomorrow: field("tomorrow"),
            notes: field("notes"),
            team: await workforce(sql, t, ids, day),
            items: await quantities(sql, t, ids),
            completed: (
              await sql<{
                title: string;
              }>`select title from tasks where site_id=${s} and tenant_id=${t} and status='done' and (completed_at at time zone 'Africa/Cairo')::date=${day}::date`
            ).map((x) => x.title),
            issues: (
              await sql<{
                title: string;
              }>`select title from site_blockers where tenant_id=${t} and site_id=${s} and status<>'resolved' and raised_on<=${day}`
            ).map((x) => x.title),
          };
          await sql`insert into site_reports(tenant_id,site_id,user_id,day,version,status,snapshot,photo_id) values(${t},${s},${u},${day},${Number(d.version) + 1},${status},${JSON.stringify(snapshot)}::jsonb,${await photo("site", last?.photo_id)})`;
          break;
        }
        case "reviewReport": {
          assertAdmin(actor);
          const [report] = await sql<{ user_id: string }>`
            select user_id from site_reports where tenant_id=${t} and site_id=${s} and id=${id}`;
          if (report) denySelfApproval(u, report.user_id);
          const status = choice("status", "approved returned");
          changed(
            await sql`update site_reports set status=${status},reviewed_by=${u},reviewed_at=now(),feedback=${field("feedback", status === "returned")} where tenant_id=${t} and site_id=${s} and id=${id} and status='submitted' returning id`,
          );
          break;
        }
        default:
          throw Error("INVALID");
      }
      await sql`insert into activity_logs(user_id,kind,detail) values(${u},${"site:" + d.action},${site.name})`;
      return true;
    }),
  );
