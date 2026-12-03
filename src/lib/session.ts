import { cookies } from 'next/headers';

import { db } from '@/lib/db';
import type { Role } from '@/types/db';

export const ROLE_COOKIE = 'webintentos_role';
export const ROLES: Role[] = ['ADMIN', 'SUPPORT', 'VIEWER'];

/**
 * Demo: role comes from a cookie (set by RoleSwitcher). Not a real login.
 * Defaults to ADMIN so all features are visible on first load.
 */
export async function getRole(): Promise<Role> {
  const value = (await cookies()).get(ROLE_COOKIE)?.value;
  return ROLES.find((r) => r === value) ?? 'ADMIN';
}

/** Pairs each role with its seeded user so the audit log also records "who" performed the action. */
export async function getActor(): Promise<{
  id?: string;
  name?: string;
  role: Role;
}> {
  const role = await getRole();
  const user = await db.orm.public.User.where({ role })
    .orderBy((u) => u.createdAt.asc())
    .first();

  return { id: user?.id, name: user?.name, role };
}
