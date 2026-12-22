import type { Sql } from "../db.ts";

// Operator-only primitive. Call inside a transaction with an independently
// verified, unassigned Better Auth ID. Never expose as a self-service route.
export async function provisionOrganization(
  tx: Sql,
  input: { name: string; slug: string; adminUserId: string },
) {
  const [identity] = await tx<{ name: string; email: string }>`
    select name, email from "user" where id = ${input.adminUserId} and "emailVerified" for update`;
  if (!identity) throw new Error("VERIFIED_IDENTITY_REQUIRED");
  const [assigned] = await tx`select user_id from profiles where user_id = ${input.adminUserId}`;
  if (assigned) throw new Error("ALREADY_ASSIGNED");
  const [org] = await tx<{ id: number }>`
    insert into organizations (name, slug, status)
    values (${input.name.trim()}, ${input.slug.trim()}, 'trial') returning id`;
  await tx`insert into profiles (user_id, tenant_id, email, full_name, role, active, device_approved)
    values (${input.adminUserId}, ${org.id}, ${identity.email}, ${identity.name}, 'admin', true, true)`;
  await tx`insert into activity_logs (user_id, kind, detail)
    values (${input.adminUserId}, 'organization_provisioned', ${input.slug.trim()})`;
  return org.id;
}
