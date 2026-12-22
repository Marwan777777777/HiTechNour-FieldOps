import type { Sql } from "@/lib/db";
import { sendWebPush } from "./push";

export async function notifyAndPush(
  sql: Sql,
  tenantId: number,
  userIds: string[],
  title: string,
  body: string,
  kind: string,
) {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (!unique.length) return;
  const recipients = await sql<{ user_id: string }>`
    insert into notifications (user_id, title, body, kind)
    select p.user_id, ${title.slice(0, 120)}, ${body.slice(0, 240)}, ${kind}
    from profiles p join organizations o on o.id = p.tenant_id
    where p.tenant_id = ${tenantId} and p.user_id = any(${unique}::text[])
      and p.active and o.status in ('active','trial')
    returning user_id`;
  if (recipients.length) {
    void sendWebPush(tenantId, recipients.map((p) => p.user_id), title, body).catch(() => undefined);
  }
}
