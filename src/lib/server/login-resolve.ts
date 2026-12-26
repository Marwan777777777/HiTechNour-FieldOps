import { createServerFn } from "@tanstack/react-start";
import { getSql, type Sql } from "../db.ts";
import { DEFAULT_TENANT_ID, resolveTenantConfig } from "./tenant.ts";

export function legacyAuthEmail(username: string) {
  const value = username.trim().toLowerCase();
  if (value.includes("@")) return value;
  return `${value}@hitechnour.local`;
}

export async function lookupLoginEmail(
  sql: Sql,
  input: { username: string; slug?: string | null; host?: string | null },
) {
  const username = input.username.trim();
  if (!username) throw new Error("USERNAME_REQUIRED");
  if (username.includes("@")) return { email: username.toLowerCase() };
  const config = await resolveTenantConfig(sql, { slug: input.slug, host: input.host });
  const [profile] = await sql<{ email: string | null }>`
    select email from profiles
    where tenant_id = ${config.id} and lower(trim(username)) = ${username.toLowerCase()}`;
  if (profile?.email) return { email: profile.email };
  if (config.id === DEFAULT_TENANT_ID) return { email: legacyAuthEmail(username) };
  return { email: `${username.toLowerCase()}@${config.slug}.local` };
}

export const resolveLoginEmail = createServerFn({ method: "POST" })
  .validator((d: { username: string; slug?: string | null; host?: string | null }) => d)
  .handler(async ({ data }) => lookupLoginEmail(await getSql(), data));
